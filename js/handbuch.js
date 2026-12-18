// handbuch.js — Tab „Handbuch“: Anfänger-Handbuch für Hardtekk auf der Electribe 2 Sampler.
// Drei Ebenen: Übersicht (Lektionen) → Lektion (Artikel) → Artikel (Bausteine mit Visualisierungen).
// Der Inhalt steht in handbuch-inhalt.js, die Hörbeispiele erzeugt handbuch-synth.js.
import { HANDBUCH, LEKTIONEN, ARTEN } from './handbuch-inhalt.js';
import { renderPattern, renderSound, parseSteps, parseNotes, midiToName, play, stopAll, playingOwner } from './handbuch-synth.js';
import { computePeaks } from './dsp.js';
import { stopSample } from './audio.js';
import { $, $$, esc, ic } from './ui.js';

const G = { view: 'home', l: null, a: null, active: false, depth: 0 };
const SOUND_COLORS = { kick: '#ff5a52', snare: '#34d77b', clap: '#2fd6b4', hat: '#64d2ff', offenehat: '#4d8dff', bass: '#ffa53d', lead: '#b57cff', melo: '#b57cff' };
const colorOf = (sp, i) => sp.farbe || SOUND_COLORS[sp.sound] || ['#ff5a52', '#ffa53d', '#34d77b', '#64d2ff', '#b57cff'][i % 5];

// ---------------------------------------------------------------- Gelesen-Status
const READ_KEY = 'msm.handbuch.gelesen';
let read = new Set();
try { read = new Set(JSON.parse(localStorage.getItem(READ_KEY) || '[]')); } catch (e) { /* leer */ }
const rkey = (l, a) => `${l.id}/${a.id}`;
function markRead(l, a) {
  if (read.has(rkey(l, a))) return;
  read.add(rkey(l, a));
  try { localStorage.setItem(READ_KEY, JSON.stringify([...read])); } catch (e) { /* ignore */ }
  const f = $('#hbArticle .hb-done');
  if (f) f.classList.add('on');
}
const lessonRead = (l) => l.artikel.filter((a) => read.has(rkey(l, a))).length;
const totalArticles = () => LEKTIONEN.reduce((n, l) => n + l.artikel.length, 0);
const totalRead = () => LEKTIONEN.reduce((n, l) => n + lessonRead(l), 0);

// ---------------------------------------------------------------- Init & Navigation
export function initHandbuch() {
  const tab = $('#tab-guide');
  tab.addEventListener('click', onClick);
  window.addEventListener('popstate', (e) => {
    if (!G.active) return;
    const s = e.state && e.state.hb;
    G.depth = s ? s.depth : 0;
    show(s ? s.view : 'home', s?.l, s?.a, { push: false });
  });
  render();
}

export function onHandbuchShown() { G.active = true; updateSubtitle(); requestAnimationFrame(mountVisible); }
export function onHandbuchHidden() { G.active = false; G.depth = 0; stopAll(); }

const lessonById = (id) => LEKTIONEN.find((l) => l.id === id);

function show(view, lid = null, aid = null, { push = true } = {}) {
  stopAll();
  if (push) {
    G.depth++;
    try { history.pushState({ hb: { view, l: lid, a: aid, depth: G.depth } }, ''); } catch (e) { /* ignore */ }
  }
  G.view = view; G.l = lid; G.a = aid;
  render();
  window.scrollTo({ top: 0 });
}
function goBack() {
  if (G.depth > 0) { history.back(); return; }
  if (G.view === 'article') show('lesson', G.l, null, { push: false });
  else show('home', null, null, { push: false });
}

function updateSubtitle() {
  if (!G.active) return;
  const l = lessonById(G.l);
  const a = l?.artikel.find((x) => x.id === G.a);
  $('#fileLabel').textContent = G.view === 'article' && a
    ? `${l.titel} · ${ARTEN[a.art]?.label || ''}`
    : G.view === 'lesson' && l
      ? `Lektion ${LEKTIONEN.indexOf(l) + 1} von ${LEKTIONEN.length}${l.artikel.length ? ` · ${l.artikel.length} Artikel` : ''}`
      : HANDBUCH.untertitel;
}

