// hub.js — Sample Hub: Posts mit Samples hochladen, durchstöbern, anhören und in die eigene .all übernehmen.
// Backend: Supabase (Tabelle "posts" + öffentlicher Bucket "kits"), Einrichtung siehe supabase/setup.sql.
// Ein Post = Metadaten (Name, Beschreibung, Sample-Liste) + pro Sample eine verlustfrei komprimierte Datei
// (kits/<post-id>/<n>.msz). Beim Reinhören wird nur das eine Sample geladen.
// Pattern-Posts: zusätzlich kits/<post-id>/pattern.e2spat + Spalte „pattern“ (Name, Tempo, Parts).
// Mitgelieferte Samples tragen ihren Original-Slot („o“). Beim Laden werden sie in die eigene .all
// eingefügt und das Pattern wird auf die neuen Slots umgeschrieben.
import * as E from './e2s.js';
import * as O from './ops.js';
import { HUB } from './hub-config.js';
import { lib, patternOut } from './state.js';
import { insertSamples, getSelected } from './library.js';
import * as PT from './pattern.js';
import * as P from './pitch.js';
import { saveFile } from './store.js';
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
  compose: null,        // { items: [{ s, from, o? }], pattern? } während ein Post erstellt wird
  noPat: false,         // alte Datenbank: keine Spalten „pattern“/„likes“ (setup.sql nicht erneut ausgeführt)
  liked: new Set(JSON.parse(localStorage.getItem('hubLikes') || '[]')), // Posts, die ich geliked habe
  view: null,          // Sortierung und Filter (siehe loadView)
};
const PAT_FILE = 'pattern.e2spat';
// Custom-Firmware bringt zusätzliche Oszillatoren / IFX mit – die fehlen auf Stock-Geräten
export const FIRMWARES = [
  { id: 'stock', name: 'Stock Firmware', short: 'Stock', sub: 'Original von Korg' },
  { id: 'hacktribe', name: 'Hacktribe', short: 'Hacktribe', sub: 'Custom-Firmware' },
  { id: 'blechtribe', name: 'Blechtribe', short: 'Blechtribe', sub: 'Custom-Firmware' },
  { id: 'hacktribe+blechtribe', name: 'Hacktribe + Blechtribe', short: 'Hack + Blech', sub: 'beide zusammen' },
];
const fwName = (id) => FIRMWARES.find((f) => f.id === id)?.name || '';
// Sortierung/Filter im Feed: sort = neu | alt · art = alle | samples | pattern · fw = alle | <firmware>
const VIEW_DEF = { sort: 'neu', art: 'alle', fw: 'alle' };
function loadView() { try { return { ...VIEW_DEF, ...JSON.parse(localStorage.getItem('hubView') || '{}') }; } catch (e) { return { ...VIEW_DEF }; } }
H.view = loadView();
const SQL_HINT = 'Der Sample Hub kann noch keine Patterns speichern. Einmalig <b>supabase/setup.sql</b> erneut im Supabase SQL Editor ausführen (Anleitung in der README).';
const isPatColError = (e) => /pattern|likes/.test(e?.message || '') && /42703|PGRST204|does not exist|schema cache/.test(e?.message || '');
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
export async function fetchPosts({ q = '', offset = 0, limit = PAGE, view = VIEW_DEF } = {}) {
  if (!H.noPat) {
    try { return await fetchPostsWith(`${COLS},pattern,likes`, q, offset, limit, view); } catch (e) {
      if (!isPatColError(e)) throw e;
      H.noPat = true; // alte Datenbank: ohne Patterns weiterlaufen
    }
  }
  if (view.art === 'pattern' || view.fw !== 'alle') return []; // ohne Spalte gibt es keine Patterns
  return fetchPostsWith(COLS, q, offset, limit, { ...view, art: 'alle', sort: view.sort === 'likes' ? 'neu' : view.sort });
}
async function fetchPostsWith(cols, q, offset, limit, view) {
  const order = view.sort === 'likes' ? 'likes.desc,created_at.desc' : `created_at.${view.sort === 'alt' ? 'asc' : 'desc'}`;
  let path = `/rest/v1/posts?select=${cols}&order=${order}&limit=${limit}&offset=${offset}`;
  if (view.art === 'samples') path += '&pattern=is.null';
  if (view.art === 'pattern' || view.fw !== 'alle') path += '&pattern=not.is.null';
  if (view.fw !== 'alle') path += `&pattern->>fw=eq.${encodeURIComponent(view.fw)}`;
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

// ---------------------------------------------------------------- Likes
// Wer liked, ist nur über eine anonyme Kennung bekannt: HMAC(Hub-Schlüssel, "like") – gleich auf allen
// Geräten mit demselben Schlüssel, aber nicht auf den Schlüssel zurückführbar. Pro Kennung 1 Like je Post.
const likerId = async () => (await hmacHex(myKey(), 'like:v1')).slice(0, 32);
const saveLiked = () => localStorage.setItem('hubLikes', JSON.stringify([...H.liked].slice(-2000)));
/** Eigene Likes der geladenen Posts vom Server holen (z. B. nach Schlüssel-Übernahme auf neuem Gerät) */
async function syncLikes(rows) {
  if (H.noPat || !rows.length) return;
  try {
    const r = await api('/rest/v1/rpc/my_likes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who: await likerId(), ids: rows.map((p) => p.id) }) });
    const mine = new Set((await r.json()).map((x) => (typeof x === 'string' ? x : x.my_likes || x.post_id)));
    for (const p of rows) { if (mine.has(p.id)) H.liked.add(p.id); else H.liked.delete(p.id); }
    saveLiked();
  } catch (e) { /* ohne Abgleich: lokaler Stand */ }
}
async function toggleLike(p) {
  if (H.noPat) return alertDialog('Hub-Update nötig', SQL_HINT.replace('Patterns speichern', 'Likes speichern'));
  const on = !H.liked.has(p.id);
  // sofort anzeigen, dann mit dem Server abgleichen
  if (on) H.liked.add(p.id); else H.liked.delete(p.id);
  p.likes = Math.max(0, (+p.likes || 0) + (on ? 1 : -1));
  saveLiked(); updateLike(p);
  try {
    const r = await api('/rest/v1/rpc/like_post', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: p.id, who: await likerId(), liked: on }) });
    const n = await r.json();
    if (Number.isFinite(+n)) { p.likes = +n; updateLike(p); }
  } catch (e) {
    if (on) H.liked.delete(p.id); else H.liked.add(p.id);
    p.likes = Math.max(0, (+p.likes || 0) + (on ? -1 : 1));
    saveLiked(); updateLike(p);
    toast(isPatColError(e) || /like_post|PGRST202/.test(e.message || '') ? 'Likes gehen erst nach dem Hub-Update' : 'Like nicht gespeichert – keine Verbindung?');
  }
}
const likeHtml = (p) => `<button class="like-btn${H.liked.has(p.id) ? ' on' : ''}" aria-pressed="${H.liked.has(p.id)}" aria-label="Gefällt mir">${ic('heart')}<span>${+p.likes || 0}</span></button>`;
function updateLike(p) {
  const el = $(`#hubFeed .post[data-id="${p.id}"] .like-btn`);
  if (el) { el.outerHTML = likeHtml(p); if (H.liked.has(p.id)) $(`#hubFeed .post[data-id="${p.id}"] .like-btn`)?.classList.add('pop'); }
}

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
  const pt = patOf(p);
  const partsOf = (i) => (pt ? (pt.parts || []).filter((x) => x.s === i).map((x) => x.p + 1) : []);
  const row = (x, i) => {
    const playing = H.playing && H.playing.id === p.id && H.playing.i === i;
    return `<li class="ps${sel.has(i) ? ' sel' : ''}" data-i="${i}">
      <button class="ps-play${playing ? ' playing' : ''}" aria-label="Anhören">${ic(playing ? 'stop' : 'play')}</button>
      <div class="ps-meta"><div class="ps-name">${esc(x.name || 'Sample')}</div><div class="ps-sub">${partsOf(i).length ? `Part ${partsOf(i).join(', ')} · ` : ''}${catName(x.cat)}${x.loop ? ' · Loop' : ''} · ${fmtSec(+x.dur || 0)}</div></div>
      <span class="ps-check">${ic('check')}</span></li>`;
  };
  return `<article class="post card" data-id="${p.id}">
    <header class="post-head">
      <span class="avatar" style="--h:${hueOf(p.author)}">${esc((p.author.trim()[0] || '?').toUpperCase())}</span>
      <div class="post-who"><div class="post-author">${esc(p.author)}${mine ? ' <span class="me-tag">Du</span>' : ''}</div>
        <div class="post-meta">${timeAgo(p.created_at)}${pt ? ' · Pattern' : ''} · ${list.length ? `${list.length} Sample${list.length === 1 ? '' : 's'} · ${fmtSec1(totalSec)}` : 'ohne Samples'}</div></div>
      ${mine ? `<button class="icon-btn sm post-del" aria-label="Post löschen" title="Post löschen">${ic('trash')}</button>` : ''}
    </header>
    ${p.description ? `<p class="post-desc">${esc(p.description).replace(/\n/g, '<br>')}</p>` : ''}
    ${pt ? patBlockHtml(p, pt) : ''}
    ${list.length ? `<ul class="post-samples">${shown.map(row).join('')}</ul>` : ''}
    ${!open ? `<button class="post-expand">Alle ${list.length} Samples anzeigen ${ic('down')}</button>` : ''}
    <footer class="post-actions">
      ${H.noPat ? '' : likeHtml(p)}
      ${list.length ? `<button class="btn small post-import-sel"${sel.size ? '' : ' disabled'}>${ic('check')}${sel.size ? `${sel.size} importieren` : 'Auswahl importieren'}</button>` : ''}
      ${pt ? `<button class="btn small primary post-pat-load">${ic('pattern')}Pattern laden</button>`
        : `<button class="btn small primary post-import-all">${ic('arrow-in')}Alle importieren</button>`}
    </footer>
  </article>`;
}

