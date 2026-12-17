// peek.js — Schwebendes Fenster mit einer zweiten .all: stöbern, anhören, in die eigene .all ziehen
import * as E from './e2s.js';
import { insertSamples } from './library.js';
import { lib } from './state.js';
import { $, $$, esc, fmtSec, toast, busy, alertDialog, ic } from './ui.js';
import { playSample, stopSample, isPlaying } from './audio.js';

const S = { file: '', samples: [], sel: new Set(), min: false };
const catName = (id) => E.CATEGORIES[id] ?? 'User';
let inited = false;

export async function openPeek() {
  init();
  if (!S.samples.length) { if (!(await pickFile())) return; }
  show();
}

function pickFile() {
  return new Promise((resolve) => {
    const inp = $('#filePeek');
    inp.onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return resolve(false);
      try {
        await busy('Lese ' + f.name + ' …', async () => {
          const { samples } = E.parseAll(await f.arrayBuffer());
          S.file = f.name; S.samples = samples; S.sel.clear();
        });
        renderList();
        resolve(true);
      } catch (err) { alertDialog('Datei konnte nicht gelesen werden', esc(err.message || String(err))); resolve(false); }
    };
    inp.click();
  });
}

function show() {
  const el = $('#peek');
  el.hidden = false;
  el.classList.toggle('min', S.min);
  requestAnimationFrame(() => el.classList.add('open'));
  renderList();
}
function close() {
  stopSample();
  const el = $('#peek');
  el.classList.remove('open');
  setTimeout(() => { el.hidden = true; }, 300);
}

function rowHtml(s) {
  const on = S.sel.has(s.uid);
  return `<li class="prow${on ? ' sel' : ''}" data-uid="${s.uid}">
    <span class="pgrip" title="Auf einen Slot in deiner Liste ziehen">${ic('grip')}</span>
    <button class="pplay${isPlaying(s.uid) ? ' playing' : ''}" aria-label="Anhören">${ic(isPlaying(s.uid) ? 'stop' : 'play')}</button>
    <div class="pmeta"><div class="pname"><span class="pslot">${s.osc}</span>${esc(s.name || '(ohne Name)')}</div>
      <div class="psub">${catName(s.category)} · ${fmtSec(E.sampleDuration(s))}</div></div>
    <button class="padd" aria-label="In meine .all übernehmen">${ic('plus')}</button>
  </li>`;
}

function renderList() {
  if (!inited) return;
  const q = $('#peekSearch').value.trim().toLowerCase();
  const vis = S.samples.filter((s) => !q || s.name.toLowerCase().includes(q) || String(s.osc).startsWith(q) || catName(s.category).toLowerCase().includes(q));
  $('#peekTitle').textContent = S.file || 'Zweite .all';
  $('#peekSub').textContent = `${S.samples.length} Samples`;
  $('#peekList').innerHTML = vis.map(rowHtml).join('') || '<li class="pempty">Keine Treffer</li>';
  const n = S.sel.size;
  const bytes = S.samples.filter((s) => S.sel.has(s.uid)).reduce((a, s) => a + E.sampleBytes(s), 0);
  $('#peekSelInfo').textContent = n ? `${n} ausgewählt · ${E.bytesToSec(bytes).toFixed(1).replace('.', ',')} s` : 'Tippen: auswählen · ≡ ziehen: einfügen';
  $('#peekAdd').disabled = !n;
  $('#peekAdd').textContent = n ? `Übernehmen (${n})` : 'Übernehmen';
}

async function addToLib(list, at = null) {
  stopSample();
  const res = await insertSamples(list, { at, label: `${list.length} aus ${S.file} übernommen` });
  if (res) {
    toast(`${list.length} Sample${list.length > 1 ? 's' : ''} übernommen → Slot ${res.map((s) => s.osc).join(', ')}`, 3000);
    S.sel.clear(); renderList();
  }
}

