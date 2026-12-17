// hub.js — Sample Hub: Posts mit Samples hochladen, durchstöbern, anhören und in die eigene .all übernehmen.
// Backend: Supabase (Tabelle "posts" + öffentlicher Bucket "kits"), Einrichtung siehe supabase/setup.sql.
// Ein Post = Metadaten (Name, Beschreibung, Sample-Liste) + pro Sample eine verlustfrei komprimierte Datei
// (kits/<post-id>/<n>.msz). Beim Reinhören wird nur das eine Sample geladen.
import * as E from './e2s.js';
import * as O from './ops.js';
import { HUB } from './hub-config.js';
import { lib } from './state.js';
import { insertSamples, getSelected } from './library.js';
import { packSample, unpackSample } from './codec.js';
import { decodeAudioFile } from './audio.js';
import { floatChannelsToInt16, trailingSilenceCut, cutInt16 } from './dsp.js';
import { $, $$, esc, fmtSec, toast, busy, setBusyText, modal, confirmDialog, alertDialog, ic, switchRow } from './ui.js';
import { playSample, stopSample, isPlaying } from './audio.js';

const PAGE = 15;
const MAX_FILE = 50 * 1024 * 1024;
const PARALLEL = 4;
const PREVIEW_ROWS = 6;
const fmtSec1 = (s) => s.toFixed(1).replace('.', ',') + ' s';
const fmtMB = (b) => (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
const catName = (id) => E.CATEGORIES[id] ?? 'User';

const H = {
  posts: [], offset: 0, done: false, loading: false, q: '', error: null, loaded: false,
  cache: new Map(),     // "postId/i" → Promise<sample>
  sel: new Map(),       // postId → Set(index)
  open: new Set(),      // Posts mit aufgeklappter Sample-Liste
  playing: null,        // { id, i }
  compose: null,        // { items: [{ s, from }] } während ein Post erstellt wird
};
let switchTab = () => {};

// ---------------------------------------------------------------- Backend
export const hubReady = () => !!(HUB.url && HUB.anonKey);
const base = () => HUB.url.trim().replace(/\/+$/, '');
// Neue Keys (sb_publishable_…) gehören NUR in "apikey" – im Authorization-Header lehnt Supabase sie ab.
// Der alte anon-Key ist ein JWT (eyJ…) und darf zusätzlich als Bearer mitgeschickt werden.
const key = () => (HUB.anonKey || '').trim();
const authHeaders = (extra = {}) => ({ apikey: key(), ...(key().startsWith('eyJ') ? { Authorization: `Bearer ${key()}` } : {}), ...extra });
async function errorOf(r) {
  let t = ''; try { t = await r.text(); } catch (e) { /* egal */ }
  try { const j = JSON.parse(t); t = j.message || j.error || j.msg || t; } catch (e) { /* kein JSON */ }
  return new Error(`Server: ${r.status} ${t}`.trim());
}
async function api(path, opts = {}) {
  const r = await fetch(base() + path, { ...opts, headers: authHeaders(opts.headers) });
  if (!r.ok) throw await errorOf(r);
  return r;
}
const COLS = 'id,created_at,author,description,samples,sample_count,bytes,file';
export async function fetchPosts({ q = '', offset = 0, limit = PAGE } = {}) {
  let path = `/rest/v1/posts?select=${COLS}&order=created_at.desc&limit=${limit}&offset=${offset}`;
  const clean = q.replace(/[,()*:%\\"']/g, ' ').trim();
  if (clean) {
    const v = encodeURIComponent(`*${clean}*`);
    path += `&or=(author.ilike.${v},description.ilike.${v})`;
  }
  return (await api(path)).json();
}
const objPath = (folder, f) => `${encodeURIComponent(folder)}/${encodeURIComponent(f)}`;
const fileUrl = (folder, f) => `${base()}/storage/v1/object/public/kits/${objPath(folder, f)}`;

function uploadFile(folder, f, bytes, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${base()}/storage/v1/object/kits/${objPath(folder, f)}`);
    const h = authHeaders({ 'Content-Type': 'application/octet-stream', 'x-upsert': 'false', 'cache-control': '31536000' });
    for (const [k, v] of Object.entries(h)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`Upload fehlgeschlagen (${x.status}) ${x.responseText.slice(0, 200)}`)));
    x.onerror = () => reject(new Error('Keine Verbindung zum Sample Hub'));
    x.send(new Blob([bytes]));
  });
}
async function removeFiles(folder, names) {
  if (!names.length) return;
  try {
    await api('/storage/v1/object/kits', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: names.map((f) => `${folder}/${f}`) }) });
  } catch (e) { /* bleibt verwaist */ }
}
/** Mehrere Aufgaben mit begrenzter Parallelität */
async function pool(items, n, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
async function sha256hex(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- Hub-Schlüssel
// Jede Person hat einen geheimen Schlüssel (128 Bit). Daraus werden abgeleitet:
//  · die Post-ID: 64 Bit Zufall + 64 Bit HMAC(Schlüssel, Zufall) → eigene Posts sind ohne Server erkennbar
//  · der Lösch-Token: HMAC(Schlüssel, ID) – der Server kennt nur dessen SHA-256 (delete_hash)
// Wer den Schlüssel auf einem anderen Gerät eingibt, kann dort seine Posts wieder löschen.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function toB32(bytes) {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = ((val << 8) | b) & 0xffff; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) out += B32[(val << (5 - bits)) & 31];
  return out;
}
const KEY_LEN = 26;
/** Eingabe normalisieren (Leerzeichen, Bindestriche, Verwechsler O/I/L); null wenn ungültig */
function parseKey(s) {
  const k = String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return k.length === KEY_LEN && [...k].every((c) => B32.includes(c)) ? k : null;
}
const fmtKey = (k) => k.match(/.{1,4}/g).join('-');
const keyList = () => { try { const k = JSON.parse(localStorage.getItem('hubKeys') || '[]'); return Array.isArray(k) ? k.filter(parseKey) : []; } catch (e) { return []; } };
function myKey() {
  let k = keyList();
  if (!k.length) { k = [toB32(crypto.getRandomValues(new Uint8Array(16)))]; localStorage.setItem('hubKeys', JSON.stringify(k)); }
  return k[0];
}
/** Schlüssel übernehmen: wird der aktive (für neue Posts), ältere bleiben zum Erkennen gespeichert */
function addKey(k) {
  const list = [k, ...keyList().filter((x) => x !== k)];
  localStorage.setItem('hubKeys', JSON.stringify(list));
}
const hmacKeys = new Map();
async function hmacHex(key, msg) {
  if (!hmacKeys.has(key)) hmacKeys.set(key, crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  const sig = await crypto.subtle.sign('HMAC', await hmacKeys.get(key), new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function newPostId(key) {
  const nonce = randomHex(8);
  const tag = (await hmacHex(key, 'own:' + nonce)).slice(0, 16);
  const x = nonce + tag;
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
const deleteToken = (key, id) => hmacHex(key, 'del:' + String(id).toLowerCase());
// Ältere Version: Token pro Post lokal gespeichert
const myTokens = () => { try { return JSON.parse(localStorage.getItem('hubTokens') || '{}'); } catch (e) { return {}; } };
const dropToken = (id) => { const t = myTokens(); if (!(id in t)) return; delete t[id]; localStorage.setItem('hubTokens', JSON.stringify(t)); };
/** Lösch-Token, falls der Post von mir ist (sonst null) */
async function ownerToken(p) {
  const legacy = myTokens()[p.id];
  if (legacy) return legacy;
  const h = String(p.id).replace(/-/g, '').toLowerCase();
  if (h.length !== 32) return null;
  for (const k of keyList()) {
    if ((await hmacHex(k, 'own:' + h.slice(0, 16))).slice(0, 16) === h.slice(16)) return deleteToken(k, p.id);
  }
  return null;
}
const markMine = (rows) => Promise.all(rows.map(async (p) => { p._tok = await ownerToken(p); }));

/** Ein Sample eines Posts laden (nur diese eine Datei) */
function getSample(post, i) {
  const key = `${post.id}/${i}`;
  if (!H.cache.has(key)) {
    const meta = post.samples[i];
    if (!meta || !meta.f) return Promise.reject(new Error('Sample fehlt'));
    const p = fetch(fileUrl(post.file, meta.f)).then(async (r) => {
      if (!r.ok) throw new Error(`Sample nicht ladbar (${r.status})`);
      return unpackSample(new Uint8Array(await r.arrayBuffer()), 501 + i);
    });
    p.catch(() => H.cache.delete(key));
    H.cache.set(key, p);
  }
  return H.cache.get(key);
}

// ---------------------------------------------------------------- Feed
function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  if (s < 86400 * 7) { const d = Math.floor(s / 86400); return d === 1 ? 'gestern' : `vor ${d} Tagen`; }
  return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
}
function hueOf(name) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }

function postHtml(p) {
  const sel = H.sel.get(p.id) || new Set();
  const list = Array.isArray(p.samples) ? p.samples : [];
  const open = H.open.has(p.id) || list.length <= PREVIEW_ROWS + 1;
  const shown = open ? list : list.slice(0, PREVIEW_ROWS);
  const totalSec = list.reduce((a, x) => a + (+x.dur || 0), 0);
  const mine = !!p._tok;
  const row = (x, i) => {
    const playing = H.playing && H.playing.id === p.id && H.playing.i === i;
    return `<li class="ps${sel.has(i) ? ' sel' : ''}" data-i="${i}">
      <button class="ps-play${playing ? ' playing' : ''}" aria-label="Anhören">${ic(playing ? 'stop' : 'play')}</button>
      <div class="ps-meta"><div class="ps-name">${esc(x.name || 'Sample')}</div><div class="ps-sub">${catName(x.cat)}${x.loop ? ' · Loop' : ''} · ${fmtSec(+x.dur || 0)}</div></div>
      <span class="ps-check">${ic('check')}</span></li>`;
  };
  return `<article class="post card" data-id="${p.id}">
    <header class="post-head">
      <span class="avatar" style="--h:${hueOf(p.author)}">${esc((p.author.trim()[0] || '?').toUpperCase())}</span>
      <div class="post-who"><div class="post-author">${esc(p.author)}${mine ? ' <span class="me-tag">Du</span>' : ''}</div>
        <div class="post-meta">${timeAgo(p.created_at)} · ${list.length} Sample${list.length === 1 ? '' : 's'} · ${fmtSec1(totalSec)}</div></div>
      ${mine ? `<button class="icon-btn sm post-del" aria-label="Post löschen" title="Post löschen">${ic('trash')}</button>` : ''}
    </header>
    ${p.description ? `<p class="post-desc">${esc(p.description).replace(/\n/g, '<br>')}</p>` : ''}
    <ul class="post-samples">${shown.map(row).join('')}</ul>
    ${!open ? `<button class="post-expand">Alle ${list.length} Samples anzeigen ${ic('down')}</button>` : ''}
    <footer class="post-actions">
      <button class="btn small post-import-sel"${sel.size ? '' : ' disabled'}>${ic('check')}${sel.size ? `${sel.size} importieren` : 'Auswahl importieren'}</button>
      <button class="btn small primary post-import-all">${ic('arrow-in')}Alle importieren</button>
    </footer>
  </article>`;
}

function renderFeed() {
  const root = $('#hubFeed');
  if (!root) return;
  if (H.error && !H.posts.length) {
    root.innerHTML = `<div class="card hub-msg">${ic('info')}<div><b>Sample Hub nicht erreichbar</b><p class="muted small">${esc(H.error)}</p>
      <button class="btn small" id="hubRetry">Erneut versuchen</button></div></div>`;
    $('#hubRetry').onclick = () => reload();
  } else if (!H.posts.length && H.loaded) {
    root.innerHTML = H.q
      ? `<div class="empty-state small">Keine Posts zu „${esc(H.q)}“ gefunden.</div>`
      : `<div class="empty-state hub-empty">
          <div class="hero-icon">${ic('hub')}</div>
          <h2>Noch ist es ruhig hier</h2>
          <p>Teile als Erste:r deine Samples – ein Drumkit, eine Melodie oder Loops aus dem Cutter.</p>
          <p><button class="btn primary large hub-first">${ic('plus')}Ersten Post erstellen</button></p>
        </div>`;
    const first = $('.hub-first', root);
    if (first) first.onclick = () => openCompose();
  } else {
    root.innerHTML = H.posts.map(postHtml).join('');
  }
  const more = $('#hubMore');
  more.hidden = H.done || !H.posts.length;
  more.disabled = H.loading;
  more.textContent = H.loading ? 'Lade …' : 'Mehr laden';
  $('#hubLoading').hidden = !(H.loading && !H.posts.length);
}
function rerenderPost(id) {
  const el = $(`#hubFeed .post[data-id="${id}"]`);
  const p = H.posts.find((x) => x.id === id);
  if (el && p) el.outerHTML = postHtml(p);
}

async function loadPage() {
  if (H.loading || H.done) return;
  H.loading = true; renderFeed();
  try {
    const rows = await fetchPosts({ q: H.q, offset: H.offset });
    await markMine(rows);
    H.posts.push(...rows.filter((r) => !H.posts.some((p) => p.id === r.id)));
    H.offset += rows.length;
    H.done = rows.length < PAGE;
    H.error = null;
  } catch (e) {
    H.error = e.message === 'Failed to fetch' ? 'Keine Internetverbindung?' : e.message;
  }
  H.loading = false; H.loaded = true;
  renderFeed();
}
function reload() {
  H.posts = []; H.offset = 0; H.done = false; H.error = null; H.loaded = false;
  loadPage();
}

async function playIdx(p, i) {
  if (H.playing && H.playing.id === p.id && H.playing.i === i) { stopSample(); H.playing = null; rerenderPost(p.id); return; }
  const btn = $(`#hubFeed .post[data-id="${p.id}"] .ps[data-i="${i}"] .ps-play`);
  btn?.classList.add('loading');
  try {
    const s = await getSample(p, i);
    const prev = H.playing;
    H.playing = { id: p.id, i };
    if (prev && prev.id !== p.id) rerenderPost(prev.id);
    playSample(s, () => { if (H.playing && H.playing.id === p.id && H.playing.i === i) { H.playing = null; rerenderPost(p.id); } });
    rerenderPost(p.id);
  } catch (e) {
    btn?.classList.remove('loading');
    toast(e.message || String(e));
  }
}

async function importPost(p, onlySel) {
  const idx = onlySel ? [...(H.sel.get(p.id) || [])].sort((a, b) => a - b) : p.samples.map((_, i) => i);
  if (!idx.length) return;
  let list;
  try {
    let done = 0;
    list = await busy('Lade Samples …', () => pool(idx, PARALLEL, async (i) => {
      const s = await getSample(p, i);
      setBusyText(`Lade Samples … ${++done}/${idx.length}`);
      return s;
    }));
  } catch (e) { return alertDialog('Download fehlgeschlagen', esc(e.message || String(e))); }
  stopSample(); H.playing = null;
  const out = await insertSamples(list, { label: `${list.length} aus dem Sample Hub (${p.author})` });
  if (!out) return;
  H.sel.delete(p.id); rerenderPost(p.id);
  const slots = out.map((s) => s.osc);
  toast(`${list.length} Sample${list.length > 1 ? 's' : ''} in deine .all übernommen · Slot ${slots[0]}${slots.length > 1 ? '–' + slots[slots.length - 1] : ''}`, 3200);
}

async function deletePost(p) {
  if (!(await confirmDialog('Post löschen?', `„${esc(p.description || p.author)}“ und alle ${p.sample_count} Samples werden aus dem Sample Hub entfernt.`, 'Löschen', true))) return;
  try {
    await busy('Lösche …', async () => {
      const r = await api('/rest/v1/rpc/delete_post', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: p.id, token: p._tok }) });
      const folder = await r.json();
      if (!folder) throw new Error('Löschen nicht erlaubt.');
      await removeFiles(folder, p.samples.map((m) => m.f).filter(Boolean));
    });
    dropToken(p.id);
    H.posts = H.posts.filter((x) => x.id !== p.id);
    renderFeed();
    toast('Post gelöscht');
  } catch (e) { alertDialog('Löschen fehlgeschlagen', esc(e.message || String(e))); }
}

