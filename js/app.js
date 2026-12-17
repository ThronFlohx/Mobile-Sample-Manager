// app.js — Einstieg: Tabs, Navigationsleiste, Service Worker
import { initLibrary, render as renderLibrary, refreshSelBar } from './library.js';
import { initCutter, onTabHidden as cutterHidden, onTabShown as cutterShown } from './cutter.js';
import { installUnlock, stopSample } from './audio.js';
import { $, $$ } from './ui.js';

export const APP_VERSION = '1.4.0';
const TITLES = { lib: 'Bibliothek', loop: 'Melodie-Cutter', info: 'Info' };
let current = 'lib';

function updateNav() {
  $('#navTitle').textContent = TITLES[current];
  $('#libNavActions').hidden = current !== 'lib';
  const sub = $('#fileLabel');
  if (current === 'loop') sub.textContent = '1–4 Takte schneiden & auf dein Tempo stretchen';
  else if (current === 'info') sub.textContent = 'Für den Korg Electribe 2 Sampler';
  else renderLibrary();
}

function switchTab(name) {
  if (name === current) return;
  current = name;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  if (name !== 'loop') cutterHidden(); else requestAnimationFrame(cutterShown);
  if (name !== 'lib') stopSample();
  updateNav();
  refreshSelBar();
  window.scrollTo({ top: 0 });
  try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
}

function init() {
  installUnlock();
  initLibrary();
  initCutter({ switchTab });
  $$('.tabbar button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });
  $('#versionLabel').textContent = 'Version ' + APP_VERSION;
  window.addEventListener('scroll', () => $('.navbar').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  const h = location.hash.slice(1);
  if (TITLES[h] && h !== 'lib') switchTab(h);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