function init() {
  if (inited) return;
  inited = true;
  const el = $('#peek');
  const place = (x, y) => {
    x = Math.max(4, Math.min(window.innerWidth - 120, x)); y = Math.max(4, Math.min(window.innerHeight - 60, y));
    Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
  };
  // Position merken
  try { const pos = JSON.parse(localStorage.getItem('peekPos') || 'null'); if (pos) { place(pos.x, pos.y); } } catch (e) { /* ignore */ }

  $('#peekClose').onclick = close;
  $('#peekMin').onclick = () => { S.min = !S.min; el.classList.toggle('min', S.min); };
  $('#peekOpen').onclick = async () => { if (await pickFile()) show(); };
  $('#peekSearch').oninput = renderList;
  $('#peekAdd').onclick = () => addToLib(S.samples.filter((s) => S.sel.has(s.uid)));

  // Fenster verschieben (Kopfzeile)
  $('#peekHead').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    el.classList.add('moving');
    const move = (ev) => {
      const x = Math.max(4, Math.min(window.innerWidth - r.width - 4, ev.clientX - dx));
      const y = Math.max(4, Math.min(window.innerHeight - 60, ev.clientY - dy));
      place(x, y);
    };
    const up = () => {
      el.classList.remove('moving');
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      const rr = el.getBoundingClientRect();
      localStorage.setItem('peekPos', JSON.stringify({ x: Math.round(rr.left), y: Math.round(rr.top) }));
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
  $('#peekHead').addEventListener('dblclick', () => { S.min = !S.min; el.classList.toggle('min', S.min); });

  const list = $('#peekList');
  list.addEventListener('click', (e) => {
    const row = e.target.closest('.prow');
    if (!row) return;
    const s = S.samples.find((x) => x.uid === row.dataset.uid);
    if (e.target.closest('.pplay')) {
      if (isPlaying(s.uid)) { stopSample(); renderList(); return; }
      playSample(s, renderList); renderList(); return;
    }
    if (e.target.closest('.padd')) { addToLib([s]); return; }
    if (e.target.closest('.pgrip')) return;
    if (S.sel.has(s.uid)) S.sel.delete(s.uid); else S.sel.add(s.uid);
    renderList();
  });

  // Ziehen auf einen Slot der eigenen Liste
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.pgrip');
    const row = grip && grip.closest('.prow');
    if (!row) return;
    e.preventDefault();
    const s = S.samples.find((x) => x.uid === row.dataset.uid);
    const items = S.sel.has(s.uid) ? S.samples.filter((x) => S.sel.has(x.uid)) : [s];
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.innerHTML = `${ic('wave')}<span>${esc(items.length > 1 ? `${items.length} Samples` : s.name)}</span>`;
    document.body.appendChild(ghost);
    let target = null, scrollV = 0;
    const scroller = setInterval(() => { if (scrollV) window.scrollBy(0, scrollV); }, 16);
    const mark = (t) => { $$('#list .drop-on').forEach((r) => r.classList.remove('drop-on')); if (t) t.classList.add('drop-on'); };
    const move = (ev) => {
      ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY - 18}px)`;
      ghost.style.pointerEvents = 'none';
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const inPeek = under && under.closest('#peek');
      target = !inPeek && under ? under.closest('#list .row[data-osc]') : null;
      ghost.classList.toggle('ok', !!target);
      ghost.querySelector('span').textContent = target ? `→ Slot ${target.dataset.osc}` : (items.length > 1 ? `${items.length} Samples` : s.name);
      mark(target);
      scrollV = ev.clientY < 110 ? -12 : ev.clientY > window.innerHeight - 150 ? 12 : 0;
    };
    const up = () => {
      clearInterval(scroller);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      ghost.remove(); mark(null);
      if (target) addToLib(items, +target.dataset.osc);
    };
    move(e);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
}

export const peekState = S;
export const _test = { addToLib };
void lib;
