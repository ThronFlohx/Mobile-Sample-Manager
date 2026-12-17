// app.js — Einstieg: Tabs, Navigationsleiste, Service Worker
import { initLibrary, render as renderLibrary, refreshSelBar } from './library.js';
import { initCutter, onTabHidden as cutterHidden, onTabShown as cutterShown } from './cutter.js';
import { installUnlock, stopSample } from './audio.js';
import { $, $$ } from './ui.js';
import { initGlass } from './glass.js';

export const APP_VERSION = '1.5.0';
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

/** Glas-Tropfen unter dem aktiven Tab – gleitet und dehnt sich beim Wechsel */
let indX = null;
function moveIndicator(animate) {
  const ind = $('.tab-ind'), btn = $('.tabbar button.on');
  if (!ind || !btn) return;
  const x = btn.offsetLeft, w = btn.offsetWidth;
  ind.style.width = w + 'px';
  if (animate && indX != null && indX !== x && ind.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const mid = (indX + x) / 2;
    ind.animate([
      { transform: `translateX(${indX}px) scale(1, 1)` },
      { transform: `translateX(${mid}px) scale(1.35, 0.86)`, offset: 0.45 },
      { transform: `translateX(${x}px) scale(0.96, 1.04)`, offset: 0.8 },
      { transform: `translateX(${x}px) scale(1, 1)` },
    ], { duration: 520, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' });
  }
  ind.style.transform = `translateX(${x}px)`;
  indX = x;
}

function initFileMenu() {
  const menu = $('#fileMenu'), btn = $('#btnFileMenu');
  const close = () => { menu.classList.remove('open'); setTimeout(() => { if (!menu.classList.contains('open')) menu.hidden = true; }, 250); };
  btn.onclick = (e) => {
    e.stopPropagation();
    if (!menu.hidden && menu.classList.contains('open')) return close();
    menu.hidden = false; void menu.offsetHeight; menu.classList.add('open');
  };
  menu.addEventListener('click', close);
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) close(); });
}

function switchTab(name) {
  if (name === current) return;
  current = name;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  moveIndicator(true);
  if (name !== 'loop') cutterHidden(); else requestAnimationFrame(cutterShown);
  if (name !== 'lib') stopSample();
  updateNav();
  refreshSelBar();
  window.scrollTo({ top: 0 });
  try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
}

function init() {
  installUnlock();
  initGlass();
  initFileMenu();
  initLibrary();
  initCutter({ switchTab });
  $$('.tabbar button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });
  $('#versionLabel').textContent = 'Version ' + APP_VERSION;
  moveIndicator(false);
  window.addEventListener('resize', () => moveIndicator(false));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveIndicator(false));
  window.addEventListener('scroll', () => $('.navbar').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  const h = location.hash.slice(1);
  if (TITLES[h] && h !== 'lib') switchTab(h);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