const patOf = (p) => (p.pattern && typeof p.pattern === 'object' && p.pattern.f ? p.pattern : null);
const fmtBpm = (b) => String(Math.round(b * 10) / 10).replace('.', ',');
/** Pattern-Kasten im Post: Name, Tempo, 16 Pads (leuchtend = Part hat Steps, Punkt = Sample mitgeliefert) */
function patBlockHtml(p, pt) {
  const parts = Array.isArray(pt.parts) ? pt.parts : [];
  const withS = p.samples.filter((m) => Number.isFinite(m.o)).length;
  const pads = Array.from({ length: 16 }, (_, i) => {
    const x = parts.find((q) => q.p === i) || {};
    const smp = x.s >= 0 ? p.samples[x.s] : null;
    return `<span class="${x.st ? 'on' : ''}${smp ? ' smp' : ''}" title="Part ${i + 1}${smp ? ' · ' + esc(smp.name) : ''}"><em>${i + 1}</em></span>`;
  }).join('');
  const meta = [pt.bpm ? `${fmtBpm(pt.bpm)} BPM` : '', `${pt.bars || 1} ${(pt.bars || 1) > 1 ? 'Takte' : 'Takt'}`, withS ? `${withS} Sample${withS > 1 ? 's' : ''} dabei` : 'ohne Samples'].filter(Boolean).join(' · ');
  return `<div class="post-pat">
    <div class="post-pat-head"><span class="post-pat-ic">${ic('pattern')}</span><div><b>${esc(pt.name || 'Pattern')}</b><small>${meta}</small></div>
      ${pt.fw ? `<span class="fw-tag${pt.fw === 'stock' ? '' : ' custom'}" title="Firmware">${esc(fwName(pt.fw) || pt.fw)}</span>` : ''}</div>
    <div class="post-pads">${pads}</div>
    <div class="post-pat-leg"><span><i class="on"></i>Part mit Steps</span>${withS ? '<span><i class="smp"></i>mitgeliefertes Sample</span>' : ''}</div>
  </div>`;
}

