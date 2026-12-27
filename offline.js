/* Offline support is scoped to this app; recordings and settings are never cleared. */
(() => {
  const BUILD = '2.3.8-536083ad205a7516';
  let registration;
  let applying = false;
  let busy = false;
  const node = id => document.getElementById(id);
  const setStatus = (id, message) => { if (node(id)) node(id).textContent = message; };
  const timeout = (promise, ms = 120000) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('通信がタイムアウトしました。')), ms))
  ]);
  const setUpdateNotice = latest => {
    const currentVersion = BUILD.split('-')[0].split('.').map(Number);
    const valid = latest && typeof latest.build === 'string' && /^\d+\.\d+\.\d+$/.test(latest.version);
    const published = valid ? latest.version.split('.').map(Number) : [];
    const difference = valid ? published.map((n, i) => n - (currentVersion[i] || 0)).find(n => n !== 0) || 0 : -1;
    const available = valid && (difference > 0 || (difference === 0 && latest.build !== BUILD));
    node('title-update').hidden = !available;
    if (!available) node('btn-apply-update').hidden = true;
    return available;
  };
  async function checkInBackground() {
    if (navigator.onLine === false) return;
    try {
      const response = await fetch('./version.json?t=' + Date.now(), {cache:'no-store', signal:AbortSignal.timeout(5000)});
      if (!response.ok) return;
      const latest = await response.json();
      setUpdateNotice(latest);
    } catch {} // No connection must never delay starting or hide the saved board.
  }
  const showWaiting = () => {
    if (!registration?.waiting) return;
    checkInBackground();
    setStatus('update-status', '新しい版の準備ができました。「更新して再起動」で反映できます。');
    setStatus('offline-status', '現在の版と更新用データは保存済みです。通信なしで利用できます。');
    node('btn-apply-update').hidden = false;
  };
  const observe = worker => {
    if (!worker) return;
    const changed = () => {
      if (worker.state === 'installed') {
        if (navigator.serviceWorker.controller) showWaiting();
        else setStatus('offline-status', 'オフライン準備完了。次回から通信なしで使えます。');
      }
      if (worker.state === 'redundant') {
        setStatus('update-status', '保存に失敗しました。現在の版は引き続き使えます。通信・空き容量を確認し、再度お試しください。');
      }
    };
    worker.addEventListener('statechange', changed);
    changed();
  };
  async function setup() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      setStatus('offline-status', 'オフライン利用にはHTTPSの公開先（GitHub Pagesなど）で開いてください。');
      node('btn-check-update').disabled = true;
      return;
    }
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'CACHE_PROGRESS') {
        const { done, total } = event.data;
        setStatus('offline-status', `${navigator.serviceWorker.controller ? '更新用データ' : 'オフライン用データ'}を保存中… (${done}/${total})`);
      }
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applying) location.reload();
      else setStatus('offline-status', 'オフライン準備完了。通信なしで使えます。');
    });
    try {
      registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      registration.addEventListener('updatefound', () => observe(registration.installing));
      observe(registration.installing);
      if (registration.active) {
        setStatus('offline-status', 'オフライン準備完了。通信なしで使えます。');
      } else {
        setStatus('offline-status', 'オフライン用データを保存しています。初回は通信が必要です。');
      }
      showWaiting();
      navigator.storage?.persist?.().catch(() => {});
    } catch (error) {
      console.error('Offline setup failed', error);
      setStatus('offline-status', 'オフライン準備に失敗しました。通信・空き容量を確認し、再度開いてください。');
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    checkInBackground();
    window.addEventListener('online', checkInBackground);
    node('title-update').addEventListener('click', () => {
      const modal = node('settings-modal');
      modal.classList.remove('hidden'); modal.classList.add('flex'); modal.style.zIndex = '600';
      node('btn-check-update').click();
    });
    node('btn-check-update').addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      node('btn-check-update').disabled = true;
      try {
        if (!registration) await setup();
        if (!registration) return;
        setStatus('update-status', '最新版を確認しています…');
        const response = await timeout(fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' }), 20000);
        if (!response.ok) throw new Error('バージョン情報を取得できませんでした。');
        const latest = await response.json();
        if (!setUpdateNotice(latest)) {
          setStatus('update-status', `最新版です（${latest.version}）。`);
          return;
        }
        setStatus('update-status', `バージョン ${latest.version} を準備しています…`);
        // update() triggers an integrity-checked installation. Activation stays manual.
        await timeout(registration.update(), 20000);
        if (registration.waiting) { showWaiting(); return; }
        const worker = registration.installing;
        if (!worker) throw new Error('公開先の更新が反映されていません。しばらくしてから再確認してください。');
        observe(worker);
        await timeout(new Promise((resolve, reject) => {
          const check = () => {
            if (worker.state === 'installed') resolve();
            if (worker.state === 'redundant') reject(new Error('新版を保存できませんでした。現在の版を引き続き使えます。'));
          };
          worker.addEventListener('statechange', check);
          check();
        }));
        showWaiting();
      } catch (error) {
        setStatus('update-status', `更新を確認・保存できませんでした。${error.message} オフライン中も保存済みの版は使えます。`);
      } finally {
        busy = false;
        node('btn-check-update').disabled = false;
      }
    });
    node('btn-apply-update').addEventListener('click', () => {
      const reason = window.hiraganaUpdateBlockReason?.();
      if (reason) { setStatus('update-status', reason); return; }
      if (!registration?.waiting) return;
      if (!confirm('更新して再起動します。入力中の文字は消えます。録音・問題設定・スタンプは保持されます。よろしいですか？')) return;
      node('title-update').hidden = true;
      applying = true;
      node('btn-apply-update').disabled = true;
      registration.waiting.postMessage({ type: 'APPLY_UPDATE' });
    });
    // Keep first-run cache installation off the time-critical audio startup path.
    if (window.HIRAGANA_READY) setup();
    else window.addEventListener('hiragana-ready', setup, { once: true });
  });
})();