// ---------------------------------------------------------------- Post erstellen
function composeHtml() {
  return `<div class="compose">
    <div class="form-row"><label for="hcName">Dein Name</label><input type="text" id="hcName" maxlength="40" autocomplete="nickname" placeholder="z. B. DJ Flo"></div>
    <div class="form-row"><label for="hcDesc">Beschreibung</label><textarea id="hcDesc" rows="3" maxlength="1000" placeholder="z. B. Melodie und Vocals aus meinem neuen Track, 128 BPM"></textarea></div>
    <div class="group-head"><div class="group-title">Samples hinzufügen</div><span class="muted small" id="hcSum"></span></div>
    <div class="compose-add">
      <button class="tile" data-src="device">${ic('doc-plus')}<span>Vom Gerät</span></button>
      <button class="tile" data-src="all">${ic('library')}<span>Aus meiner .all</span></button>
      <button class="tile" data-src="cutter">${ic('scissors')}<span>Aus dem Cutter</span></button>
    </div>
    <ul class="list compose-list" id="hcList"></ul>
    <p class="muted small compose-note">Beliebig viele Samples pro Post, z. B. ein ganzes Drumkit. Geteilt wird verlustfrei komprimiert in Mono · 48 kHz. Bitte nur Samples hochladen, die du teilen darfst.</p>
    <div class="compose-foot">
      <button class="btn" id="hcCancel">Abbrechen</button>
      <button class="btn primary" id="hcPost" disabled>${ic('share')}Veröffentlichen</button>
    </div>
  </div>`;
}