function renderFeed() {
  const root = $('#hubFeed');
  if (!root) return;
  if (H.error && !H.posts.length) {
    root.innerHTML = `<div class="card hub-msg">${ic('info')}<div><b>Sample Hub nicht erreichbar</b><p class="muted small">${esc(H.error)}</p>
      <button class="btn small" id="hubRetry">Erneut versuchen</button></div></div>`;
    $('#hubRetry').onclick = () => reload();
  } else if (!H.posts.length && H.loaded) {
    const filtered = Object.keys(VIEW_DEF).some((k) => k !== 'sort' && H.view[k] !== VIEW_DEF[k]);
    root.innerHTML = H.q || filtered
      ? `<div class="empty-state small">Keine Posts${H.q ? ` zu „${esc(H.q)}“` : ''}${filtered ? ' für diesen Filter' : ''} gefunden.${filtered ? '<p><button class="btn small" id="hubReset">Filter zurücksetzen</button></p>' : ''}</div>`
      : `<div class="empty-state hub-empty">
          <div class="hero-icon">${ic('hub')}</div>
          <h2>Noch ist es ruhig hier</h2>
          <p>Teile als Erste:r deine Samples – ein Drumkit, eine Melodie oder Loops aus dem Cutter.</p>
          <p><button class="btn primary large hub-first">${ic('plus')}Ersten Post erstellen</button></p>
        </div>`;
    const rs = $('#hubReset', root);
    if (rs) rs.onclick = () => { H.view = { ...VIEW_DEF, sort: H.view.sort }; applyView(); };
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
    const rows = await fetchPosts({ q: H.q, offset: H.offset, view: H.view });
    await Promise.all([markMine(rows), syncLikes(rows)]);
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
  stopSample(); H.playing = null; rerenderPost(p.id);
  const plan = await importDialog(list);
  stopSample();
  if (!plan) return;
  const halved = plan.rows.filter((r) => r.half).length;
  const ready = await busy(halved ? 'Pitche eine Oktave höher …' : 'Übernehme …', async () => {
    const res = [];
    for (const r of plan.rows) {
      const s = r.half ? P.pitchUpSample(r.s, P.OCTAVE, { suffix: false }) : r.s;
      res.push({ ...s, name: E.sanitizeName(r.name).trim() || r.s.name });
      await new Promise((ok) => setTimeout(ok, 0));
    }
    return res;
  });
  const out = await insertSamples(ready, { slots: plan.slots, label: `${list.length} aus dem Sample Hub (${p.author})` });
  if (!out) return;
  H.sel.delete(p.id); rerenderPost(p.id);
  const slots = out.map((s) => s.osc);
  toast(`${list.length} Sample${list.length > 1 ? 's' : ''} in deine .all übernommen · Slot ${slots[0]}${slots.length > 1 ? '–' + slots[slots.length - 1] : ''}${halved ? ` · ${halved}× am Electribe Pitch −48 einstellen` : ''}`, halved ? 4600 : 3200);
}

/** Vor dem Import: Ziel-Slot, Namen und „Speicher halbieren“ pro Sample → { rows: [{ s, name, half }], slots } oder null */
function importDialog(list) {
  const n = list.length;
  const rows = list.map((s) => ({ s, name: s.name, base: s.name, half: false, can: !P.pitchSemisOf(s) }));
  const free = P.freeBytes(lib.samples);
  // Vorschlag: am Stück ab 501, sonst der erste freie Slot
  const def = O.freeBlock(lib.samples, 501, n) ?? O.firstFreeSlot(lib.samples) ?? 501;
  const bytesOf = (r) => { const b = E.sampleBytes(r.s); return r.half ? P.pitchedBytes(b, P.OCTAVE, r.s.channels) : b; };
  const sec = (b) => P.fmtSec1(E.bytesToSec(b));
  const canHalf = rows.filter((r) => r.can).length;
  let slots = [], need = 0;
  return modal({
    title: n > 1 ? `${n} Samples importieren` : 'Sample importieren',
    html: `<div id="hiRoot">${lib.loaded ? '' : '<div class="warn">Es ist noch keine e2sSample.all geöffnet – es wird eine neue, leere angelegt. Besser vorher im Tab „Bibliothek“ deine Datei öffnen.</div>'}
      <div class="form-row"><label for="hiStart">${n > 1 ? 'Ab Slot' : 'Slot'} (belegte werden übersprungen)</label><input type="number" id="hiStart" inputmode="numeric" min="19" max="999" value="${def}"></div>
      <p class="small hi-hint" id="hiHint" hidden></p>
      ${canHalf ? `<div class="form-row">${switchRow('hiAll', n > 1 ? 'Alle halbieren (−48)' : 'Speicher halbieren (−48)')}</div>` : ''}
      <ul class="hi-list" id="hiList">${rows.map((r, i) => `<li data-i="${i}">
        <button class="mini dup-play" data-hi="play" aria-label="Anhören">${ic('play')}</button>
        <div class="hi-main"><input type="text" class="hi-name" maxlength="16" value="${esc(r.name)}" spellcheck="false" autocomplete="off" aria-label="Name"><small></small></div>
        ${n > 1 ? `<button class="hi-half" data-hi="half" aria-pressed="false"${r.can ? '' : ' disabled title="Ist schon eine Oktave höher gespeichert"'}>−48</button>` : ''}</li>`).join('')}</ul>
      <p class="small" id="hiInfo"></p>
      ${canHalf ? '<p class="muted small">−48 = eine Oktave höher gespeichert, halber Speicher. Am Electribe stellst du den Pitch des Parts auf −48, dann klingt es wieder normal.</p>' : ''}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Importieren', cls: 'primary',
      validate: () => slots.length === n && need <= free,
      value: () => ({ rows, slots }),
    }],
    onOpen(b) {
      const inp = $('#hiStart', b), all = $('#hiAll', b), items = $$('#hiList li', b);
      const upd = () => {
        const start = Math.max(19, Math.min(999, Math.round(+inp.value) || def));
        slots = O.freeSlots(lib.samples, start, n);
        need = rows.reduce((a, r) => a + bytesOf(r), 0);
        rows.forEach((r, i) => {
          const li = items[i], full = E.sampleBytes(r.s);
          $('small', li).innerHTML = `<b${slots[i] ? '' : ' class="bad"'}>${slots[i] ? `Slot ${slots[i]}` : 'kein Platz'}</b> · ${r.half ? `${sec(full)} → ${sec(bytesOf(r))}` : sec(full)}${r.can ? '' : ' · schon −48'}`;
          const h = $('.hi-half', li);
          if (h) { h.classList.toggle('on', r.half); h.setAttribute('aria-pressed', r.half); }
        });
        if (all) all.checked = rows.every((r) => r.half || !r.can);
        const gaps = slots.length === n && slots[n - 1] - slots[0] !== n - 1;
        const block = gaps || slots.length < n ? O.freeBlock(lib.samples, start, n) ?? O.freeBlock(lib.samples, 501, n) ?? O.freeBlock(lib.samples, 19, n) : null;
        const hint = $('#hiHint', b);
        hint.hidden = !gaps && slots.length === n;
        hint.innerHTML = `${slots.length < n ? `Ab hier ${slots.length === 1 ? 'ist nur 1 Slot' : `sind nur ${slots.length} Slots`} frei.` : 'Verteilt sich auf Lücken zwischen deinen Samples.'}${block ? ` <button class="btn small" data-hi="block" data-slot="${block}">Am Stück ab ${block}</button>` : ''}`;
        $('#hiInfo', b).innerHTML = need > free
          ? `<span style="color:var(--orange)">Zu wenig Speicher: ${sec(need)} nötig, ${sec(free)} frei.${rows.some((r) => r.can && !r.half) ? ' Halbiere Samples mit −48.' : ''}</span>`
          : `<span class="muted">Braucht ${sec(need)} · danach ${sec(free - need)} frei</span>`;
      };
      const setHalf = (i, on) => {
        const r = rows[i];
        if (!r.can || r.half === on) return;
        r.half = on;
        r.name = on ? P.suffixName(r.base, P.OCTAVE) : r.base; // Hinweis „-48“ im Namen, frei änderbar
        $('.hi-name', items[i]).value = r.name;
      };
      inp.oninput = upd;
      if (all) all.onchange = () => { const on = all.checked; rows.forEach((_, i) => setHalf(i, on)); upd(); };
      const root = $('#hiRoot', b); // nicht am Dialog selbst lauschen, der bleibt für andere Dialoge bestehen
      root.oninput = (e) => {
        if (!e.target.classList.contains('hi-name')) return;
        const r = rows[+e.target.closest('li').dataset.i];
        r.name = e.target.value;
        r.base = r.half ? r.name.replace(/\s*-48$/, '') : r.name;
      };
      // Enter im Namensfeld schließt nur die Tastatur statt gleich zu importieren
      $('#hiList', b).onkeydown = (e) => { if (e.key === 'Enter' && e.target.classList.contains('hi-name')) { e.preventDefault(); e.stopPropagation(); e.target.blur(); } };
      root.onclick = (e) => {
        const t = e.target.closest('[data-hi]');
        if (!t) return;
        if (t.dataset.hi === 'block') { inp.value = t.dataset.slot; return upd(); }
        const i = +t.closest('li').dataset.i;
        if (t.dataset.hi === 'half') { setHalf(i, !rows[i].half); return upd(); }
        const was = t.classList.contains('playing');
        stopSample();
        const mark = (el, on) => { el.classList.toggle('playing', on); el.innerHTML = ic(on ? 'stop' : 'play'); };
        $$('.dup-play', b).forEach((x) => mark(x, false));
        if (was) return;
        mark(t, true);
        playSample(rows[i].s, () => mark(t, false));
      };
      upd();
    },
  });
}

/** Gleiches Sample (gleiche Audiodaten) schon in der .all? Dann wird es wiederverwendet. */
function findSame(s) {
  return lib.samples.find((x) => x.pcm.length === s.pcm.length && x.channels === s.channels && x.rate === s.rate && x.pcm.every((v, i) => v === s.pcm[i])) || null;
}
const patFileName = (name) => `${(name || 'Pattern').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'Pattern'}.e2spat`;

/** Pattern aus dem Hub: Samples in die eigene .all einfügen, Pattern auf die neuen Slots umschreiben, herunterladen */
async function loadPatternPost(p) {
  const pt = patOf(p);
  if (!pt) return;
  if (pt.fw && pt.fw !== 'stock') {
    const ok = await confirmDialog(`Erstellt mit ${esc(fwName(pt.fw) || pt.fw)}`,
      `Dieses Pattern wurde mit der Custom-Firmware <b>${esc(fwName(pt.fw) || pt.fw)}</b> gebaut. Nutzt es deren zusätzliche Oszillatoren oder IFX-Effekte, fehlen diese mit der Stock-Firmware – dann klingen einzelne Parts anders oder bleiben stumm.`, 'Trotzdem laden');
    if (!ok) return;
  }
  let file;
  try {
    file = await busy('Lade Pattern …', async () => {
      const r = await fetch(fileUrl(p.file, pt.f));
      if (!r.ok) throw new Error(`Pattern nicht ladbar (${r.status})`);
      return new Uint8Array(await r.arrayBuffer());
    });
  } catch (e) { return alertDialog('Download fehlgeschlagen', esc(e.message || String(e))); }
  let raw, header;
  try { ({ raw, header } = PT.extractPattern(PT.parsePatternFile(file, pt.f), 0)); } catch (e) { return alertDialog('Pattern-Datei defekt', esc(e.message || String(e))); }
  const off = pt.off ?? 1;
  const name = patFileName(pt.name);
  const idx = p.samples.map((m, i) => (Number.isFinite(m.o) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) {
    await saveFile(PT.wrapPattern(raw, header), name);
    return alertDialog('Pattern ohne Samples', 'Zu diesem Pattern wurden keine Samples mitgeliefert. Es spielt die Slots, die beim Uploader belegt waren – auf deiner Electribe also deine eigenen Samples in diesen Slots oder Werks-Samples.');
  }
  if (!lib.loaded) {
    return alertDialog('Erst deine .all öffnen', `Zu diesem Pattern gehören <b>${idx.length} Sample${idx.length > 1 ? 's' : ''}</b>. Öffne im Tab „Bibliothek“ deine e2sSample.all – die App fügt die Samples dort ein und passt das Pattern an deine Slots an.`);
  }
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
  const plan = idx.map((i, k) => ({
    s: list[k], o: p.samples[i].o, same: findSame(list[k]),
    parts: (pt.parts || []).filter((x) => x.s === i).map((x) => x.p + 1),
  }));
  const start = await slotDialog(pt, plan);
  if (start == null) return;
  const add = plan.filter((x) => !x.same);
  const slots = O.freeSlots(lib.samples, start, add.length);
  if (slots.length < add.length) return alertDialog('Kein Platz', `Ab Slot ${start} gibt es nur ${slots.length} freie Slots – wähle einen früheren Start-Slot.`);
  if (add.length) {
    const out = await insertSamples(add.map((x) => x.s), { slots, label: `Pattern „${pt.name || 'Pattern'}“ aus dem Sample Hub` });
    if (!out) return;
  }
  const map = new Map();
  add.forEach((x, k) => map.set(x.o, slots[k]));
  plan.filter((x) => x.same).forEach((x) => map.set(x.o, x.same.osc));
  const { bytes, changed } = PT.remapRawPattern(raw, off, map);
  await saveFile(PT.wrapPattern(bytes, header), name);
  const go = await modal({
    title: 'Pattern ist bereit',
    html: `<p class="small">${add.length ? `${add.length} Sample${add.length > 1 ? 's' : ''} ${add.length > 1 ? 'sind' : 'ist'} jetzt in deiner .all` : 'Alle Samples waren schon in deiner .all'}${plan.length - add.length && add.length ? ` (${plan.length - add.length} schon vorhanden)` : ''}. Das Pattern zeigt auf genau diese Slots (${changed} Part${changed === 1 ? '' : 's'} angepasst).</p>
      <ol class="small steps">
        <li><b>.all speichern</b> und auf der Electribe importieren – sonst fehlen dort die Samples.</li>
        <li>Die Pattern-Datei <b>${esc(name)}</b> auf die SD-Karte kopieren und an der Electribe importieren.</li>
      </ol>`,
    buttons: [{ label: 'Später', value: false, cls: 'ghost' }, { label: '.all speichern', value: true, cls: 'primary' }],
  });
  if (go) (await import('./tools.js')).saveAll();
}

/** Fragt, ab welchem Slot die Samples des Patterns eingefügt werden → Start-Slot oder null */
function slotDialog(pt, plan) {
  const add = plan.filter((x) => !x.same);
  const need = add.reduce((a, x) => a + E.sampleBytes(x.s), 0);
  const free = P.freeBytes(lib.samples);
  const def = O.firstFreeSlot(lib.samples) ?? 501;
  return modal({
    title: 'Samples einfügen',
    html: `<p class="small">Zum Pattern <b>${esc(pt.name || 'Pattern')}</b> gehören ${plan.length} Sample${plan.length > 1 ? 's' : ''}. Sie kommen in deine .all, danach wird das Pattern auf genau diese Slots umgeschrieben – egal, wo sie beim Uploader lagen.</p>
      ${add.length ? `<div class="form-row"><label for="psStart">In freie Slots ab</label><input type="number" id="psStart" inputmode="numeric" min="19" max="999" value="${def}"></div>` : ''}
      <ul class="pat-plan" id="psList"></ul>
      <p class="small" id="psInfo"></p>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Einfügen & Pattern laden', cls: 'primary',
      validate: (b) => !b.querySelector('.pat-plan .bad') && need <= free,
      value: (b) => (b.querySelector('#psStart') ? +b.querySelector('#psStart').value : def),
    }],
    onOpen(b) {
      const inp = b.querySelector('#psStart');
      const upd = () => {
        const start = inp ? Math.max(19, Math.min(999, +inp.value || def)) : def;
        const slots = O.freeSlots(lib.samples, start, add.length);
        let k = 0;
        b.querySelector('#psList').innerHTML = plan.map((x) => {
          const to = x.same ? x.same.osc : slots[k++];
          return `<li><div><b>${esc(x.s.name)}</b><small>${x.parts.length ? `Part ${x.parts.join(', ')} · ` : ''}beim Uploader Slot ${x.o}</small></div>
            ${x.same ? `<span class="pp-slot same" title="Schon in deiner .all">${ic('check')}${x.same.osc}</span>` : to ? `<span class="pp-slot">${ic('chev-r')}${to}</span>` : '<span class="pp-slot bad">kein Platz</span>'}</li>`;
        }).join('');
        b.querySelector('#psInfo').innerHTML = need > free
          ? `<span style="color:var(--orange)">Zu wenig Speicher: ${fmtMB(need)} nötig, ${fmtMB(free)} frei.</span>`
          : `<span class="muted">${add.length ? `${fmtMB(need)} von ${fmtMB(free)} freiem Speicher` : 'Nichts einzufügen – alle Samples sind schon da.'}${plan.length - add.length && add.length ? ` · ${plan.length - add.length} schon vorhanden (${ic('check')})` : ''}</span>`;
      };
      if (inp) inp.oninput = upd;
      upd();
    },
  });
}

