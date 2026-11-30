try {
  if (document.documentElement) {
    document.documentElement.dataset.xenoExtBridge = '1';
  }
} catch (e) {}

try {
  chrome.runtime.sendMessage({ type: 'xeno_warmup' }, () => {
    void chrome.runtime.lastError;
  });
} catch (e) {}

const _handledClientReqs = new Set();

window.addEventListener('message', (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (!d || typeof d !== 'object') return;

  if (d.__xenoProbe === 'req' && d.id && typeof d.url === 'string') {
    try {
      chrome.runtime.sendMessage({ type: 'xeno_probe', url: d.url }, (res) => {
        const err = chrome.runtime.lastError;
        window.postMessage(
          {
            __xenoProbe: 'res',
            id: d.id,
            ok: err ? true : !!(res && res.ok),
            status: res ? res.status : 0,
          },
          '*'
        );
      });
    } catch (e) {
      window.postMessage({ __xenoProbe: 'res', id: d.id, ok: true, status: 0 }, '*');
    }
    return;
  }

  if (d.__xenoClient === 'req' && d.id) {
    if (_handledClientReqs.has(d.id)) return;
    _handledClientReqs.add(d.id);
    window.postMessage({ __xenoClient: 'ack', id: d.id }, '*');
    try {
      chrome.runtime.sendMessage({ type: 'xeno_get_client' }, (res) => {
        const err = chrome.runtime.lastError;
        _handledClientReqs.delete(d.id);
        if (err || !res) {
          window.postMessage(
            {
              __xenoClient: 'res',
              id: d.id,
              ok: false,
              error: (err && err.message) || 'Extension background unavailable',
            },
            '*'
          );
          return;
        }
        window.postMessage(
          {
            __xenoClient: 'res',
            id: d.id,
            ok: !!res.ok,
            code: res.code || '',
            version: res.version || 'latest',
            source: res.source || 'github',
            error: res.error || '',
          },
          '*'
        );
      });
    } catch (e) {
      _handledClientReqs.delete(d.id);
      window.postMessage(
        {
          __xenoClient: 'res',
          id: d.id,
          ok: false,
          error: e && e.message ? e.message : String(e),
        },
        '*'
      );
    }
  }
});