function renderCompose() {
  const c = H.compose;
  if (!c) return;
  const list = $('#hcList');
  list.innerHTML = c.items.map((it, i) => `<li class="row" data-ci="${i}">
      <span class="slot">${i + 1}</span>
      <button class="play${isPlaying(it.s.uid) ? ' playing' : ''}" aria-label="Anhören">${ic(isPlaying(it.s.uid) ? 'stop' : 'play')}</button>
      <div class="meta"><input class="ci-name" value="${esc(it.s.name)}" maxlength="16" spellcheck="false" aria-label="Name"><div class="sub">${esc(it.from)} · ${catName(it.s.category)} · ${fmtSec(E.sampleDuration(it.s))}</div></div>
      <button class="more ci-del" aria-label="Entfernen">${ic('x')}</button></li>`).join('')
    || '';
  const bytes = c.items.reduce((a, it) => a + E.sampleBytes(it.s), 0);
  const dur = c.items.reduce((a, it) => a + E.sampleDuration(it.s), 0);
  $('#hcSum').textContent = c.items.length ? `${c.items.length} · ${fmtSec1(dur)} · ${fmtMB(bytes)}` : '';
  validate();
}
function validate() {
  const ok = H.compose && H.compose.items.length && $('#hcName').value.trim();
  $('#hcPost').disabled = !ok;
}