async function deletePost(p) {
  if (!(await confirmDialog('Post löschen?', `„${esc(p.description || p.author)}“${patOf(p) ? ' mit Pattern' : ''}${p.sample_count ? ` und alle ${p.sample_count} Samples` : ''} ${p.sample_count || patOf(p) ? 'werden' : 'wird'} aus dem Sample Hub entfernt.`, 'Löschen', true))) return;
  try {
    await busy('Lösche …', async () => {
      const r = await api('/rest/v1/rpc/delete_post', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: p.id, token: p._tok }) });
      const folder = await r.json();
      if (!folder) throw new Error('Löschen nicht erlaubt.');
      await removeFiles(folder, [...p.samples.map((m) => m.f), patOf(p)?.f].filter(Boolean));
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
      <button class="tile" data-src="pattern">${ic('pattern')}<span>Pattern</span></button>
    </div>
    <div id="hcPat"></div>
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
      <div class="meta"><input class="ci-name" value="${esc(it.s.name)}" maxlength="16" spellcheck="false" aria-label="Name"><div class="sub">${it.o ? `${ic('pattern')}` : ''}${esc(it.from)} · ${catName(it.s.category)} · ${fmtSec(E.sampleDuration(it.s))}</div></div>
      <button class="more ci-del" aria-label="Entfernen">${ic('x')}</button></li>`).join('')
    || '';
  const bytes = c.items.reduce((a, it) => a + E.sampleBytes(it.s), 0);
  const dur = c.items.reduce((a, it) => a + E.sampleDuration(it.s), 0);
  $('#hcSum').textContent = c.items.length ? `${c.items.length} · ${fmtSec1(dur)} · ${fmtMB(bytes)}` : '';
  renderPatCard();
  validate();
}
function validate() {
  const ok = H.compose && (H.compose.items.length || H.compose.pattern) && (!H.compose.pattern || H.compose.pattern.fw) && $('#hcName').value.trim();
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

// ---- Pattern im neuen Post
function renderPatCard() {
  const c = H.compose, box = $('#hcPat');
  if (!box) return;
  const pt = c.pattern;
  if (!pt) { box.innerHTML = ''; return; }
  const inPost = new Set(c.items.filter((it) => it.o).map((it) => it.o));
  const users = pt.used.filter((u) => u.user), factory = pt.used.filter((u) => !u.user);
  const facOut = factory.filter((u) => !inPost.has(u.osc));
  const meta = [pt.info.bpm ? `${fmtBpm(pt.info.bpm)} BPM` : '', `${pt.info.bars} ${pt.info.bars > 1 ? 'Takte' : 'Takt'}`, `${pt.used.length} Sample${pt.used.length === 1 ? '' : 's'} verwendet`].filter(Boolean).join(' · ');
  box.innerHTML = `<div class="card hc-pat">
    <div class="post-pat-head"><span class="post-pat-ic">${ic('pattern')}</span><div><b>${esc(pt.name)}</b><small>${meta}</small></div>
      <button class="icon-btn sm" id="hcPatDel" aria-label="Pattern entfernen">${ic('x')}</button></div>
    <div class="form-row"><label>Mit welcher Firmware ist das Pattern gebaut?</label>
      <div class="fw-pick" id="hcFw">${FIRMWARES.map((f) => `<button class="${pt.fw === f.id ? 'on' : ''}" data-fw="${f.id}"><b>${f.name}</b><small>${f.sub}</small></button>`).join('')}</div>
      ${pt.fw ? '' : '<p class="small fw-need">Bitte auswählen – Custom-Firmware wie Hacktribe oder Blechtribe bringt zusätzliche Oszillatoren und IFX-Effekte mit, die auf Stock-Geräten fehlen.</p>'}</div>
    ${pt.used.length ? `<div class="form-row">${switchRow('hcPatWith', `Verwendete Samples mitliefern (${users.length + factory.length - facOut.length})`, pt.with)}</div>` : ''}
    ${pt.with && facOut.length ? `<p class="small muted">${facOut.length} Sample${facOut.length > 1 ? 's liegen' : ' liegt'} auf Werks-Slots (19–421) und ${facOut.length > 1 ? 'sind' : 'ist'} meist auf jeder Electribe gleich. <button class="link-btn" id="hcPatFac">Trotzdem mitliefern</button></p>` : ''}
    ${pt.missing.length ? `<p class="small" style="color:var(--orange)">${pt.missing.length} Part${pt.missing.length > 1 ? 's zeigen' : ' zeigt'} auf leere Slots (${pt.missing.join(', ')}) – passt die Pattern-Datei zu deiner .all?</p>` : ''}
    ${!pt.libOk ? `<p class="small" style="color:var(--orange)">Ohne geöffnete .all kann die App die Samples nicht mitliefern – öffne sie im Tab „Bibliothek“, wenn sie dabei sein sollen.</p>` : ''}
    <p class="small muted">Wer das Pattern lädt, fügt die Samples in die eigene .all ein – das Pattern wird dann automatisch auf die neuen Slots umgeschrieben.</p>
  </div>`;
  $('#hcPatDel').onclick = () => { c.pattern = null; c.items = c.items.filter((it) => !it.o); renderCompose(); };
  $$('#hcFw [data-fw]').forEach((b) => { b.onclick = () => { pt.fw = b.dataset.fw; localStorage.setItem('hubFw', pt.fw); renderCompose(); }; });
  const sw = $('#hcPatWith');
  if (sw) sw.onchange = () => { pt.with = sw.checked; c.items = c.items.filter((it) => !it.o); if (pt.with) addPatItems(users); renderCompose(); };
  const fac = $('#hcPatFac');
  if (fac) fac.onclick = () => { addPatItems(facOut); renderCompose(); };
}
function addPatItems(used) {
  for (const u of used) H.compose.items.push({ s: { ...u.s, uid: E.newUid() }, from: `Pattern · Part ${u.parts.join(', ')}`, o: u.osc });
}

/** Einzelnes Pattern wählen: aus der geladenen Pattern-Sicherung oder als Datei (.e2spat / .e2sallpat) */
async function addPattern() {
  if (H.noPat) return alertDialog('Hub-Update nötig', SQL_HINT);
  const c = H.compose;
  if (c.pattern && !(await confirmDialog('Pattern ersetzen?', 'Pro Post geht ein Pattern. Das bisherige wird ersetzt.', 'Ersetzen'))) return;
  let pat = null, fromLib = false;
  if (lib.pat) {
    const v = await modal({
      title: 'Pattern teilen',
      html: `<div class="cellgroup">
        <button class="cell action" data-v="lib">${ic('library')}<span>Aus meiner Pattern-Sicherung</span><span class="count">${esc(lib.pat.count > 1 ? `${lib.pat.count}` : '1')}</span></button>
        <button class="cell action" data-v="file">${ic('folder')}<span>Pattern-Datei wählen</span></button></div>`,
      buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
      onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
    });
    if (!v) return;
    if (v === 'lib') {
      // Sicherung mit den aktuellen Slots und Pitch-Werten (Verweise folgen verschobenen Samples)
      pat = { ...lib.pat, bytes: patternOut().bytes };
      fromLib = true;
    }
  }
  if (!pat) {
    const f = await new Promise((resolve) => {
      const inp = $('#filePat');
      inp.onchange = (e) => { const x = e.target.files[0]; e.target.value = ''; resolve(x || null); };
      inp.click();
    });
    if (!f) return;
    try { pat = PT.parsePatternFile(await f.arrayBuffer(), f.name); } catch (e) { return alertDialog('Pattern-Datei nicht lesbar', esc(e.message || String(e))); }
  }
  let index = 0;
  if (pat.kind === 'bank') { index = await pickPatternIndex(pat); if (index == null) return; }
  const { raw, header } = PT.extractPattern(pat, index);
  const info = PT.rawPatternInfo(raw);
  let off = 1;
  if (fromLib) off = lib.pat.offset ?? 1;
  else if (lib.loaded) off = PT.detectOffset(PT.parsePatternFile(raw), lib.samples).offset;
  const byOsc = new Map(lib.loaded ? lib.samples.map((s) => [s.osc, s]) : []);
  const used = new Map(), missing = new Set();
  for (const x of info.parts) {
    const osc = x.val + off;
    if (!E.isUserSlot(osc)) continue; // Oszillatoren / Werks-Wellenformen: auf jeder Electribe gleich
    const s = byOsc.get(osc);
    if (!s) { if (osc >= 501 && lib.loaded) missing.add(osc); continue; }
    if (!used.has(osc)) used.set(osc, { osc, s, user: osc >= 501, parts: [] });
    used.get(osc).parts.push(x.part + 1);
  }
  c.items = c.items.filter((it) => !it.o);
  c.pattern = {
    raw, header, info, off, with: true, libOk: lib.loaded, fw: localStorage.getItem('hubFw') || null,
    name: info.name || (pat.names && pat.names[index]) || 'Pattern',
    used: [...used.values()].sort((a, b) => a.osc - b.osc), missing: [...missing].sort((a, b) => a - b),
  };
  addPatItems(c.pattern.used.filter((u) => u.user));
  renderCompose();
  toast(`Pattern „${c.pattern.name}“ hinzugefügt`);
}

/** Ein Pattern aus einer Sicherung (250 Stück) wählen → Index oder null */
function pickPatternIndex(pat) {
  return modal({
    title: 'Welches Pattern?',
    html: `<div class="searchbar"><svg class="i"><use href="#i-search"/></svg><input type="search" id="ppQ" placeholder="Name oder Nummer" autocomplete="off"></div>
      <div class="cellgroup pat-pick" id="ppList">${pat.names.map((n, i) => `<button class="cell action" data-i="${i}"><span class="slot-chip">${String(i + 1).padStart(3, '0')}</span><span>${esc(n || 'Init Pattern')}</span></button>`).join('')}</div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => {
      $$('[data-i]', b).forEach((x) => { x.onclick = () => close(+x.dataset.i); });
      $('#ppQ', b).oninput = (e) => {
        const q = e.target.value.trim().toLowerCase();
        $$('[data-i]', b).forEach((x) => { x.hidden = !!q && !x.textContent.toLowerCase().includes(q); });
      };
    },
  });
}