// ---------------------------------------------------------------- Ansichten
function render() {
  const root = $('#hbRoot');
  const l = lessonById(G.l);
  const a = l?.artikel.find((x) => x.id === G.a);
  if (G.view === 'article' && a) root.innerHTML = articleHtml(l, a);
  else if (G.view === 'lesson' && l) root.innerHTML = lessonHtml(l);
  else { G.view = 'home'; root.innerHTML = homeHtml(); }
  mounts.length = 0;
  root.querySelectorAll('[data-mount]').forEach((el) => mounts.push(el));
  if (G.active) requestAnimationFrame(mountVisible);
  updateSubtitle();
  requestAnimationFrame(() => root.querySelector('.hb-chips .lchip.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
  if (G.view === 'article' && a) watchEnd(l, a);
}

function ring(done, total, color) {
  const r = 15, c = 2 * Math.PI * r, f = total ? done / total : 0;
  return `<svg class="hb-ring" viewBox="0 0 36 36" style="--c:${color}"><circle cx="18" cy="18" r="${r}"/><circle class="v" cx="18" cy="18" r="${r}" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}"/>${done === total && total ? `<path class="ok" d="M12.5 18.5l3.6 3.6 7.4-7.6"/>` : `<text x="18" y="22">${done}/${total}</text>`}</svg>`;
}

/** Mini-Pattern als Punkte (Lektionskarten) */
function dotsHtml(v) {
  if (!v) return '';
  return `<div class="hb-dots">${v.spuren.map((sp, i) => {
    const st = sp.noten != null ? parseNotes(sp.noten).map((n) => (n && n !== 'tie' ? 1 : n === 'tie' ? 0.5 : 0)) : parseSteps(sp.steps);
    return `<div style="--c:${colorOf(sp, i)}">${st.slice(0, 16).map((x) => `<i class="${x >= 1 ? 'on akz' : x > 0.6 ? 'on' : x > 0 ? 'tie' : ''}"></i>`).join('')}</div>`;
  }).join('')}</div>`;
}

function homeHtml() {
  const done = totalRead(), tot = totalArticles();
  // breite Karten: ausdrücklich „breit“ – und eine übrig bleibende halbe Karte am Ende
  const wide = new Set(LEKTIONEN.filter((l) => l.breit));
  const halves = LEKTIONEN.filter((l) => !l.breit);
  if (halves.length % 2) wide.add(halves[halves.length - 1]);
  return `
    <div class="card hb-hero">
      <div class="hb-hero-top">
        <div class="hero-icon sm"><svg class="i"><use href="#i-book"/></svg></div>
        <div><div class="hb-hero-title">${esc(HANDBUCH.titel)}</div><div class="muted small">${esc(HANDBUCH.untertitel)}</div></div>
      </div>
      ${HANDBUCH.intro ? `<p class="hb-hero-text">${esc(HANDBUCH.intro)}</p>` : ''}
      ${tot ? `<div class="hb-prog"><span style="width:${(done / tot) * 100}%"></span></div>
      <div class="muted small">${done ? `${done} von ${tot} Artikeln gelesen` : `${LEKTIONEN.length} Lektionen · ${tot} Artikel`}</div>` : `<div class="muted small hb-hero-count">${LEKTIONEN.length} Lektionen · Inhalte folgen</div>`}
    </div>
    <div class="group-title">Lektionen</div>
    <div class="hb-lessons">
      ${LEKTIONEN.map((l, i) => `
        <button class="hb-lesson${wide.has(l) ? ' wide' : ''}" data-act="lesson" data-l="${l.id}" style="--c:${l.farbe}">
          <span class="hb-lesson-glow"></span>
          <span class="hb-lesson-top"><span class="hb-licon">${ic(l.icon)}</span>${l.artikel.length ? ring(lessonRead(l), l.artikel.length, l.farbe) : ''}</span>
          <span class="hb-lnum">Lektion ${i + 1}</span>
          <span class="hb-ltitle">${esc(l.titel)}</span>
          <span class="hb-lsub">${l.untertitel ? esc(l.untertitel) : l.artikel.length ? `${l.artikel.length} Artikel` : 'Inhalte folgen'}</span>
          ${dotsHtml(l.vorschau)}
        </button>`).join('')}
    </div>`;
}

function lessonChips(cur) {
  return `<div class="ed-chips hb-chips">${LEKTIONEN.map((l) => `<button class="lchip${l.id === cur.id ? ' on' : ''}" data-act="lesson" data-replace="1" data-l="${l.id}" style="--lane:${l.farbe}">${ic(l.icon)}<span>${esc(l.titel)}</span></button>`).join('')}</div>`;
}

function lessonHtml(l) {
  return `
    <div class="ed-top"><button class="btn small plain ed-back" data-act="back">${ic('chev-l')}Handbuch</button></div>
    ${lessonChips(l)}
    <div class="card hb-lhero" style="--c:${l.farbe}">
      <div class="hb-lhero-top">
        <span class="hb-licon big">${ic(l.icon)}</span>
        <div><div class="hb-lnum">Lektion ${LEKTIONEN.indexOf(l) + 1}</div><h2>${esc(l.titel)}</h2>${l.untertitel ? `<div class="muted small">${esc(l.untertitel)}</div>` : ''}</div>
        ${l.artikel.length ? ring(lessonRead(l), l.artikel.length, l.farbe) : ''}
      </div>
      ${l.vorschau ? `<div class="hb-lhero-pat">${patternHtml({ ...l.vorschau, kompakt: true }, 'v')}</div>` : ''}
    </div>
    ${l.artikel.some((a) => a.gruppe) ? '' : '<div class="group-title">Artikel</div>'}
    ${l.artikel.length ? '' : `<div class="hb-empty" style="--c:${l.farbe}">${ic('book')}<b>Noch keine Artikel</b><span>Die Artikel zu dieser Lektion folgen bald.</span></div>`}
    <div class="hb-alist">
      ${l.artikel.map((a, i) => {
        const art = ARTEN[a.art] || { label: a.art, icon: 'info' };
        const isRead = read.has(rkey(l, a));
        const head = a.gruppe && a.gruppe !== l.artikel[i - 1]?.gruppe ? `<div class="group-title hb-agroup">${esc(a.gruppe)}</div>` : '';
        return `${head}<button class="hb-arow${isRead ? ' read' : ''}" data-act="article" data-l="${l.id}" data-a="${a.id}" style="--c:${l.farbe}">
          <span class="hb-anum">${isRead ? ic('check') : i + 1}</span>
          <span class="hb-amain"><span class="hb-akind">${ic(art.icon)}${esc(art.label)}${a.entwurf ? '<em>Entwurf</em>' : ''}</span><b>${esc(a.titel)}</b><small>${esc(a.kurz || '')}</small></span>
          ${ic('chev-r', 'hb-chev')}
        </button>`;
      }).join('')}
    </div>`;
}

function nextOf(l, a) {
  const i = l.artikel.indexOf(a);
  if (i < l.artikel.length - 1) return { l, a: l.artikel[i + 1] };
  const nl = LEKTIONEN[LEKTIONEN.indexOf(l) + 1];
  return nl ? { l: nl, a: nl.artikel[0], newLesson: true } : null;
}

function articleHtml(l, a) {
  const art = ARTEN[a.art] || { label: a.art, icon: 'info' };
  const i = l.artikel.indexOf(a);
  const nx = nextOf(l, a);
  return `
    <div class="ed-top">
      <button class="btn small plain ed-back" data-act="back">${ic('chev-l')}${esc(l.titel)}</button>
      <div class="ed-step"><button class="mini" data-act="art-prev" aria-label="Vorheriger Artikel"${i === 0 ? ' disabled' : ''}>${ic('chev-l')}</button><span>${i + 1}/${l.artikel.length}</span><button class="mini" data-act="art-next" aria-label="Nächster Artikel"${i === l.artikel.length - 1 ? ' disabled' : ''}>${ic('chev-r')}</button></div>
    </div>
    <article id="hbArticle" class="hb-article" style="--c:${l.farbe}">
      <header class="hb-ahead">
        <span class="hb-akind big">${ic(art.icon)}${esc(art.label)} · ${esc(l.titel)}</span>
        <h2>${esc(a.titel)}</h2>
        ${a.kurz ? `<p class="muted">${esc(a.kurz)}</p>` : ''}
      </header>
      ${a.entwurf ? `<div class="hb-draft">${ic('pencil')}<span><b>Entwurf</b> · Der Text folgt – die Bausteine unten sind Beispiele.</span></div>` : ''}
      ${a.bloecke.map((b, bi) => blockHtml(b, 'b' + bi)).join('')}
      <div class="hb-end">
        <div class="hb-done${read.has(rkey(l, a)) ? ' on' : ''}">${ic('check')}<span>Gelesen</span></div>
        ${nx && !nx.a ? `<button class="hb-next" data-act="lesson" data-l="${nx.l.id}" style="--c:${nx.l.farbe}">
          <span><small>Nächste Lektion</small><b>${esc(nx.l.titel)}</b></span>${ic('chev-r')}</button>`
          : nx ? `<button class="hb-next" data-act="article" data-l="${nx.l.id}" data-a="${nx.a.id}" data-replace="1" style="--c:${nx.l.farbe}">
          <span><small>${nx.newLesson ? `Nächste Lektion · ${esc(nx.l.titel)}` : 'Weiter'}</small><b>${esc(nx.a.titel)}</b></span>${ic('chev-r')}</button>`
          : `<button class="hb-next" data-act="back" style="--c:${l.farbe}"><span><small>Geschafft!</small><b>Zurück zur Übersicht</b></span>${ic('chev-r')}</button>`}
      </div>
    </article>`;
}

let endObs = null;
function watchEnd(l, a) {
  endObs?.disconnect();
  const el = $('#hbArticle .hb-end');
  if (!el || !('IntersectionObserver' in window)) return;
  let t = 0; // erst nach kurzem Verweilen am Ende als gelesen zählen
  endObs = new IntersectionObserver((es) => {
    clearTimeout(t);
    if (es.some((e) => e.isIntersecting) && G.active) t = setTimeout(() => { if (G.a === a.id) { markRead(l, a); endObs?.disconnect(); } }, 1500);
  }, { threshold: 0.6 });
  endObs.observe(el);
}

// ---------------------------------------------------------------- Bausteine
/** Mini-Markdown: Absätze, **fett**, *kursiv*, "- " Listen, "## " Zwischentitel */
function md(src) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\[\[(.+?)\]\]/g, (_, k) => keyHtml(k, false))
    .replace(/\{\{(.+?)\}\}/g, (_, k) => `<span class="hb-param">${ic('knob')}${k}</span>`);
  return String(src || '').trim().split(/\n\s*\n/).map((para) => {
    const lines = para.split('\n');
    if (lines.every((x) => /^\s*-\s+/.test(x))) return `<ul>${lines.map((x) => `<li>${inline(x.replace(/^\s*-\s+/, ''))}</li>`).join('')}</ul>`;
    if (/^##\s+/.test(lines[0])) return `<h3>${inline(lines[0].replace(/^##\s+/, ''))}</h3>${lines.length > 1 ? `<p>${lines.slice(1).map(inline).join('<br>')}</p>` : ''}`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}

const blockRegistry = new Map(); // id → Baustein-Daten

function blockHtml(b, id) {
  blockRegistry.set(id, b);
  switch (b.t) {
    case 'text': return `<div class="hb-text">${md(b.text)}</div>`;
    case 'pattern': return patternHtml(b, id);
    case 'rolle': return rollHtml(b, id);
    case 'regler': return knobsHtml(b);
    case 'huelle': return envHtml(b);
    case 'sound': return soundHtml(b, id);
    case 'schritte': return stepsHtml(b);
    case 'tasten': return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('grid')}${esc(b.titel)}</div>` : ''}<div class="hb-keys">${keysHtml(b.folge, true)}</div>${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
    case 'filter': return filterHtml(b);
    case 'loop': return loopHtml(b);
    case 'lektionen': return lessonLinksHtml(b);
    case 'touchpad': return touchHtml(b);
    case 'glide': return glideHtml(b);
    case 'anzeige': return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('window')}${esc(b.titel)}</div>` : ''}<div class="hb-lcdrow">${(b.items || []).map(lcdHtml).join('')}</div>${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
    case 'kette': return chainHtml(b);
    case 'ueberlappung': return overlapHtml(b);
    case 'zahlen': return `<div class="hb-stats">${(b.items || []).map((x) => `<div class="hb-stat"><b>${esc(x.wert)}</b><span>${esc(x.label)}</span></div>`).join('')}</div>`;
    case 'tipp': case 'warnung': case 'fakt': {
      const icn = { tipp: 'bulb', warnung: 'alert', fakt: 'info' }[b.t];
      return `<div class="hb-call ${b.t}">${ic(icn)}<div>${b.titel ? `<b>${esc(b.titel)}</b>` : ''}${md(b.text)}</div></div>`;
    }
    case 'bild': return b.src
      ? `<figure class="hb-fig"><img src="${esc(b.src)}" alt="${esc(b.text || '')}" loading="lazy">${b.text ? `<figcaption>${esc(b.text)}</figcaption>` : ''}</figure>`
      : `<figure class="hb-fig empty">${ic('image')}<figcaption>${esc(b.text || 'Bild folgt')}</figcaption></figure>`;
    default: return '';
  }
}

/** Tasten: "Pad 5" wird als Pad gezeichnet, Arrays = gleichzeitig drücken */
function keyHtml(k, escape = true) {
  const s = String(k), e = (x) => (escape ? esc(x) : x);
  return /^pad(\s*\d+)?$/i.test(s) ? `<kbd class="hb-key pad">${e(s.replace(/^pad\s*/i, ''))}</kbd>` : `<kbd class="hb-key">${e(s)}</kbd>`;
}
/** LCD-Anzeige der Electribe: ['Length', '4'] */
const lcdHtml = (d) => `<span class="hb-lcd"><span>${esc(d[0])}</span><b>${esc(d[1] ?? '')}</b></span>`;
function keysHtml(folge = [], arrows = false) {
  return folge.map((k) => (Array.isArray(k) ? `<span class="hb-combo">${k.map(keyHtml).join('<i>+</i>')}</span>` : keyHtml(k))).join(arrows ? `<span class="hb-arrow">${ic('chev-r')}</span>` : '');
}

function stepsHtml(b) {
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('target')}${esc(b.titel)}</div>` : ''}<ol class="hb-steps">${(b.items || []).map((it) => {
    const o = typeof it === 'string' ? { text: it } : it;
    return `<li><span class="hb-snum"></span><div>${md(o.text)}${o.tasten ? `<div class="hb-keys sm">${keysHtml(o.tasten)}</div>` : ''}${o.anzeige ? `<div class="hb-lcdrow">${lcdHtml(o.anzeige)}</div>` : ''}</div></li>`;
  }).join('')}</ol></div>`;
}

// ---- Pattern (16tel-Raster + Electribe-Pads)
function patternHtml(b, id) {
  blockRegistry.set(id, b);
  const sp = b.spuren || [];
  const rows = sp.map((s) => (s.noten != null ? parseNotes(s.noten).map((n) => (n && n !== 'tie' ? 0.7 : 0)) : parseSteps(s.steps)));
  const n = Math.max(16, ...rows.map((r) => r.length));
  const bars = Math.ceil(n / 16);
  const cell = (v, s) => `<i data-s="${s}" class="${v >= 1 ? 'on akz' : v > 0 ? 'on' : ''}${s % 4 === 0 ? ' beat' : ''}"></i>`;
  let grid = '';
  for (let bar = 0; bar < bars; bar++) {
    if (bars > 1) grid += `<div class="hb-bar">${esc(b.taktnamen?.[bar] || `Takt ${bar + 1}`)}</div>`;
    grid += `<div class="hb-row hb-nums"><span></span><div class="hb-cells">${Array.from({ length: 16 }, (_, k) => `<b data-s="${bar * 16 + k}" class="${k % 4 === 0 ? 'beat' : ''}">${k + 1}</b>`).join('')}</div></div>`;
    grid += sp.map((s, i) => `<div class="hb-row" style="--c:${colorOf(s, i)}"><span class="hb-rname">${esc(s.name || s.sound)}</span><div class="hb-cells">${Array.from({ length: 16 }, (_, k) => cell(rows[i][bar * 16 + k] || 0, bar * 16 + k)).join('')}</div></div>`).join('');
  }
  const padsFirst = b.ansicht === 'pads' && !b.kompakt;
  const pads = sp.length ? `<div class="hb-pads"${padsFirst ? '' : ' hidden'}>
      ${sp.length > 1 ? `<div class="hb-padsel">${sp.map((s, i) => `<button class="lchip${i === 0 ? ' on' : ''}" data-act="padrow" data-r="${i}" style="--lane:${colorOf(s, i)}"><i></i><span>${esc(s.name || s.sound)}</span></button>`).join('')}</div>` : ''}
      <div class="hb-padgrid" style="--c:${colorOf(sp[0], 0)}">${padCells(rows[0], 0)}</div>
      ${b.text ? '' : `<p class="hb-cap">So sieht ${bars > 1 ? 'Takt 1' : 'das Pattern'} auf den 16 Pads aus – leuchtende Pads sind gesetzte Steps.</p>`}
    </div>` : '';
  const playable = b.abspielen !== false;
  const meta = [b.bpm ? `${b.bpm} BPM` : '', bars > 1 ? `${bars} Takte` : '', sp.length > 1 ? `${sp.length} Spuren` : ''].filter(Boolean).join(' · ');
  return `<div class="card hb-block hb-pattern${b.kompakt ? ' kompakt' : ''}" data-id="${id}" data-mount="pattern">
    <div class="hb-phead">
      ${playable ? `<button class="hb-play" data-act="pplay" aria-label="Abspielen">${ic('play')}</button>` : `<span class="hb-play off">${ic('grid')}</span>`}
      <div class="hb-pinfo"><b>${esc(b.titel || (b.kompakt ? (playable ? 'Reinhören' : 'Pattern') : 'Pattern'))}</b><small>${meta}</small></div>
      ${b.kompakt ? '' : `<div class="seg sm hb-viewseg"><button class="${padsFirst ? '' : 'on'}" data-act="pview" data-v="grid">Raster</button><button class="${padsFirst ? 'on' : ''}" data-act="pview" data-v="pads">Pads</button></div>`}
    </div>
    <div class="hb-grid"${padsFirst ? ' hidden' : ''}>${grid}</div>
    ${b.kompakt ? '' : pads}
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}
  </div>`;
}
function padCells(row, bar = 0) {
  return Array.from({ length: 16 }, (_, k) => { const v = row[bar * 16 + k] || 0; return `<span data-s="${bar * 16 + k}" class="${v >= 1 ? 'on akz' : v > 0 ? 'on' : ''}"><em>${k + 1}</em></span>`; }).join('');
}

// ---- Pianorolle
function rollHtml(b, id) {
  const notes = parseNotes(b.noten);
  const n = Math.max(16, notes.length);
  const ms = notes.filter((x) => x && x !== 'tie').map((x) => x.midi);
  const hi = Math.max(...ms, 0) + 1, lo = Math.min(...ms, 127) - 1;
  const range = Math.max(5, hi - lo + 1);
  const keys = [];
  for (let m = lo + range - 1; m >= lo; m--) keys.push(m);
  const black = (m) => [1, 3, 6, 8, 10].includes(m % 12);
  const color = colorOf({ sound: b.sound }, 0);
  const blocks = [];
  notes.forEach((x, s) => { if (x && x !== 'tie') blocks.push(`<i style="left:${(s / n) * 100}%;width:${(x.len / n) * 100}%;top:${((lo + range - 1 - x.midi) / range) * 100}%;height:${100 / range}%"><span>${midiToName(x.midi)}</span></i>`); });
  return `<div class="card hb-block hb-roll" data-id="${id}" data-mount="roll" style="--c:${color};--rows:${range};--n:${n}">
    <div class="hb-phead">
      <button class="hb-play" data-act="rplay" aria-label="Abspielen">${ic('play')}</button>
      <div class="hb-pinfo"><b>${esc(b.titel || 'Pianorolle')}</b><small>${b.bpm ? `${b.bpm} BPM · ` : ''}${Math.ceil(n / 16)} ${n > 16 ? 'Takte' : 'Takt'}</small></div>
    </div>
    <div class="hb-rollbox">
      <div class="hb-keysv">${keys.map((m) => `<span class="${black(m) ? 'bk' : ''}">${m % 12 === 0 || keys.length <= 12 || ms.includes(m) ? midiToName(m) : ''}</span>`).join('')}</div>
      <div class="hb-rollgrid">
        ${keys.map((m) => `<div class="hb-lane${black(m) ? ' bk' : ''}"></div>`).join('')}
        <div class="hb-rollcols">${Array.from({ length: n }, (_, k) => `<span class="${k % 4 === 0 ? 'beat' : ''}"></span>`).join('')}</div>
        <div class="hb-notes">${blocks.join('')}</div>
        <div class="hb-head" hidden></div>
      </div>
    </div>
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}
  </div>`;
}

// ---- Regler
function knobSvg(k) {
  const min = k.min ?? 0, max = k.max ?? 127;
  const A0 = -135, A1 = 135;
  const angOf = (x) => A0 + ((Math.max(min, Math.min(max, x)) - min) / (max - min)) * (A1 - A0);
  const v = k.bereich ? (k.bereich[0] + k.bereich[1]) / 2 : k.wert ?? 0;
  const ang = angOf(v);
  const bip = min < 0;
  const p = (a, r) => { const rad = ((a - 90) * Math.PI) / 180; return [32 + r * Math.cos(rad), 32 + r * Math.sin(rad)]; };
  const arc = (a, b, r) => { const [x0, y0] = p(a, r), [x1, y1] = p(b, r); return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${x1.toFixed(2)} ${y1.toFixed(2)}`; };
  const from = bip ? 0 : A0;
  const [px, py] = p(ang, 17);
  const offen = k.wert == null && !k.bereich; // „nach Gehör“: kein fester Wert
  const valArc = k.bereich
    ? `<path class="val range" d="${arc(angOf(k.bereich[0]), Math.max(angOf(k.bereich[1]), angOf(k.bereich[0]) + 4), 26)}"/>`
    : !offen && Math.abs(ang - from) > 0.5 ? `<path class="val" d="${arc(Math.min(from, ang), Math.max(from, ang), 26)}"/>` : '';
  const dir = k.richtung === 'runter' ? '<path class="dir" d="M32 25v12M27 32l5 5 5-5"/>' : k.richtung === 'hoch' ? '<path class="dir" d="M32 39V27M27 32l5-5 5 5"/>' : '';
  return `<svg viewBox="0 0 64 64" class="hb-knob${offen ? ' offen' : ''}"><path class="trk" d="${arc(A0, A1, 26)}"/>${valArc}<circle class="cap" cx="32" cy="32" r="19"/>${dir || (offen ? '<path class="dir" d="M25 32c2.5-3.5 4.5-3.5 7 0s4.5 3.5 7 0"/>' : `<path class="ptr" d="M32 32L${px.toFixed(2)} ${py.toFixed(2)}"/>`)}</svg>`;
}
function knobsHtml(b) {
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('sliders')}${esc(b.titel)}</div>` : ''}
    <div class="hb-knobs">${(b.regler || []).map((k) => `<div class="hb-k${k.hl ? ' hl' : ''}">${knobSvg(k)}<b>${esc(k.anzeige ?? (k.bereich ? `${k.bereich[0]}–${k.bereich[1]}` : String(k.wert ?? '')))}</b><span>${esc(k.name)}</span>${k.info ? `<em>${esc(k.info)}</em>` : ''}</div>`).join('')}</div>
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Filterkurve (LPF/HPF): was durchgelassen wird
function filterHtml(b) {
  if (b.typen) {
    return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}
      <div class="hb-filters">${b.typen.map((t) => `<div>${filterSvg(String(t).toUpperCase(), b.cutoff ?? 64, true)}<span class="hb-lcd"><b>${esc(String(t).toUpperCase())}</b></span></div>`).join('')}</div>
      ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
  }
  const typ = (b.typ || 'LPF').toUpperCase();
  const W = 300, H = 110, top = 18, base = 88;
  const fc = 40 + ((b.cutoff ?? 45) / 127) * 220; // Position der Grenzfrequenz
  if (typ === 'BPF') return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}${filterSvg('BPF', b.cutoff ?? 64)}
    <div class="hb-filtertag"><span class="hb-lcd"><span>Filter</span><b>BPF</b></span>${b.text ? `<span class="hb-cap">${esc(b.text)}</span>` : ''}</div></div>`;
  const lp = typ !== 'HPF';
  const path = lp
    ? `M8 ${top}L${(fc - 14).toFixed(1)} ${top}C${(fc + 4).toFixed(1)} ${top} ${(fc + 10).toFixed(1)} ${top + 22} ${(fc + 46).toFixed(1)} ${base}L292 ${base}`
    : `M8 ${base}L${(fc - 46).toFixed(1)} ${base}C${(fc - 10).toFixed(1)} ${top + 22} ${(fc - 4).toFixed(1)} ${top} ${(fc + 14).toFixed(1)} ${top}L292 ${top}`;
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}
    <svg class="hb-filter" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <path class="fill" d="${path}L292 ${base}L8 ${base}Z"/><path class="line" d="${path}" pathLength="1"/>
      <line x1="${fc.toFixed(1)}" x2="${fc.toFixed(1)}" y1="6" y2="${base}"/>
      <text x="${(lp ? fc / 2 : (fc + 292) / 2).toFixed(1)}" y="${top + 26}" class="pass">${lp ? 'kommt durch' : 'kommt durch'}</text>
      <text x="${(lp ? (fc + 300) / 2 + 10 : fc / 2).toFixed(1)}" y="${top + 26}" class="cut">wird gefiltert</text>
      <text x="10" y="${H - 4}" class="ax" text-anchor="start">tief</text><text x="290" y="${H - 4}" class="ax" text-anchor="end">hoch</text>
      <text x="${fc.toFixed(1)}" y="${H - 4}" class="ax">Filter</text>
    </svg>
    <div class="hb-filtertag"><span class="hb-lcd"><span>Filter</span><b>${esc(typ)}</b></span>${b.text ? `<span class="hb-cap">${esc(b.text)}</span>` : ''}</div></div>`;
}

/** Kleine Filterkurve (LPF/HPF/BPF), ohne Beschriftung wenn mini */
function filterSvg(typ, cutoff, mini = false) {
  const W = 300, H = mini ? 92 : 110, top = 16, base = H - 22;
  const fc = 40 + (cutoff / 127) * 220;
  const path = typ === 'HPF'
    ? `M8 ${base}L${fc - 46} ${base}C${fc - 10} ${top + 22} ${fc - 4} ${top} ${fc + 14} ${top}L292 ${top}`
    : typ === 'BPF'
      ? `M8 ${base}L${fc - 80} ${base}C${fc - 40} ${base} ${fc - 30} ${top} ${fc} ${top}C${fc + 30} ${top} ${fc + 40} ${base} ${fc + 80} ${base}L292 ${base}`
      : `M8 ${top}L${fc - 14} ${top}C${fc + 4} ${top} ${fc + 10} ${top + 22} ${fc + 46} ${base}L292 ${base}`;
  return `<svg class="hb-filter${mini ? ' mini' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <path class="fill" d="${path}L292 ${base}L8 ${base}Z"/><path class="line" d="${path}" pathLength="1"/>
    ${mini ? '' : `<text x="10" y="${H - 6}" class="ax" text-anchor="start">tief</text><text x="290" y="${H - 6}" class="ax" text-anchor="end">hoch</text>`}</svg>`;
}

// ---- Touchpad (X/Y-Fläche der Electribe)
function touchHtml(b) {
  const [px, py] = b.punkt || [0.62, 0.38];
  const x = b.x || [], y = b.y || [];
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('tap')}${esc(b.titel)}</div>` : ''}
    <div class="hb-touchwrap">
      ${y.length ? `<div class="hb-ty"><span>${esc(y[1] || '')}</span><b>${esc(b.yname || 'Y')}</b><span>${esc(y[0] || '')}</span></div>` : ''}
      <div class="hb-touchcol">
        <div class="hb-touch${b.halten ? ' hold' : ''}${b.verlauf ? ' grad' : ''}">
          <i class="dot" style="left:${px * 100}%;top:${py * 100}%">${b.halten ? `<em>${ic('check')}gehalten</em>` : ''}</i>
        </div>
        ${x.length ? `<div class="hb-tx"><span>${esc(x[0] || '')}</span><b>${esc(b.xname || 'X')}</b><span>${esc(x[1] || '')}</span></div>` : ''}
      </div>
    </div>
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Glide: Ton springt oder gleitet zur nächsten Note
function glideHtml(b) {
  const pane = (name, glide) => {
    const d = glide ? 'M8 64H92C122 64 128 22 158 22H292' : 'M8 64H125V22H292';
    return `<div class="hb-glide"><svg viewBox="0 0 300 84" preserveAspectRatio="none"><path class="grid" d="M8 22H292M8 64H292"/><path class="line" d="${d}" pathLength="1"/><circle cx="50" cy="64" r="5"/><circle cx="220" cy="22" r="5"/></svg><span>${esc(name)}</span></div>`;
  };
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}
    <div class="hb-glides">${pane(b.ohne || 'Ohne Glide', false)}${pane(b.mit || 'Mit Glide', true)}</div>
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Überlappung: zweimal ausgelöst – Poly lässt ausklingen, Mono schneidet ab
function overlapHtml(b) {
  const lane = (it) => {
    const cut = !!it.mono;
    return `<div class="hb-ovl${cut ? ' mono' : ''}"><div class="hb-loophead"><b>${esc(it.name)}</b><span>${cut ? ic('scissors') : ic('layers')}${esc(it.text || '')}</span></div>
      <div class="hb-ovltrack"><i class="t1" style="width:${cut ? 36 : 72}%"><span>${esc(b.toene?.[0] ?? '1')}</span></i>${cut ? '<i class="cut" style="left:36%"></i>' : ''}<i class="t2" style="left:36%;width:54%"><span>${esc(b.toene?.[1] ?? '2')}</span></i></div></div>`;
  };
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('layers')}${esc(b.titel)}</div>` : ''}
    <div class="hb-loops">${(b.items || []).map(lane).join('')}</div>${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Kette: Abfolge von Stationen (z. B. Chain Mode, Resampling)
function chainHtml(b) {
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('link')}${esc(b.titel)}</div>` : ''}
    <div class="hb-chain">${(b.items || []).map((it, i) => `${i ? `<span class="hb-arrow">${ic('chev-r')}</span>` : ''}<span class="hb-cnode"><b>${esc(typeof it === 'string' ? it : it.name)}</b>${it.text ? `<small>${esc(it.text)}</small>` : ''}</span>`).join('')}${b.zurueck ? `<span class="hb-arrow back">${ic('loop')}</span>` : ''}</div>
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Loop über Takte: passt das Sample in die Pattern-Länge?
function loopHtml(b) {
  const takte = b.takte || 4;
  const row = (it) => {
    const len = it.laenge ?? takte, w = Math.min(len, takte) / takte * 100;
    const over = len > takte, short = len < takte;
    return `<div class="hb-loop ${over ? 'over' : short ? 'short' : 'ok'}">
      <div class="hb-loophead"><b>${esc(it.name)}</b><span>${over ? ic('scissors') : short ? ic('alert') : ic('check')}${esc(it.text || '')}</span></div>
      <div class="hb-looptrack">${Array.from({ length: takte }, (_, i) => `<span>${i + 1}</span>`).join('')}
        <i class="smp" style="width:${w}%"></i>${short ? `<i class="gap" style="left:${w}%;width:${100 - w}%"></i>` : ''}${over ? '<i class="cut"></i>' : ''}</div></div>`;
  };
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('loop')}${esc(b.titel)}</div>` : ''}
    <div class="hb-loops">${(b.items || []).map(row).join('')}</div>${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Verweise auf Lektionen (mit Mini-Pads)
function lessonLinksHtml(b) {
  const ls = (b.ids || LEKTIONEN.map((l) => l.id)).map(lessonById).filter(Boolean);
  return `<div class="hb-links">${ls.map((l) => `<button class="hb-link" data-act="lesson" data-l="${l.id}" style="--c:${l.farbe}">
      <span class="hb-licon">${ic(l.icon)}</span><span class="hb-linkt"><b>${esc(l.titel)}</b>${l.vorschau ? miniPads(l.vorschau) : ''}</span>${ic('chev-r', 'hb-chev')}</button>`).join('')}</div>`;
}
/** 2 × 8 Mini-Pads der ersten Spur */
function miniPads(v) {
  const sp = v.spuren[v.spuren.length - 1];
  const st = sp.noten != null ? parseNotes(sp.noten).map((n) => (n && n !== 'tie' ? 1 : 0)) : parseSteps(sp.steps);
  return `<span class="hb-minipads">${Array.from({ length: 16 }, (_, k) => `<i class="${st[k] ? 'on' : ''}"></i>`).join('')}</span>`;
}

// ---- Hüllkurve
let envId = 0;
function envHtml(b) {
  const W = 300, H = 110, top = 12, base = H - 16;
  if (b.ad) return adEnvHtml(b, W, H, top, base);
  const a = b.a ?? 0, d = b.d ?? 64, s = b.s ?? 0, r = b.r ?? 30;
  const seg = (v) => 10 + (v / 127) * 70;
  const xa = 6 + seg(a), xd = xa + seg(d), xs = xd + 46, xr = xs + seg(r);
  const sc = (W - 12) / (xr - 6);
  const X = (x) => (6 + (x - 6) * sc).toFixed(1);
  const ys = base - (s / 127) * (base - top);
  const path = `M6 ${base}L${X(xa)} ${top}L${X(xd)} ${ys.toFixed(1)}L${X(xs)} ${ys.toFixed(1)}L${X(xr)} ${base}`;
  const lab = (x0, x1, t, v) => `<text x="${((+X(x0) + +X(x1)) / 2).toFixed(1)}" y="${H - 2}">${t} ${v}</text>`;
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}
    <svg class="hb-env" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><linearGradient id="hbEnvG${++envId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--c);stop-opacity:.45"/><stop offset="1" style="stop-color:var(--c);stop-opacity:0"/></linearGradient></defs>
      <path class="fill" d="${path}Z" fill="url(#hbEnvG${envId})"/><path class="line" d="${path}" pathLength="1"/>
      ${[xa, xd, xs].map((x) => `<line x1="${X(x)}" x2="${X(x)}" y1="${top - 4}" y2="${base}"/>`).join('')}
      ${lab(6, xa, 'A', a)}${lab(xa, xd, 'D', d)}${lab(xd, xs, 'S', s)}${lab(xs, xr, 'R', r)}
    </svg>${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

/** Hüllkurve mit nur Attack und Decay (Amp EG der Electribe) */
function adEnvHtml(b, W, H, top, base) {
  const a = b.a ?? 20, d = b.d ?? 80;
  const xa = 6 + 10 + (a / 127) * 110, xd = xa + 20 + (d / 127) * 150;
  const id = 'hbEnvG' + ++envId;
  const path = `M6 ${base}L${xa.toFixed(1)} ${top}C${(xa + (xd - xa) * 0.3).toFixed(1)} ${base - 10} ${(xa + (xd - xa) * 0.6).toFixed(1)} ${base} ${xd.toFixed(1)} ${base}`;
  return `<div class="card hb-block">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}
    <svg class="hb-env" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--c);stop-opacity:.45"/><stop offset="1" style="stop-color:var(--c);stop-opacity:0"/></linearGradient></defs>
      <path class="fill" d="${path}Z" fill="url(#${id})"/><path class="line" d="${path}" pathLength="1"/>
      <line x1="${xa.toFixed(1)}" x2="${xa.toFixed(1)}" y1="${top - 4}" y2="${base}"/>
      <text x="${((6 + xa) / 2).toFixed(1)}" y="${H - 2}">Attack</text><text x="${((xa + xd) / 2).toFixed(1)}" y="${H - 2}">Decay</text>
      <text x="${(xd + 8).toFixed(1)}" y="${base - 4}" class="ax" text-anchor="start">Zeit →</text>
    </svg>${(b.legende || []).length ? `<div class="hb-legend">${b.legende.map(([k, t]) => `<div><b>${esc(k)}</b><span>${esc(t)}</span></div>`).join('')}</div>` : ''}${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---- Sound-Vergleich
function soundHtml(b, id) {
  const vs = b.varianten || [];
  return `<div class="card hb-block hb-sound" data-id="${id}">${b.titel ? `<div class="hb-btitle">${ic('wave')}${esc(b.titel)}</div>` : ''}
    <div class="hb-svars${vs.length === 2 ? ' two' : ''}">${vs.map((v, i) => `<button class="hb-svar" data-act="splay" data-v="${i}" data-mount="sound" style="--c:${colorOf(v, i)}">
      <span class="hb-svtop">${ic('play')}<b>${esc(v.name || v.sound)}</b></span>
      <span class="hb-swave"><canvas></canvas><span class="hb-shead"></span></span>
      ${v.text ? `<small>${esc(v.text)}</small>` : ''}</button>`).join('')}</div>
    ${b.text ? `<p class="hb-cap">${esc(b.text)}</p>` : ''}</div>`;
}

// ---------------------------------------------------------------- Zeichnen (erst wenn sichtbar)
const mounts = [];
const pcmCache = new Map();
function soundPcm(v) {
  const k = JSON.stringify([v.sound, v.params, v.spuren, v.bpm, v.start]);
  if (!pcmCache.has(k)) {
    const full = v.spuren ? renderPattern(v.spuren, v.bpm || 180).pcm : renderSound(v.sound, v.params || {});
    pcmCache.set(k, v.start ? full.slice(Math.round(full.length * v.start)) : full);
  }
  return pcmCache.get(k);
}
function mountVisible() {
  for (const el of mounts) if (el.dataset.mount === 'sound') drawSound(el);
}
function maxLen(box) {
  return Math.max(...blockRegistry.get(box.dataset.id).varianten.map((x) => soundPcm(x).length));
}
function drawSound(btn) {
  const cv = btn.querySelector('canvas');
  if (!cv.clientWidth) return;
  const box = btn.closest('.hb-sound');
  const v = blockRegistry.get(box.dataset.id).varianten[+btn.dataset.v];
  const pcm = soundPcm(v);
  const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  // gemeinsamer Zeitmaßstab im Block: ein kurzer Sound wird auch kürzer gezeichnet
  const ww = Math.max(2, Math.round(w * (pcm.length / maxLen(box))));
  const pk = computePeaks(pcm, ww);
  const col = getComputedStyle(btn).getPropertyValue('--c').trim() || '#4d8dff';
  const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, col); grd.addColorStop(0.5, col + 'cc'); grd.addColorStop(1, col);
  g.fillStyle = grd;
  for (let x = 0; x < ww; x++) { const y0 = h / 2 - pk.maxs[x] * h * 0.46, y1 = h / 2 - pk.mins[x] * h * 0.46; g.fillRect(x, y0, 1, Math.max(1, y1 - y0)); }
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, h / 2, w, 1);
}

// ---------------------------------------------------------------- Wiedergabe
function setPlayBtn(btn, on) { if (btn) { btn.classList.toggle('playing', on); btn.innerHTML = ic(on ? 'stop' : 'play'); } }

function playPatternBlock(box) {
  const b = blockRegistry.get(box.dataset.id);
  const btn = box.querySelector('[data-act=pplay]');
  if (playingOwner() === box) { stopAll(); return; }
  const { pcm, stepDur, steps } = renderPattern(b.spuren, b.bpm || 180);
  let last = -1;
  const cells = (s) => box.querySelectorAll(`[data-s="${s}"]`);
  setPlayBtn(btn, true);
  play(pcm, {
    owner: box, loop: true,
    onFrame: (el) => {
      const s = Math.floor(el / stepDur) % steps;
      if (s === last) return;
      if (last >= 0) cells(last).forEach((c) => c.classList.remove('now'));
      cells(s).forEach((c) => c.classList.add('now'));
      last = s;
    },
    onStop: () => { setPlayBtn(btn, false); box.querySelectorAll('.now').forEach((c) => c.classList.remove('now')); },
  });
}

function playRollBlock(box) {
  const b = blockRegistry.get(box.dataset.id);
  const btn = box.querySelector('[data-act=rplay]');
  if (playingOwner() === box) { stopAll(); return; }
  const { pcm, stepDur, steps } = renderPattern([{ sound: b.sound || 'bass', noten: b.noten, params: b.params }], b.bpm || 180);
  const head = box.querySelector('.hb-head');
  const total = stepDur * steps;
  head.hidden = false;
  setPlayBtn(btn, true);
  play(pcm, {
    owner: box, loop: true,
    onFrame: (el) => {
      const f = (el % total) / total;
      head.style.left = f * 100 + '%';
      const s = Math.floor(f * steps);
      box.querySelectorAll('.hb-notes i').forEach((n) => {
        const l = parseFloat(n.style.left) / 100 * steps, w = parseFloat(n.style.width) / 100 * steps;
        n.classList.toggle('now', s >= Math.round(l) && s < Math.round(l + w));
      });
    },
    onStop: () => { setPlayBtn(btn, false); head.hidden = true; box.querySelectorAll('.hb-notes i.now').forEach((n) => n.classList.remove('now')); },
  });
}

function playSoundVar(btn) {
  const box = btn.closest('.hb-sound');
  const v = blockRegistry.get(box.dataset.id).varianten[+btn.dataset.v];
  if (playingOwner() === btn) { stopAll(); return; }
  const pcm = soundPcm(v);
  const head = btn.querySelector('.hb-shead');
  const dur = maxLen(box) / 44100;
  btn.classList.add('playing');
  btn.querySelector('.hb-svtop .i').outerHTML = ic('stop');
  play(pcm, {
    owner: btn,
    onFrame: (el) => { head.style.left = Math.min(1, el / dur) * 100 + '%'; head.style.opacity = 1; },
    onStop: () => { btn.classList.remove('playing'); head.style.opacity = 0; const i = btn.querySelector('.hb-svtop .i'); if (i) i.outerHTML = ic('play'); },
  });
}

// ---------------------------------------------------------------- Klicks
function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  switch (act) {
    case 'lesson': {
      if (el.dataset.replace && G.view === 'lesson') { // Lektion wechseln ohne neuen Verlaufseintrag
        stopAll(); G.l = el.dataset.l; render();
        try { history.replaceState({ hb: { view: 'lesson', l: G.l, a: null, depth: G.depth } }, ''); } catch (er) { /* ignore */ }
        return;
      }
      return show('lesson', el.dataset.l);
    }
    case 'article':
      if (el.dataset.replace && G.view === 'article') return replaceArticle(el.dataset.l, el.dataset.a);
      return show('article', el.dataset.l, el.dataset.a);
    case 'art-prev': case 'art-next': {
      const l = lessonById(G.l); const i = l.artikel.findIndex((x) => x.id === G.a);
      const a = l.artikel[i + (act === 'art-next' ? 1 : -1)];
      if (a) replaceArticle(l.id, a.id);
      return;
    }
    case 'back': return goBack();
    case 'pplay': return playPatternBlock(el.closest('.hb-pattern'));
    case 'rplay': return playRollBlock(el.closest('.hb-roll'));
    case 'splay': return playSoundVar(el);
    case 'pview': {
      const box = el.closest('.hb-pattern');
      $$('[data-act=pview]', box).forEach((x) => x.classList.toggle('on', x === el));
      const pads = el.dataset.v === 'pads';
      box.querySelector('.hb-grid').hidden = pads;
      box.querySelector('.hb-pads').hidden = !pads;
      return;
    }
    case 'padrow': {
      const box = el.closest('.hb-pattern');
      const b = blockRegistry.get(box.dataset.id);
      const i = +el.dataset.r, sp = b.spuren[i];
      $$('[data-act=padrow]', box).forEach((x) => x.classList.toggle('on', x === el));
      const row = sp.noten != null ? parseNotes(sp.noten).map((n) => (n && n !== 'tie' ? 0.7 : 0)) : parseSteps(sp.steps);
      const pg = box.querySelector('.hb-padgrid');
      pg.style.setProperty('--c', colorOf(sp, i));
      pg.innerHTML = padCells(row, 0);
      return;
    }
  }
}

/** Artikel wechseln (Weiter / ‹ ›) – ersetzt den Verlaufseintrag statt ihn zu stapeln */
function replaceArticle(lid, aid) {
  stopAll();
  G.view = 'article'; G.l = lid; G.a = aid;
  try { history.replaceState({ hb: { view: 'article', l: lid, a: aid, depth: G.depth } }, ''); } catch (e) { /* ignore */ }
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  stopSample();
}