function addItems(samples, from) {
  for (const s of samples) H.compose.items.push({ s: { ...s, uid: E.newUid() }, from });
  renderCompose();
  if (samples.length) toast(`${samples.length} hinzugefügt`);
}

export function openCompose(initial = [], from = 'Bibliothek') {
  if (!hubReady()) { switchTab('hub'); return; }
  switchTab('hub');
  H.compose = { items: [] };
  $('#hubMain').hidden = true;
  const box = $('#hubCompose');
  box.hidden = false;
  box.innerHTML = composeHtml();
  $('#hcName').value = localStorage.getItem('hubName') || '';
  $('#hcName').oninput = validate;
  $('#hcCancel').onclick = closeCompose;
  $('#hcPost').onclick = publish;
  $$('.compose-add .tile', box).forEach((t) => { t.onclick = () => addFrom(t.dataset.src); });
  const list = $('#hcList');
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[data-ci]');
    if (!li) return;
    const it = H.compose.items[+li.dataset.ci];
    if (e.target.closest('.ci-del')) { if (isPlaying(it.s.uid)) stopSample(); H.compose.items.splice(+li.dataset.ci, 1); renderCompose(); return; }
    if (e.target.closest('.play')) { if (isPlaying(it.s.uid)) stopSample(); else playSample(it.s, renderCompose); renderCompose(); }
  });
  list.addEventListener('change', (e) => {
    const li = e.target.closest('[data-ci]');
    if (li && e.target.classList.contains('ci-name')) {
      const it = H.compose.items[+li.dataset.ci];
      it.s = { ...it.s, name: E.sanitizeName(e.target.value) || it.s.name };
      e.target.value = it.s.name;
    }
  });
  if (initial.length) addItems(initial, from); else renderCompose();
  setNav();
  window.scrollTo({ top: 0 });
}
function closeCompose() {
  stopSample();
  H.compose = null;
  $('#hubCompose').hidden = true;
  $('#hubCompose').innerHTML = '';
  $('#hubMain').hidden = false;
  setNav();
}

