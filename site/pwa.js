// Registers the service worker (next to this file, scoped to the whole site) and drives the optional
// install button: any element with [data-install] is shown when the browser can install the app;
// [data-install-ios] is shown on iOS Safari, which has no install prompt; [data-offline] gets a status line.
(() => {
  const base = new URL('.', document.currentScript.src);
  const $ = (s) => document.querySelectorAll(s);
  const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  if (standalone) document.documentElement.classList.add('is-app');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register(new URL('sw.js', base), { scope: base.pathname });
        const show = (t) => $('[data-offline]').forEach((el) => { el.textContent = t; el.hidden = false; });
        const ready = await navigator.serviceWorker.ready;
        if (reg.installing || !navigator.serviceWorker.controller) show('オフライン用データを保存しています…');
        const check = () => ready.active?.state === 'activated' && show('オフラインでも遊べます');
        if (ready.active) ready.active.addEventListener('statechange', check);
        check();
      } catch (e) { /* no worker (e.g. local dev server without sw.js): the site still works online */ }
    });
  }

  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    $('[data-install]').forEach((el) => { el.hidden = false; });
  });
  addEventListener('appinstalled', () => { deferred = null; $('[data-install]').forEach((el) => { el.hidden = true; }); });
  addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-install]');
    if (!btn || !deferred) return;
    e.preventDefault(); e.stopPropagation();
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    btn.hidden = true;
  }, true);

  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !standalone) addEventListener('DOMContentLoaded', () => $('[data-install-ios]').forEach((el) => { el.hidden = false; }));
})();
