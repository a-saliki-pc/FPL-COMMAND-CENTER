/* ==========================================================================
   FPL COMMAND CENTER 2.0 — js/api.js
   Centralized Official FPL Proxy Client with Caching, Deduplication,
   Exponential Retry Backoff & Rate-Limit Concurrency Control
   ========================================================================== */

const FplApi = (() => {
  const memoryCache = new Map();
  const inflight = new Map();

  const TTL = {
    bootstrap: 10 * 60 * 1000,      // 10 min
    fixtures: 15 * 60 * 1000,       // 15 min
    entry: 5 * 60 * 1000,           // 5 min
    history: 5 * 60 * 1000,         // 5 min
    transfers: 5 * 60 * 1000,       // 5 min
    picks: 5 * 60 * 1000,           // 5 min
    live: 90 * 1000,                // 90 sec during live matches
    elementSummary: 10 * 60 * 1000, // 10 min
  };

  let stats = {
    lastSuccessTs: 0,
    lastError: null,
    activeRequests: 0,
  };

  function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  function readSessionBackup(key, maxAgeMs) {
    try {
      const raw = sessionStorage.getItem('fpl_api_cache:' + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.ts <= maxAgeMs) return parsed.data;
    } catch (e) {}
    return null;
  }

  function writeSessionBackup(key, data) {
    try {
      sessionStorage.setItem('fpl_api_cache:' + key, JSON.stringify({ ts: Date.now(), data }));
    } catch (e) {}
  }

  async function fetchWithRetry(targetUrl, { retries = 2, timeoutMs = 16000, expectJson = true } = {}) {
    const proxiedUrl = PROXY + encodeURIComponent(targetUrl);
    let lastErr = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      stats.activeRequests++;
      try {
        const res = await fetch(proxiedUrl, { signal: ctrl.signal });
        clearTimeout(timer);

        if (res.status === 429 || res.status >= 500) {
          const retryAfter = parseInt(res.headers.get('Retry-After') || '0', 10);
          const delay = retryAfter > 0 ? retryAfter * 1000 : (450 * Math.pow(2.2, attempt));
          if (attempt < retries) {
            await sleep(delay);
            continue;
          }
          throw new Error(`FPL API busy (HTTP ${res.status})`);
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const payload = expectJson ? await res.json() : await res.text();
        stats.lastSuccessTs = Date.now();
        stats.lastError = null;
        return payload;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err.name === 'AbortError' ? new Error('Request timed out') : err;
        if (attempt < retries) {
          await sleep(400 * Math.pow(2, attempt));
        }
      } finally {
        stats.activeRequests = Math.max(0, stats.activeRequests - 1);
      }
    }

    stats.lastError = lastErr?.message || 'Network error';
    throw lastErr || new Error('API request failed');
  }

  async function cachedFpl(path, ttlMs, { force = false, persistSession = false } = {}) {
    const key = path;
    if (!force) {
      const hit = memoryCache.get(key);
      if (hit && (Date.now() - hit.ts <= ttlMs)) {
        return hit.data;
      }
      if (persistSession) {
        const sHit = readSessionBackup(key, ttlMs);
        if (sHit) {
          memoryCache.set(key, { ts: Date.now(), data: sHit });
          return sHit;
        }
      }
    }

    if (inflight.has(key)) {
      return inflight.get(key);
    }

    const promise = (async () => {
      try {
        const data = await fetchWithRetry(FPL_API + path, { retries: 2, expectJson: true });
        memoryCache.set(key, { ts: Date.now(), data });
        if (persistSession) writeSessionBackup(key, data);
        return data;
      } catch (err) {
        // Stale-if-error fallback so temporary API hiccups don't break the UI
        const stale = memoryCache.get(key)?.data || (persistSession ? readSessionBackup(key, 24 * 3600 * 1000) : null);
        if (stale) {
          console.warn(`Serving cached data for ${path} after error:`, err.message);
          return stale;
        }
        throw err;
      } finally {
        inflight.delete(key);
      }
    })();

    inflight.set(key, promise);
    return promise;
  }

  async function runChunked(items, workerFn, concurrency = 4) {
    const results = new Array(items.length);
    let idx = 0;
    async function next() {
      while (idx < items.length) {
        const current = idx++;
        results[current] = await workerFn(items[current], current);
      }
    }
    const workers = [];
    for (let w = 0; w < Math.min(concurrency, items.length); w++) {
      workers.push(next());
    }
    await Promise.all(workers);
    return results;
  }

  return {
    getStats: () => ({ ...stats }),
    clearCache: () => memoryCache.clear(),
    runChunked,

    fetchBootstrap: (force = false) =>
      cachedFpl('/bootstrap-static/', TTL.bootstrap, { force, persistSession: true }),

    fetchAllFixtures: (force = false) =>
      cachedFpl('/fixtures/', TTL.fixtures, { force, persistSession: true }),

    fetchFixturesByGW: async (gw, force = false) => {
      const all = await cachedFpl('/fixtures/', TTL.fixtures, { force, persistSession: true }).catch(() => null);
      if (Array.isArray(all) && all.length) {
        return all.filter(f => f.event === gw);
      }
      return cachedFpl(`/fixtures/?event=${gw}`, TTL.fixtures, { force });
    },

    fetchEntry: (id, force = false) =>
      cachedFpl(`/entry/${id}/`, TTL.entry, { force }),

    fetchHistory: (id, force = false) =>
      cachedFpl(`/entry/${id}/history/`, TTL.history, { force }),

    fetchTransfers: (id, force = false) =>
      cachedFpl(`/entry/${id}/transfers/`, TTL.transfers, { force }),

    fetchPicks: (id, gw, force = false) =>
      cachedFpl(`/entry/${id}/event/${gw}/picks/`, TTL.picks, { force }),

    fetchLiveGW: async (gw, force = false) => {
      const raw = await cachedFpl(`/event/${gw}/live/`, TTL.live, { force });
      const map = {};
      (raw?.elements || []).forEach(el => { map[el.id] = el; });
      return map;
    },

    fetchElementSummary: (elementId, force = false) =>
      cachedFpl(`/element-summary/${elementId}/`, TTL.elementSummary, { force }),

    proxyText: (url) =>
      fetchWithRetry(url, { retries: 1, timeoutMs: 9000, expectJson: false }),
  };
})();