async function addFrom(src) {
  if (src === 'device') {
    const inp = $('#fileHub');
    inp.onchange = async (e) => {
      const fs = [...e.target.files]; e.target.value = '';
      if (!fs.length) return;
      const out = [], failed = [];
      await busy('Lese Dateien …', async () => {
        for (let i = 0; i < fs.length; i++) {
          setBusyText(`Wandle um ${i + 1}/${fs.length}: ${fs[i].name}`);
          try {
            const dec = await decodeAudioFile(fs[i]);
            let pcm = floatChannelsToInt16(dec.channels);
            const cut = trailingSilenceCut(pcm, dec.channels.length, dec.rate);
            if (!cut.silent && cut.newFrames < cut.frames) pcm = cutInt16(pcm, dec.channels.length, cut.newFrames, dec.rate);
            const base = fs[i].name.replace(/\.[^.]+$/, '');
            out.push(E.createSample({ pcm, rate: dec.rate, channels: dec.channels.length, name: base, osc: 501, category: O.guessCategory(base, E.CAT) }));
          } catch (err) { failed.push(fs[i].name); }
          await new Promise((r) => setTimeout(r, 0));
        }
      });
      addItems(out, 'Gerät');
      if (failed.length) alertDialog('Nicht lesbar', failed.map(esc).join('<br>'));
    };
    inp.click();
    return;
  }
  if (src === 'all') {
    if (!lib.loaded || !lib.samples.length) return alertDialog('Keine .all geöffnet', 'Öffne zuerst im Tab „Bibliothek“ deine e2sSample.all.');
    const pre = new Set(getSelected().map((s) => s.uid));
    const res = await pickDialog('Aus meiner .all', lib.samples.map((s) => ({ key: s.uid, label: esc(s.name), chip: s.osc, sub: fmtSec(E.sampleDuration(s)), on: pre.has(s.uid) })));
    if (res) addItems(lib.samples.filter((s) => res.has(s.uid)), '.all');
    return;
  }
  if (src === 'cutter') {
    const { cutterLanes, lanesToSamples } = await import('./cutter.js');
    const lanes = cutterLanes();
    if (!lanes.length) return alertDialog('Cutter ist leer', 'Schneide zuerst im Tab „Cutter“ einen Ausschnitt.');
    const res = await pickDialog('Aus dem Cutter', lanes.map((l) => ({ key: l.id, label: esc(l.name), chip: `${l.bars} T`, sub: l.sub, on: l.selected })));
    if (res && res.size) addItems(await lanesToSamples([...res]), 'Cutter');
  }
}