async function addFrom(src) {
  if (src === 'pattern') return addPattern();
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
  if (!c || !(c.items.length || c.pattern) || !author) return;
  if (c.pattern && H.noPat) return alertDialog('Hub-Update nötig', SQL_HINT);
  if (c.pattern && !c.pattern.fw) return alertDialog('Firmware fehlt', 'Gib an, mit welcher Firmware das Pattern gebaut ist.');
  localStorage.setItem('hubName', author);
  if (c.items.length > E.POINTER_COUNT) return alertDialog('Zu viele Samples', `Maximal ${E.POINTER_COUNT} Samples pro Post – teile sie auf mehrere Posts auf.`);
  stopSample();
  const samples = c.items.map((it) => it.s);
  const pat = c.pattern;
  const patBytes = pat ? PT.wrapPattern(pat.raw, pat.header) : null;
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
      const raw = samples.reduce((a, s) => a + E.sampleBytes(s), 0) + (patBytes ? patBytes.length : 0);
      const total = files.reduce((a, f) => a + f.length, 0) + (patBytes ? patBytes.length : 0);
      if (patBytes) { setBusyText('Lade Pattern hoch …'); await uploadFile(id, PAT_FILE, patBytes, () => {}); uploaded.push(PAT_FILE); }
      if (files.some((f) => f.length > MAX_FILE)) throw new Error('Ein Sample ist größer als 50 MB.');
      // 2. hochladen (je Sample eine Datei)
      const sent = new Array(files.length).fill(0);
      const pct = () => Math.round((100 * sent.reduce((a, b) => a + b, 0)) / Math.max(1, total));
      await pool(files, PARALLEL, async (f, i) => {
        await uploadFile(id, `${i}.msz`, f, (p) => { sent[i] = p * f.length; setBusyText(`Lade hoch … ${pct()} % · ${fmtMB(total)} statt ${fmtMB(raw)}`); });
        sent[i] = f.length; uploaded.push(`${i}.msz`);
      });
      // 3. Post anlegen
      setBusyText('Veröffentliche …');
      row = {
        id, author, description, file: id,
        samples: samples.map((s, i) => ({ name: s.name, dur: Math.round(E.sampleDuration(s) * 100) / 100, cat: s.category, loop: !s.oneShot, f: `${i}.msz`, b: files[i].length, ...(c.items[i].o ? { o: c.items[i].o } : {}) })),
        sample_count: samples.length, bytes: total, delete_hash: await sha256hex(token),
      };
      if (pat) {
        row.pattern = {
          name: pat.name, f: PAT_FILE, off: pat.off, bpm: pat.info.bpm, bars: pat.info.bars, fw: pat.fw,
          parts: pat.info.parts.map((x) => ({ p: x.part, st: x.steps, o: x.val + pat.off, s: c.items.findIndex((it) => it.o === x.val + pat.off) })),
        };
      }
      await api('/rest/v1/posts', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) });
      H.saved = { raw, total };
    });
  } catch (e) {
    if (uploaded.length) await removeFiles(id, uploaded);
    btn.disabled = false;
    if (isPatColError(e) || (pat && /policy|403|row-level/i.test(e.message || ''))) { H.noPat = true; return alertDialog('Hub-Update nötig', SQL_HINT); }
    return alertDialog('Veröffentlichen fehlgeschlagen', esc(e.message === 'Failed to fetch' ? 'Keine Verbindung zum Sample Hub.' : e.message || String(e)));
  }
  closeCompose();
  const saved = H.saved ? Math.round(100 * (1 - H.saved.total / H.saved.raw)) : 0;
  toast(`Veröffentlicht · ${pat ? 'Pattern' + (samples.length ? ' + ' : '') : ''}${samples.length ? `${samples.length} Sample${samples.length > 1 ? 's' : ''}` : ''}${saved > 0 ? ` · verlustfrei ${saved} % kleiner` : ''}`, 3200);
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
  await Promise.all([markMine(H.posts), syncLikes(H.posts)]);
  renderFeed();
  const n = H.posts.filter((p) => p._tok).length;
  toast(`Schlüssel übernommen${n ? ` · ${n} eigene${n > 1 ? '' : 'r'} Post${n > 1 ? 's' : ''} erkannt` : ''}`, 3000);
}

