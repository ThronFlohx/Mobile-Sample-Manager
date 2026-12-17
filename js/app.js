// app.js — Einstieg: Tabs, Service Worker, Module initialisieren
import { initLibrary, render as renderLibrary, refreshSelBar } from './library.js';
import { initLoop, onTabHidden as loopHidden, onTabShown as loopShown } from './loop.js';
import { installUnlock, stopSample } from './audio.js';
import { $, $$ } from './ui.js';

export const APP_VERSION = '1.0.0';

function switchTab(name) {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  if (name !== 'loop') loopHidden(); else loopShown();
  if (name !== 'lib') stopSample();
  if (name === 'lib') renderLibrary();
  refreshSelBar();
  window.scrollTo({ top: 0 });
  try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
}

function init() {
  installUnlock();
  initLibrary();
  initLoop({ switchTab });
  $$('.tabbar button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });
  $('#versionLabel').textContent = 'Version ' + APP_VERSION;
  const h = location.hash.slice(1);
  if (['lib', 'loop', 'info'].includes(h)) switchTab(h);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