function pickDialog(title, items) {
  return modal({
    title,
    html: `<div class="dup-list recv-list">${items.map((it, i) => `<label class="dup${it.on ? ' keep' : ''}"><input type="checkbox" data-i="${i}"${it.on ? ' checked' : ''}>
        <span class="slot-chip">${it.chip}</span><span class="dup-name">${it.label}</span><span class="dup-tag">${it.sub}</span></label>`).join('')}</div>
      <div class="row-between"><button class="btn small plain" id="pkAll">Alle</button><span class="muted small" id="pkInfo"></span></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Hinzufügen', cls: 'primary',
      value: (b) => new Set($$('input[data-i]', b).filter((x) => x.checked).map((x) => items[+x.dataset.i].key)),
    }],
    onOpen: (b) => {
      const upd = () => {
        const n = $$('input[data-i]', b).filter((x) => x.checked).length;
        $$('.dup', b).forEach((l) => l.classList.toggle('keep', l.querySelector('input').checked));
        $('#pkInfo', b).textContent = `${n} ausgewählt`;
        $('#pkAll', b).textContent = n === items.length ? 'Keine' : 'Alle';
      };
      $('.recv-list', b).addEventListener('change', upd);
      $('#pkAll', b).onclick = () => { const all = $$('input[data-i]', b).every((x) => x.checked); $$('input[data-i]', b).forEach((x) => { x.checked = !all; }); upd(); };
      upd();
    },
  });
}

async function publish() {
  const c = H.compose;
  const author = $('#hcName').value.trim().slice(0, 40);
  const description = $('#hcDesc').value.trim().slice(0, 1000);
  if (!c || !c.items.length || !author) return;
  localStorage.setItem('hubName', author);
  if (c.items.length > E.POINTER_COUNT) return alertDialog('Zu viele Samples', `Maximal ${E.POINTER_COUNT} Samples pro Post – teile sie auf mehrere Posts auf.`);
  stopSample();
  const samples = c.items.map((it) => it.s);
  const key = myKey();
  const id = await newPostId(key);
  const token = await deleteToken(key, id);
  navigator.storage?.persist?.().catch(() => {});
  const tpl = E.fmtTemplateFrom(lib.samples) || E.fmtTemplateFrom(samples);
  const btn = $('#hcPost');
  btn.disabled = true;
  let row, uploaded = [];
  H.saved = null;
  try {
    await busy('Komprimiere …', async () => {
      // 1. verlustfrei komprimieren
      const files = [];
      for (let i = 0; i < samples.length; i++) {
        setBusyText(`Komprimiere ${i + 1}/${samples.length} …`);
        await new Promise((r) => setTimeout(r, 0));
        files.push(await packSample(samples[i], tpl));
      }
      const raw = samples.reduce((a, s) => a + E.sampleBytes(s), 0);
      const total = files.reduce((a, f) => a + f.length, 0);
      if (files.some((f) => f.length > MAX_FILE)) throw new Error('Ein Sample ist größer als 50 MB.');
      // 2. hochladen (je Sample eine Datei)
      const sent = new Array(files.length).fill(0);
      const pct = () => Math.round((100 * sent.reduce((a, b) => a + b, 0)) / total);
      await pool(files, PARALLEL, async (f, i) => {
        await uploadFile(id, `${i}.msz`, f, (p) => { sent[i] = p * f.length; setBusyText(`Lade hoch … ${pct()} % · ${fmtMB(total)} statt ${fmtMB(raw)}`); });
        sent[i] = f.length; uploaded.push(`${i}.msz`);
      });
      // 3. Post anlegen
      setBusyText('Veröffentliche …');
      row = {
        id, author, description, file: id,
        samples: samples.map((s, i) => ({ name: s.name, dur: Math.round(E.sampleDuration(s) * 100) / 100, cat: s.category, loop: !s.oneShot, f: `${i}.msz`, b: files[i].length })),
        sample_count: samples.length, bytes: total, delete_hash: await sha256hex(token),
      };
      await api('/rest/v1/posts', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) });
      H.saved = { raw, total };
    });
  } catch (e) {
    if (uploaded.length) await removeFiles(id, uploaded);
    btn.disabled = false;
    return alertDialog('Veröffentlichen fehlgeschlagen', esc(e.message === 'Failed to fetch' ? 'Keine Verbindung zum Sample Hub.' : e.message || String(e)));
  }
  closeCompose();
  const saved = H.saved ? Math.round(100 * (1 - H.saved.total / H.saved.raw)) : 0;
  toast(`Veröffentlicht · ${samples.length} Sample${samples.length > 1 ? 's' : ''}${saved > 0 ? ` · verlustfrei ${saved} % kleiner` : ''}`, 3200);
  H.q = ''; $('#hubSearch').value = '';
  reload();
  // Einmalig an das Sichern des Schlüssels erinnern
  if (!localStorage.getItem('hubKeySaved') && !localStorage.getItem('hubKeyAsked')) {
    localStorage.setItem('hubKeyAsked', '1');
    const ok = await confirmDialog('Hub-Schlüssel sichern?', 'Deine Posts kannst du nur löschen, solange die App dich erkennt. Nach einem Handywechsel oder dem Löschen der App-Daten brauchst du dafür deinen <b>Hub-Schlüssel</b>. Jetzt anzeigen und sichern?', 'Anzeigen');
    if (ok) keyDialog();
  }
}

/** Hub-Schlüssel anzeigen, sichern oder von einem anderen Gerät übernehmen */
async function keyDialog() {
  const k = myKey();
  const others = keyList().length - 1;
  const markSaved = () => localStorage.setItem('hubKeySaved', '1');
  const res = await modal({
    title: 'Dein Hub-Schlüssel',
    html: `<p class="small">Daran erkennt die App deine Posts – nur damit kannst du sie löschen. Sichere ihn z. B. in deinen Notizen oder im Passwort-Manager. Auf einem neuen Handy, in einem anderen Browser oder nach dem Löschen der App-Daten gibst du ihn unten ein.</p>
      <div class="hub-key" id="hkCode">${fmtKey(k).replace(/-/g, "-<wbr>")}</div>
      <div class="hub-key-actions"><button class="btn" id="hkCopy">${ic('copy')}Kopieren</button>${navigator.share ? `<button class="btn" id="hkShare">${ic('share')}Teilen</button>` : ''}</div>
      <p class="muted small">Gib ihn niemandem weiter – wer ihn hat, kann deine Posts löschen.</p>
      <div class="form-row"><label for="hkIn">Schlüssel von einem anderen Gerät eingeben</label><input type="text" id="hkIn" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-…"></div>
      <p class="small hk-err" id="hkErr" hidden>Das ist kein gültiger Hub-Schlüssel (26 Zeichen).</p>
      ${others > 0 ? `<p class="muted small">Außerdem ${others === 1 ? 'ist 1 älterer Schlüssel' : `sind ${others} ältere Schlüssel`} gespeichert – deine Posts damit werden weiterhin erkannt.</p>` : ''}`,
    buttons: [
      { label: 'Schließen', value: null, cls: 'ghost' },
      {
        label: 'Übernehmen', cls: 'primary',
        validate: (b) => { const v = b.querySelector('#hkIn').value.trim(); const ok = !v || !!parseKey(v); b.querySelector('#hkErr').hidden = ok; return ok; },
        value: (b) => parseKey(b.querySelector('#hkIn').value),
      },
    ],
    onOpen(body) {
      body.querySelector('#hkCopy').onclick = async () => {
        try { await navigator.clipboard.writeText(fmtKey(k)); markSaved(); toast('Hub-Schlüssel kopiert'); } catch (e) { toast('Kopieren nicht möglich – bitte abschreiben'); }
      };
      const sh = body.querySelector('#hkShare');
      if (sh) sh.onclick = () => navigator.share({ title: 'Mein Hub-Schlüssel (Mobile Sample Manager)', text: fmtKey(k) }).then(markSaved).catch(() => {});
    },
  });
  if (!res) return;
  if (res === k) return toast('Das ist bereits dein Schlüssel');
  addKey(res); markSaved();
  await markMine(H.posts);
  renderFeed();
  const n = H.posts.filter((p) => p._tok).length;
  toast(`Schlüssel übernommen${n ? ` · ${n} eigene${n > 1 ? '' : 'r'} Post${n > 1 ? 's' : ''} erkannt` : ''}`, 3000);
}

// ---------------------------------------------------------------- Aufbau
function setNav() {
  if (!$('#tab-hub').classList.contains('active')) return;
  $('#navTitle').textContent = H.compose ? 'Neuer Post' : 'Sample Hub';
  $('#fileLabel').textContent = H.compose ? 'Samples mit allen teilen' : 'Samples der Community – anhören & übernehmen';
}

export function initHub(opts) {
  switchTab = opts.switchTab;
  const tab = $('#tab-hub');
  if (!hubReady()) {
    tab.innerHTML = `<div class="empty-state">
      <div class="hero-icon">${ic('hub')}</div>
      <h2>Sample Hub</h2>
      <p>Hier teilt die Community Samples – anhören und mit einem Tipp in die eigene .all übernehmen.</p>
      <p class="muted small">Der Hub ist für diese Installation noch nicht verbunden. Der Betreiber der App muss einmalig ein kostenloses Supabase-Projekt anlegen und es in <code>js/hub-config.js</code> eintragen (Anleitung in der README).</p>
    </div>`;
    return;
  }
  tab.innerHTML = `
    <div id="hubMain">
      <div class="filters hub-top">
        <div class="searchbar"><svg class="i"><use href="#i-search"/></svg><input type="search" id="hubSearch" placeholder="Suchen" autocomplete="off"></div>
        <button class="icon-btn" id="hubKey" aria-label="Mein Hub-Schlüssel" title="Mein Hub-Schlüssel">${ic('key')}</button>
        <button class="btn primary" id="hubNew">${ic('plus')}Posten</button>
      </div>
      <div class="hub-loading" id="hubLoading" hidden><div class="spinner"></div></div>
      <div id="hubFeed" class="hub-feed"></div>
      <div class="hub-more"><button class="btn" id="hubMore" hidden>Mehr laden</button></div>
    </div>
    <div id="hubCompose" hidden></div>`;
  $('#hubNew').onclick = () => openCompose();
  $('#hubKey').onclick = keyDialog;
  $('#hubMore').onclick = loadPage;
  let t = null;
  $('#hubSearch').oninput = () => { clearTimeout(t); t = setTimeout(() => { H.q = $('#hubSearch').value.trim(); reload(); }, 350); };
  const feed = $('#hubFeed');
  feed.addEventListener('click', (e) => {
    const card = e.target.closest('.post');
    if (!card) return;
    const p = H.posts.find((x) => x.id === card.dataset.id);
    if (!p) return;
    if (e.target.closest('.post-del')) return deletePost(p);
    if (e.target.closest('.post-import-all')) return importPost(p, false);
    if (e.target.closest('.post-import-sel')) return importPost(p, true);
    if (e.target.closest('.post-expand')) { H.open.add(p.id); rerenderPost(p.id); return; }
    const ps = e.target.closest('.ps');
    if (!ps) return;
    const i = +ps.dataset.i;
    if (e.target.closest('.ps-play')) return playIdx(p, i);
    const s = H.sel.get(p.id) || new Set();
    if (s.has(i)) s.delete(i); else s.add(i);
    H.sel.set(p.id, s);
    rerenderPost(p.id);
  });
  // Weiterladen beim Scrollen ans Ende
  window.addEventListener('scroll', () => {
    if (!tab.classList.contains('active') || H.compose || H.done || H.loading || !H.loaded) return;
    if (window.innerHeight + window.scrollY > document.body.scrollHeight - 600) loadPage();
  }, { passive: true });
}

export function onHubShown() {
  setNav();
  if (hubReady() && !H.loaded && !H.loading) loadPage();
}
export function onHubHidden() { if (H.playing) { stopSample(); H.playing = null; } }

/** Aus Bibliothek / Cutter: neuen Post mit diesen Samples beginnen */
export function shareToHub(samples, from) {
  if (!hubReady()) { switchTab('hub'); return; }
  openCompose(samples, from);
}
export const _hub = H;
