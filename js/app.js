// app.js — Einstieg: Tabs, Navigationsleiste, Service Worker
import { initLibrary, render as renderLibrary, refreshSelBar } from './library.js';
import { initCutter, onTabHidden as cutterHidden, onTabShown as cutterShown, importShared } from './cutter.js';
import { installUnlock, stopSample } from './audio.js';
import { $, $$, toast, hideToast } from './ui.js';
import { initGlass } from './glass.js';
import { lib, restoreLast, hasSaved } from './state.js';
import { MENU_ACTIONS, saveAll } from './tools.js';
import { initHub, onHubShown, onHubHidden } from './hub.js';
import { initHandbuch, onHandbuchShown, onHandbuchHidden } from './handbuch.js';
import { initFx, onFxShown, onFxHidden } from './fx.js';
import { initKick, onKickShown, onKickHidden } from './kick.js';
import { initMelo, onMeloShown, onMeloHidden } from './melo.js';

export const APP_VERSION = '1.32.0';
const TITLES = { lib: 'Bibliothek', loop: 'Melodie-Cutter', fx: 'FX-Generator', kick: 'Kick-Builder', melo: 'Melo-Builder', hub: 'Sample Hub', guide: 'Handbuch', info: 'Info' };
let current = 'lib';

function updateNav() {
  $('#navTitle').textContent = TITLES[current];
  $('#libNavActions').hidden = current !== 'lib';
  const sub = $('#fileLabel');
  if (current === 'loop') sub.textContent = '1–4 Takte schneiden & auf dein Tempo stretchen';
  else if (current === 'info') sub.textContent = 'Für den Korg Electribe 2 Sampler';
  else if (current === 'fx') { sub.textContent = 'Effekte würfeln oder im Baukasten bauen'; onFxShown(); }
  else if (current === 'kick') { sub.textContent = 'Top-Kick & Kickbass Schritt für Schritt'; onKickShown(); }
  else if (current === 'melo') { sub.textContent = 'Melodien nach Stimmung – würfeln, sperren, ändern'; onMeloShown(); }
  else if (current === 'hub') onHubShown();
  else if (current === 'guide') onHandbuchShown();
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
  const refresh = async () => {
    const saved = await hasSaved();
    const need = { lib: lib.loaded, samples: lib.loaded && lib.samples.length > 0, saved: lib.loaded && lib.dirty && saved };
    $$('#fileMenu [data-need]').forEach((b) => { b.disabled = !need[b.dataset.need]; });
    $('#menuSaveHint').textContent = lib.loaded ? (lib.dirty ? 'ungespeichert' : 'gespeichert') : '';
    $('#menuPatHint').textContent = lib.pat ? 'aktiv' : '';
  };
  btn.onclick = (e) => {
    e.stopPropagation();
    if (!menu.hidden && menu.classList.contains('open')) return close();
    refresh();
    menu.hidden = false; void menu.offsetHeight; menu.classList.add('open');
  };
  menu.addEventListener('click', close);
  $$('#fileMenu [data-menu]').forEach((b) => {
    b.onclick = () => { const fn = MENU_ACTIONS[b.dataset.menu]; if (fn) setTimeout(fn, 120); };
  });
  $('#btnSave').onclick = () => saveAll();
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (lib.loaded) saveAll(); }
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) close(); });
}

function switchTab(name) {
  if (name === current) return;
  current = name;
  hideToast();
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  moveIndicator(true);
  if (name !== 'loop') cutterHidden(); else requestAnimationFrame(cutterShown);
  if (name !== 'lib') stopSample();
  if (name !== 'hub') onHubHidden();
  if (name !== 'guide') onHandbuchHidden();
  if (name !== 'fx') onFxHidden();
  if (name !== 'kick') onKickHidden();
  if (name !== 'melo') onMeloHidden();
  updateNav();
  refreshSelBar();
  window.scrollTo({ top: 0 });
  try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
}

// Über das Teilen-Menü des Handys geschickte Dateien (Service Worker legt sie in „msm-share“ ab)
async function receiveShared() {
  const q = new URLSearchParams(location.search);
  if (!q.has('shared')) return;
  try { history.replaceState(null, '', location.pathname + '#loop'); } catch (e) { /* ignore */ }
  switchTab('loop');
  const files = [];
  try {
    const c = await caches.open('msm-share');
    for (const req of await c.keys()) {
      const r = await c.match(req);
      const blob = await r.blob();
      files.push(new File([blob], decodeURIComponent(r.headers.get('X-Name') || 'Geteilt'), { type: blob.type }));
    }
    await caches.delete('msm-share');
  } catch (e) { /* kein Cache */ }
  if (!files.length) return toast('Geteilte Datei nicht angekommen – bitte nochmal teilen', 3500);
  importShared(files);
}

async function init() {
  installUnlock();
  initGlass();
  initFileMenu();
  initLibrary();
  initCutter({ switchTab });
  initHub({ switchTab });
  initHandbuch();
  initFx({ switchTab });
  initKick({ switchTab });
  initMelo({ switchTab });
  $$('.tabbar button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });
  $('#versionLabel').textContent = 'Version ' + APP_VERSION;
  moveIndicator(false);
  window.addEventListener('resize', () => moveIndicator(false));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveIndicator(false));
  window.addEventListener('scroll', () => $('.navbar').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  const h = location.hash.slice(1);
  if (TITLES[h] && h !== 'lib') switchTab(h);
  // Zuletzt bearbeitete .all (+ Patterns) automatisch wieder öffnen
  try {
    const which = await restoreLast();
    if (which) {
      renderLibrary();
      toast(which === 'session' && lib.dirty ? `${lib.fileName} geöffnet · ungespeicherte Änderungen` : `${lib.fileName} geöffnet`, 2600);
    }
  } catch (e) { /* kein gespeicherter Stand */ }
  setupUpdates();
  receiveShared();
}

/** Updates: beim Zurückkehren in die App nach neuer Version suchen, dann „Neu laden“ anbieten */
function setupUpdates() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // erste Installation: nichts zu aktualisieren
    const bar = $('#updBar');
    bar.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add('show')));
  });
  $('#updBar button').onclick = () => location.reload();
}

init();
