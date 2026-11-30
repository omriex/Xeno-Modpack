const GITHUB_OWNER = 'omriex';
const GITHUB_REPO = 'Xeno-Modpack';
const GITHUB_BRANCH = 'main';
const RAW_BASE = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}`;
const CDN_BASE = `https://cdn.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@${GITHUB_BRANCH}`;
const STORAGE_KEY = 'xeno_github_client_cache_v1';
const DYNAMIC_RULE_ID = 100;
const VERSION_CHECK_TTL_MS = 15000;

const _probeCache = new Map();
let _inflightClientPromise = null;

async function _fetchTextWithFallback(relPath) {
  const bust = `t=${Date.now()}`;
  const urls = [
    `${RAW_BASE}/${relPath}?${bust}`,
    `${CDN_BASE}/${relPath}?${bust}`,
  ];
  let lastErr = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res && res.ok) {
        return await res.text();
      }
      lastErr = new Error(`HTTP ${res ? res.status : 0} from ${url}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Failed to fetch ${relPath}`);
}

async function _syncDynamicBundleRule(urlFilter) {
  if (!urlFilter || typeof urlFilter !== 'string') return;
  const trimmed = urlFilter.trim();
  if (!trimmed || trimmed === '||mope.io/c/*.js') return;
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [DYNAMIC_RULE_ID],
      addRules: [
        {
          id: DYNAMIC_RULE_ID,
          priority: 2,
          action: {
            type: 'redirect',
            redirect: { extensionPath: '/loader.js' },
          },
          condition: {
            urlFilter: trimmed,
            resourceTypes: ['script'],
          },
        },
      ],
    });
  } catch (e) {}
}

async function _loadCachedClient() {
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const entry = data && data[STORAGE_KEY];
    return entry && typeof entry === 'object' ? entry : null;
  } catch (e) {
    return null;
  }
}

async function _saveCachedClient(entry) {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: entry });
  } catch (e) {}
}

async function _ensureLatestClient(forceCheck = false) {
  if (_inflightClientPromise) return _inflightClientPromise;
  _inflightClientPromise = (async () => {
    const cached = await _loadCachedClient();
    const now = Date.now();
    if (
      !forceCheck &&
      cached &&
      typeof cached.code === 'string' &&
      cached.code.length > 0 &&
      cached.checkedAt &&
      now - cached.checkedAt < VERSION_CHECK_TTL_MS
    ) {
      return {
        ok: true,
        code: cached.code,
        version: cached.version || 'latest',
        source: 'cache',
      };
    }

    try {
      const metaRaw = await _fetchTextWithFallback('version.json');
      const meta = JSON.parse(metaRaw);
      const remoteVer = typeof meta.version === 'string' ? meta.version : '';
      const remoteSha = typeof meta.sha256_client === 'string' ? meta.sha256_client : '';
      const remoteFilter = typeof meta.url_filter === 'string' ? meta.url_filter : '';

      if (remoteFilter) {
        await _syncDynamicBundleRule(remoteFilter);
      }

      const cacheMatches =
        cached &&
        typeof cached.code === 'string' &&
        cached.code.length > 0 &&
        ((remoteSha && cached.sha256_client === remoteSha) ||
          (!remoteSha && remoteVer && cached.version === remoteVer));

      if (cacheMatches) {
        const refreshed = Object.assign({}, cached, {
          checkedAt: now,
          url_filter: remoteFilter || cached.url_filter || '',
        });
        await _saveCachedClient(refreshed);
        return {
          ok: true,
          code: cached.code,
          version: remoteVer || cached.version || 'latest',
          source: 'cache-verified',
        };
      }

      const code = await _fetchTextWithFallback('mope_full.js');
      if (!code || code.length < 1000) {
        throw new Error('Fetched mope_full.js was empty or invalid');
      }

      const nextEntry = {
        version: remoteVer || 'latest',
        sha256_client: remoteSha,
        url_filter: remoteFilter,
        bundle_url: meta.bundle_url || '',
        code,
        checkedAt: now,
        updatedAt: now,
      };
      await _saveCachedClient(nextEntry);
      try {
        chrome.action.setTitle({
          title: remoteVer ? `Xeno Modpack ${remoteVer}` : 'Xeno Modpack',
        });
      } catch (e) {}

      return {
        ok: true,
        code,
        version: nextEntry.version,
        source: 'github',
      };
    } catch (err) {
      if (cached && typeof cached.code === 'string' && cached.code.length > 0) {
        return {
          ok: true,
          code: cached.code,
          version: cached.version || 'cached',
          source: 'offline-cache',
        };
      }
      return {
        ok: false,
        error: err && err.message ? err.message : String(err),
      };
    }
  })().finally(() => {
    _inflightClientPromise = null;
  });

  return _inflightClientPromise;
}

try {
  chrome.alarms.create('xeno_github_sync', { periodInMinutes: 5 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === 'xeno_github_sync') {
      _ensureLatestClient(true);
    }
  });
} catch (e) {}

chrome.runtime.onInstalled.addListener(() => {
  _ensureLatestClient(true);
});

chrome.runtime.onStartup.addListener(() => {
  _ensureLatestClient(true);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'xeno_warmup') {
    _ensureLatestClient(false).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'xeno_get_client') {
    _ensureLatestClient(!!msg.force)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'xeno_probe' && typeof msg.url === 'string') {
    const u = msg.url;
    if (
      !u.startsWith('https://s3.mope.io/') &&
      !/^https:\/\/api\.mope\.io\/inventory\/skins\/[^/]+\/animation/i.test(u)
    ) {
      sendResponse({ ok: true, status: 200 });
      return false;
    }
    const hit = _probeCache.get(u);
    if (hit && hit.exp > Date.now()) {
      sendResponse({ ok: hit.ok, status: hit.status });
      return false;
    }
    (async () => {
      let res = null;
      try {
        res = await fetch(u, { method: 'HEAD', cache: 'no-store' });
        if (res && (res.status === 403 || res.status === 405)) {
          res = await fetch(u, { method: 'GET' });
        }
      } catch (e) {}
      const status = res ? res.status : 0;
      const ok = !!(res && res.ok);
      _probeCache.set(u, { ok, status, exp: Date.now() + (ok ? 86400000 : 604800000) });
      if (_probeCache.size > 1000) _probeCache.delete(_probeCache.keys().next().value);
      sendResponse({ ok, status });
    })();
    return true;
  }

  return false;
});
