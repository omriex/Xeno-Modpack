const requestClient = () =>
  new Promise((resolve, reject) => {
    const id = 'xc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    let settled = false;
    let acked = false;
    let retryTimer = null;

    const cleanup = () => {
      clearTimeout(timeout);
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
      window.removeEventListener('message', onMsg);
    };

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Timed out waiting for Xeno GitHub client'));
    }, 25000);

    const onMsg = (ev) => {
      if (ev.source !== window) return;
      const d = ev.data;
      if (!d || d.id !== id) return;
      if (d.__xenoClient === 'ack') {
        acked = true;
        if (retryTimer) {
          clearInterval(retryTimer);
          retryTimer = null;
        }
        return;
      }
      if (d.__xenoClient !== 'res' || settled) return;
      settled = true;
      cleanup();
      if (d.ok && typeof d.code === 'string' && d.code.length > 0) {
        resolve({
          code: d.code,
          version: d.version || 'latest',
          source: d.source || 'github',
        });
      } else {
        reject(new Error(d.error || 'Failed to fetch Xeno client from GitHub'));
      }
    };

    window.addEventListener('message', onMsg);
    const sendReq = () => {
      if (!settled && !acked) {
        window.postMessage({ __xenoClient: 'req', id }, '*');
      }
    };
    sendReq();
    retryTimer = setInterval(sendReq, 60);
  });

(async () => {
  try {
    const { code, version, source } = await requestClient();
    console.log(`Xeno Modpack ${version} loaded from GitHub (${source})!`);
    const blob = new Blob([code], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    try {
      await import(/* @vite-ignore */ blobUrl);
    } catch (importErr) {
      const s = document.createElement('script');
      s.type = 'module';
      s.textContent = code;
      (document.head || document.documentElement || document.body).appendChild(s);
    } finally {
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    }
  } catch (err) {
    console.error('[Xeno Modpack] Failed to load client from GitHub:', err);
  }
})();
