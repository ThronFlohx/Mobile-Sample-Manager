// ui.js — Dialoge, Toasts, Busy-Overlay, kleine Helfer
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fmtSec(sec) {
  if (sec < 10) return sec.toFixed(2).replace('.', ',') + ' s';
  if (sec < 60) return sec.toFixed(1).replace('.', ',') + ' s';
  const m = Math.floor(sec / 60); const s = Math.round(sec % 60);
  return m + ':' + String(s).padStart(2, '0') + ' min';
}
export function fmtMB(bytes) {
  return (bytes / 1048576).toFixed(bytes < 10485760 ? 2 : 1).replace('.', ',') + ' MB';
}
export function fmtNum(n, d = 1) { return Number(n).toFixed(d).replace('.', ','); }

/** SVG-Icon aus dem Sprite */
export const ic = (name, cls = '') => `<svg class="i ${cls}"><use href="#i-${name}"/></svg>`;
/** iOS-Schalter als Formularzeile */
export const switchRow = (id, label, checked = false) =>
  `<label class="toggle"><span>${label}</span><input type="checkbox" class="switch" id="${id}"${checked ? ' checked' : ''}></label>`;

let toastTimer = null, toastHide = null;
export function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  clearTimeout(toastTimer); clearTimeout(toastHide);
  t.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  toastTimer = setTimeout(() => {
    t.classList.remove('show');
    toastHide = setTimeout(() => { t.hidden = true; }, 350);
  }, ms);
}

/** Hinweis sofort ausblenden (z. B. beim Tabwechsel) */
export function hideToast() {
  const t = $('#toast');
  clearTimeout(toastTimer); clearTimeout(toastHide);
  t.classList.remove('show');
  toastHide = setTimeout(() => { t.hidden = true; }, 350);
}

export async function busy(text, fn) {
  const b = $('#busy');
  $('#busyText').textContent = text || 'Bitte warten…';
  b.hidden = false;
  // UI zeichnen lassen, bevor rechenintensive Arbeit startet
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  try { return await fn(); } finally { b.hidden = true; }
}
export function setBusyText(text) { $('#busyText').textContent = text; }

let modalResolve = null;
let modalHideTimer = null;
/**
 * Dialog anzeigen.
 * buttons: [{ label, value, cls }] – liefert value des geklickten Buttons (Abbrechen/Backdrop → null).
 * onOpen(bodyEl) erlaubt Interaktion / Live-Vorschau.
 */
export function modal({ title, html = '', buttons = [{ label: 'OK', value: true, cls: 'primary' }], onOpen, cancelable = true }) {
  const m = $('#modal');
  $('#modalTitle').textContent = title || '';
  const body = $('#modalBody');
  body.innerHTML = html;
  const bwrap = $('#modalButtons');
  bwrap.innerHTML = '';
  return new Promise((resolve) => {
    modalResolve = resolve;
    const close = (v) => {
      m.classList.remove('open');
      clearTimeout(modalHideTimer);
      modalHideTimer = setTimeout(() => { m.hidden = true; }, 380);
      m.onclick = null;
      document.removeEventListener('keydown', onKey);
      modalResolve = null;
      resolve(v);
    };
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = async () => {
        if (b.validate && !(await b.validate(body))) return;
        close(typeof b.value === 'function' ? b.value(body) : b.value);
      };
      bwrap.appendChild(el);
    }
    const onKey = (e) => {
      if (e.key === 'Escape' && cancelable) close(null);
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        const primary = [...bwrap.children].find((x) => x.classList.contains('primary'));
        if (primary) { e.preventDefault(); primary.click(); }
      }
    };
    document.addEventListener('keydown', onKey);
    m.onclick = (e) => { if (e.target === m && cancelable) close(null); };
    clearTimeout(modalHideTimer);
    const wasOpen = !m.hidden && m.classList.contains('open');
    m.hidden = false;
    if (!wasOpen) { void m.offsetHeight; requestAnimationFrame(() => m.classList.add('open')); } else m.classList.add('open');
    if (onOpen) onOpen(body, close);
    const first = body.querySelector('input[type=text], input[type=number]');
    if (first && matchMedia('(pointer: fine)').matches) setTimeout(() => { first.focus(); first.select?.(); }, 50);
  });
}

export function confirmDialog(title, html, okLabel = 'OK', danger = false) {
  return modal({
    title, html,
    buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: okLabel, value: true, cls: danger ? 'danger' : 'primary' }],
  });
}

export function alertDialog(title, html) {
  return modal({ title, html, buttons: [{ label: 'OK', value: true, cls: 'primary' }] });
}

export const isTouch = () => matchMedia('(pointer: coarse)').matches;