// ---------------------------------------------------------------- Sortieren & Filtern
const VIEW_LABEL = {
  sort: { neu: 'Neueste zuerst', alt: 'Älteste zuerst', likes: 'Meiste Likes' },
  art: { alle: 'Alle Posts', samples: 'Nur Samples', pattern: 'Nur Patterns' },
};
/** Aktive Filter als Chips unter der Suche (antippen = zurücksetzen) */
function renderChips() {
  const v = H.view, box = $('#hubChips');
  if (!box) return;
  const chips = [];
  if (v.sort !== VIEW_DEF.sort) chips.push(['sort', VIEW_LABEL.sort[v.sort]]);
  if (v.art !== VIEW_DEF.art) chips.push(['art', VIEW_LABEL.art[v.art]]);
  if (v.fw !== VIEW_DEF.fw) chips.push(['fw', `Firmware: ${fwName(v.fw)}`]);
  box.innerHTML = chips.map(([k, t]) => `<button class="hub-chip" data-reset="${k}">${esc(t)}${ic('x')}</button>`).join('');
  box.hidden = !chips.length;
  const dot = $('#hubSort .dot');
  if (dot) dot.hidden = !chips.length;
}
function applyView() {
  localStorage.setItem('hubView', JSON.stringify(H.view));
  renderChips();
  reload();
}
async function sortDialog() {
  const seg = (k, opts) => `<div class="seg seg-full${opts.length > 3 ? ' seg-wrap' : ''}" data-k="${k}">${opts.map(([v, t]) => `<button data-v="${v}" class="${H.view[k] === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const res = await modal({
    title: 'Sortieren & filtern',
    html: `<div class="form-row"><label>Reihenfolge</label>${seg('sort', [['neu', 'Neu → Alt'], ['alt', 'Alt → Neu'], ['likes', 'Meiste Likes']])}</div>
      <div class="form-row"><label>Art</label>${seg('art', [['alle', 'Alle'], ['samples', 'Samples'], ['pattern', 'Patterns']])}</div>
      <div class="form-row"><label>Firmware (Patterns)</label>${seg('fw', [['alle', 'Alle'], ...FIRMWARES.map((f) => [f.id, f.short])])}</div>
      ${H.noPat ? `<p class="small muted">${SQL_HINT}</p>` : '<p class="small muted">Ein Firmware-Filter zeigt nur Pattern-Posts.</p>'}`,
    buttons: [{ label: 'Zurücksetzen', value: 'reset', cls: 'ghost' }, { label: 'Anwenden', cls: 'primary', value: (b) => Object.fromEntries($$('[data-k]', b).map((g) => [g.dataset.k, $('.on', g)?.dataset.v])) }],
    onOpen: (b) => {
      $$('[data-k]', b).forEach((g) => g.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-v]');
        if (!btn) return;
        $$('button', g).forEach((x) => x.classList.toggle('on', x === btn));
      }));
    },
  });
  if (!res) return;
  H.view = res === 'reset' ? { ...VIEW_DEF } : { ...VIEW_DEF, ...res };
  applyView();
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
        <button class="icon-btn" id="hubSort" aria-label="Sortieren und filtern" title="Sortieren und filtern">${ic('sort')}<i class="dot" hidden></i></button>
        <button class="icon-btn" id="hubKey" aria-label="Mein Hub-Schlüssel" title="Mein Hub-Schlüssel">${ic('key')}</button>
        <button class="btn primary" id="hubNew">${ic('plus')}Posten</button>
      </div>
      <div class="hub-chips" id="hubChips"></div>
      <div class="hub-loading" id="hubLoading" hidden><div class="spinner"></div></div>
      <div id="hubFeed" class="hub-feed"></div>
      <div class="hub-more"><button class="btn" id="hubMore" hidden>Mehr laden</button></div>
    </div>
    <div id="hubCompose" hidden></div>`;
  $('#hubNew').onclick = () => openCompose();
  $('#hubKey').onclick = keyDialog;
  $('#hubSort').onclick = sortDialog;
  $('#hubChips').onclick = (e) => {
    const b = e.target.closest('[data-reset]');
    if (!b) return;
    H.view = { ...H.view, [b.dataset.reset]: VIEW_DEF[b.dataset.reset] };
    applyView();
  };
  renderChips();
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
    if (e.target.closest('.post-pat-load')) return loadPatternPost(p);
    if (e.target.closest('.like-btn')) return toggleLike(p);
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
