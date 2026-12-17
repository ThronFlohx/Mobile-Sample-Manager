// glass.js — „Liquid Glass“-Kanten: Die Lichtkante der Glasflächen dreht sich beim Scrollen
// (und bei Geräteneigung), beim Drücken leuchtet die Kante an der Fingerposition auf.
// Rein dekorativ – alles läuft über CSS-Variablen (--ang, --mx, --my, --sy).

export const GLASS = [
  '.card', '.group', '.list', '.lane', '.memcard', '.selbar', '.tabbar', '.modal', '.toast', '.busy-card',
  '.btn', '.icon-btn', '.round-btn', '.searchbar', '.seg', '.stepper', '.banner', '.preview-list',
  '.radio-list', '.toggle', '.hero-icon', '.menu', '.tile', '.tab-ind', '.peek', '.cellgroup',
].join(',');

const root = document.documentElement;
const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

let scrollAcc = 0, tilt = 0, raf = 0;
const lastPos = new WeakMap();

function flush() {
  raf = 0;
  root.style.setProperty('--ang', (215 + scrollAcc * 0.28 + tilt).toFixed(1) + 'deg');
  root.style.setProperty('--sy', String(Math.round(window.scrollY)));
}
const schedule = () => { if (!raf) raf = requestAnimationFrame(flush); };

function onScroll(e) {
  const el = e.target === document ? document.scrollingElement : e.target;
  if (!el) return;
  const pos = el.scrollTop + el.scrollLeft;
  const prev = lastPos.get(el) ?? pos;
  lastPos.set(el, pos);
  scrollAcc += pos - prev;
  schedule();
}

function setPos(el, x, y) {
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', (x - r.left).toFixed(0) + 'px');
  el.style.setProperty('--my', (y - r.top).toFixed(0) + 'px');
}
/** Glaselement unter dem Zeiger + bis zu zwei umgebende Glasflächen */
function chain(target) {
  const out = [];
  let el = target && target.closest ? target.closest(GLASS) : null;
  while (el && out.length < 3) { out.push(el); el = el.parentElement && el.parentElement.closest(GLASS); }
  return out;
}

let pressed = [], hovered = [], moveRaf = 0, lastEv = null;
function release() {
  const els = pressed; pressed = [];
  els.forEach((el) => el.classList.remove('pressing'));
}

export function initGlass() {
  flush();
  if (reduce) return;
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });

  document.addEventListener('pointerdown', (e) => {
    release();
    pressed = chain(e.target);
    pressed.forEach((el) => { setPos(el, e.clientX, e.clientY); el.classList.add('pressing'); });
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    lastEv = e;
    if (moveRaf) return;
    moveRaf = requestAnimationFrame(() => {
      moveRaf = 0;
      const ev = lastEv;
      if (pressed.length) { pressed.forEach((el) => setPos(el, ev.clientX, ev.clientY)); return; }
      if (ev.pointerType !== 'mouse') return;
      const now = chain(ev.target);
      hovered.forEach((el) => { if (!now.includes(el)) el.classList.remove('hovering'); });
      now.forEach((el) => { setPos(el, ev.clientX, ev.clientY); el.classList.add('hovering'); });
      hovered = now;
    });
  }, { passive: true });
  for (const t of ['pointerup', 'pointercancel', 'dragend']) document.addEventListener(t, () => setTimeout(release, 90), { passive: true });
  document.addEventListener('pointerleave', () => { hovered.forEach((el) => el.classList.remove('hovering')); hovered = []; });

  // Geräteneigung (wo ohne Rückfrage verfügbar, z. B. Android)
  if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission !== 'function') {
    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma == null) return;
      tilt = Math.max(-45, Math.min(45, e.gamma)) * 1.6;
      schedule();
    }, { passive: true });
  }
}
