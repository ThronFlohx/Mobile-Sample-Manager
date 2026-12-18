// knob.js — Drehregler wie am Gerät: hoch/runter (oder seitlich) ziehen, Doppeltipp = Standardwert, Pfeiltasten.
// Schickt beim Drehen „input“- und beim Loslassen „change“-Events (bubbelnd); el.value enthält den Wert 0…1.
// Bipolare Regler (data-bi) zeichnen von der Mitte aus (z. B. Filter: links Tiefpass, rechts Hochpass).
import { esc } from './ui.js';

const A0 = -135, A1 = 135, R = 15, C = 20;
const pt = (a) => { const r = (a * Math.PI) / 180; return [(C + R * Math.sin(r)).toFixed(2), (C - R * Math.cos(r)).toFixed(2)]; };
function arc(a, b) {
  if (Math.abs(b - a) < 0.5) return '';
  if (b < a) [a, b] = [b, a];
  const [x0, y0] = pt(a), [x1, y1] = pt(b);
  return `M${x0} ${y0}A${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}
const angle = (v) => A0 + (A1 - A0) * v;
function paths(v, bi) {
  const a = angle(v), [px, py] = pt(a), r = (a * Math.PI) / 180;
  const ix = (C + 6 * Math.sin(r)).toFixed(2), iy = (C - 6 * Math.cos(r)).toFixed(2);
  return { val: bi ? arc(0, a) : arc(A0, a), ptr: `M${ix} ${iy}L${px} ${py}` };
}
const FMTS = new Map();
/** Eigenes Anzeigeformat anmelden (z. B. mit Einheit): fn(0…1) → Text */
export const addKnobFormat = (name, fn) => { FMTS.set(name, fn); };
/** Anzeige beim Drehen */
export function knobText(v, fmt) {
  if (FMTS.has(fmt)) return FMTS.get(fmt)(v);
  const sg = (d) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '0');
  if (fmt === 'bi') { const d = Math.round((v - 0.5) * 200); return Math.abs(d) < 4 ? 'aus' : d < 0 ? `TP ${-d}` : `HP ${d}`; }
  if (fmt === 'pm') return sg(Math.round((v - 0.5) * 100));
  if (fmt === 'st') return sg(Math.round((v - 0.5) * 24));
  if (fmt === 'rd') return sg(Math.round((v - 0.5) * 48));
  return String(Math.round(v * 100));
}
/** Formate, die von der Mitte aus zeichnen */
const BI_FMT = ['bi', 'pm', 'st', 'rd'];

/**
 * HTML für einen Regler.
 * attr: Daten-Attribut (z. B. 'data-p="bright"'), label: Name darunter, lo/hi: Bedeutung links/rechts (Screenreader, Anzeige),
 * cls: zusätzliche Klasse (z. B. 'own' für orange), bi: von der Mitte aus, size: 'sm' ohne Beschriftung
 */
export function knob({ attr, value, def = 0.5, label = '', lo = '', hi = '', cls = '', bi = false, fmt = '', style = '' }) {
  bi = bi || BI_FMT.includes(fmt);
  const v = Math.max(0, Math.min(1, +value || 0)), p = paths(v, bi);
  return `<div class="knob ${cls}" role="slider" tabindex="0" ${attr}${style ? ` style="${style}"` : ''} data-v="${v}" data-def="${def}"${bi ? ' data-bi="1"' : ''}${fmt ? ` data-fmt="${fmt}"` : ''}
    aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}" aria-label="${esc(label || hi)}${lo ? ` (${esc(lo)} bis ${esc(hi)})` : ''}" title="${esc(lo && hi ? `${lo} ↔ ${hi}` : label)}">
    <svg viewBox="0 0 40 40" aria-hidden="true"><path class="k-track" d="${arc(A0, A1)}"/><path class="k-val" d="${p.val}"/><circle class="k-cap" cx="20" cy="20" r="10.5"/><path class="k-ptr" d="${p.ptr}"/></svg>
    ${label ? `<span class="k-l">${esc(label)}</span>` : ''}<span class="k-v">${knobText(v, fmt)}</span>
  </div>`;
}

function setKnob(el, v, ev) {
  v = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
  const changed = v !== +el.dataset.v;
  el.dataset.v = v; el.value = v;
  el.setAttribute('aria-valuenow', Math.round(v * 100));
  const p = paths(v, !!el.dataset.bi);
  el.querySelector('.k-val').setAttribute('d', p.val);
  el.querySelector('.k-ptr').setAttribute('d', p.ptr);
  el.querySelector('.k-v').textContent = knobText(v, el.dataset.fmt);
  if (changed && ev === 'input') el.dispatchEvent(new Event('input', { bubbles: true }));
  if (ev === 'change') el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Einmal pro Container aufrufen: Ziehen, Doppeltipp und Tastatur für alle Regler darin */
export function initKnobs(root) {
  let drag = null, lastTap = { el: null, t: 0 };
  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.knob');
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    el.value = +el.dataset.v;
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, v: +el.dataset.v, moved: false, fine: e.shiftKey };
    el.classList.add('active');
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = drag.y - e.clientY, dx = e.clientX - drag.x;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    const range = drag.fine ? 600 : 160; // 160 px für den ganzen Weg
    setKnob(drag.el, drag.v + (dy + dx * 0.6) / range, 'input');
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { el, moved } = drag;
    drag = null;
    el.classList.remove('active');
    if (moved) { setKnob(el, +el.dataset.v, 'change'); return; }
    const now = Date.now();
    if (lastTap.el === el && now - lastTap.t < 350) { // Doppeltipp: zurück auf Standard
      setKnob(el, +el.dataset.def, 'input'); setKnob(el, +el.dataset.def, 'change');
      lastTap = { el: null, t: 0 };
    } else lastTap = { el, t: now };
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.knob');
    if (!el) return;
    const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2 }[e.key];
    if (d == null) return;
    e.preventDefault();
    el.value = +el.dataset.v;
    setKnob(el, +el.dataset.v + d, 'input'); setKnob(el, +el.dataset.v, 'change');
  });
}
