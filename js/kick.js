// kick.js — Tab „Kick“: Kick-Builder. Top-Kick (Attack) und Kickbass Schritt für Schritt bauen, aufeinander abstimmen
// und einzeln exportieren. Klang-Engine: kicksynth.js (rendert im Worker).
//  1 Tempo & Ton → 2 Stil → 3 Vorstellung (Fragen) → 4 Top-Kick → 5 Kickbass → 6 Druck-Kette → 7 Abstimmen → 8 Export
import * as E from './e2s.js';
import * as K from './kicksynth.js';
import { play, stop, playingKey, progress, swap, drawWave, toAllDialog, saveWav, peaksOf } from './fxcore.js';
import { knob, initKnobs, addKnobFormat } from './knob.js';
import { $, $$, esc, toast, modal, ic } from './ui.js';

const KEY = 'msm.kick', KEEP = 'msm.kick.keep';
export const STEPS = [
  { id: 'tempo', label: 'Tempo & Ton', title: 'Tempo und Grundton', hint: 'Zuerst Tempo und Grundton – Längen, Muster und Stimmung richten sich danach.' },
  { id: 'stil', label: 'Stil', title: 'Welche Art Kick?', hint: 'Ein Stil ist nur der Startpunkt. Alles lässt sich in den nächsten Schritten ändern – Tempo und Grundton bleiben.' },
  { id: 'idee', label: 'Vorstellung', title: 'Was hast du im Kopf?', hint: 'Beantworte die Fragen so, wie die Kick am Ende klingen soll. Daraus baut der Builder einen Vorschlag auf Basis deines Stils.' },
  { id: 'top', label: 'Top-Kick', title: 'Top-Kick: der Anschlag', hint: 'Der Top ist das, was man vorne hört: Klick, Tok und Körper. Unterhalb der Übergabe bleibt er leer – da arbeitet der Kickbass.' },
  { id: 'bass', label: 'Kickbass', title: 'Kickbass: Körper, Sub und Schwanz', hint: 'Der Kickbass startet hoch und fällt auf den Grundton. Seine Länge rastet im 16tel-Raster ein – so endet er sauber vor der nächsten Kick.' },
  { id: 'kette', label: 'Druck-Kette', title: 'Druck-Kette', hint: 'Die Plugin-Kette in Studio-Reihenfolge. Jede Stufe zeigt, wie stark sie gerade eingreift.' },
  { id: 'mix', label: 'Abstimmen', title: 'Abstimmen', hint: 'Top und Kickbass zusammen prüfen: Ton, Platz im Spektrum, Phase und Pegel.' },
  { id: 'export', label: 'Export', title: 'Export', hint: 'Top-Kick und Kickbass einzeln in die .all oder als WAV – oder Top, Kickbass und Bass-Note auf einmal.' },
];
const PARTS = [['top', 'Top'], ['bass', 'Bass'], ['mix', 'Zusammen'], ['loop', 'Loop']];
const PART_COL = { top: '#ffb340', bass: '#ff375f', note: '#ff6b3d', mix: '#bf8cff', loop: '#64d2ff' };

const DEF = { v: 1, step: 0, part: 'mix', chain: 'bass', ans: K.defaultAnswers(), d: K.defaultDesign() };
let S = load(KEY, DEF);
S = { ...DEF, ...S, ans: { ...DEF.ans, ...(S.ans || {}) } };
S.d = K.sanitize(S.d);
S.step = Math.max(0, Math.min(STEPS.length - 1, S.step | 0));
let keep = load(KEEP, []).filter((k) => k && k.d);
let R = null, gen = 0, timer = 0, raf = 0, switchTab = () => {};
let undo = [], lastSnap = JSON.stringify(S.d);

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* voll */ } }
function saveKeep() { try { localStorage.setItem(KEEP, JSON.stringify(keep)); } catch (e) { /* voll */ } }
const de = (x, n = 1) => x.toFixed(n).replace('.', ',');
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- Rendern (Worker)
let worker = null, wid = 0;
const pend = new Map();
function renderKit(d) {
  if (worker === null) {
    try {
      worker = new Worker(new URL('./kick-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const p = pend.get(e.data.id); if (p) { pend.delete(e.data.id); p(e.data); } };
      worker.onerror = () => { worker = false; for (const [id, p] of pend) { pend.delete(id); p(K.renderKit(S.d)); } };
    } catch (e) { worker = false; }
  }
  if (!worker) return new Promise((res) => setTimeout(() => res(K.renderKit(d)), 0));
  return new Promise((res) => { const id = ++wid; pend.set(id, res); worker.postMessage({ id, d: JSON.parse(JSON.stringify(d)) }); });
}
function schedule(ms = 90) {
  clearTimeout(timer);
  const my = ++gen;
  timer = setTimeout(async () => {
    const r = await renderKit(S.d);
    if (my !== gen) return;
    R = r;
    R.peaks = Object.fromEntries(['top', 'bass', 'note', 'mix', 'loop'].map((k) => [k, peaksOf(r[k], 320)]));
    const pk = playingKey();
    if (pk?.startsWith('kb:')) swap(pk, R[pk.slice(3)], pk === 'kb:loop');
    afterRender();
  }, ms);
}

// ---------------------------------------------------------------- Zustand ändern
function commit(full = true) {
  const now = JSON.stringify(S.d);
  if (now !== lastSnap) { undo.push(lastSnap); if (undo.length > 40) undo.shift(); lastSnap = now; }
  save(); schedule();
  if (full) view(); else renderHead();
}
function doUndo() {
  if (!undo.length) return toast('Nichts zum Rückgängigmachen', 1200);
  S.d = K.sanitize(JSON.parse(undo.pop())); lastSnap = JSON.stringify(S.d);
  save(); schedule(); view(); toast('Rückgängig', 900);
}
const f0 = () => K.f0Of(S.d.note, S.d.fine);
const noteLabel = (n = S.d.note) => K.NOTE_NAMES[n];

// ---------------------------------------------------------------- Regler
const kn = (path, o = {}) => {
  const s = K.SPEC[path];
  return knob({ attr: `data-k="${path}"`, value: K.toNorm(s, K.getP(S.d, path)), def: K.toNorm(s, s.def), label: o.label || s.label, fmt: 'k:' + path, cls: o.cls || '', lo: '', hi: '' });
};
function rateText(n) {
  switch (K.CHARS[S.d.bass.char].id) {
    case 'brrr': return Math.round(lerp(14, 46, n)) + ' Hz';
    case 'wupper': return K.WUPPER_DIVS[Math.min(4, Math.floor(n * 5))][0];
    case 'schwebung': return Math.round(lerp(4, 40, n)) + ' ct';
    case 'hart': return '−' + de(n * 3) + ' HT';
    case 'fm': return String(K.FM_RATIOS[Math.min(3, Math.floor(n * 4))]).replace('.', ',') + ' : 1';
    case 'kreisch': case 'fiep': { const h = K.lageOf(S.d.bass.char, n); return `${h}× ${K.noteOf(f0() * h).name}`; }
    case 'hoelle': return '1 : ' + K.lageOf(S.d.bass.char, n);
    default: return String(Math.round(n * 100));
  }
}
function registerFormats() {
  for (const s of Object.values(K.SPEC)) addKnobFormat('k:' + s.path, (v) => K.fmtVal(s, K.fromNorm(s, v)));
  addKnobFormat('k:bass.rate', rateText);
}
const chips = (attr, list, cur, cls = '') => `<div class="fx-chips ${cls}">${list.map(([v, l]) => `<button class="fx-chip${v === cur ? ' on' : ''}" ${attr}="${v}">${l}</button>`).join('')}</div>`;
const mod = (n, title, desc, on, meter, inner) => `<div class="kb-mod${on ? ' on' : ''}"><div class="kb-mod-h"><span class="kb-n">${n}</span><i class="kb-led"></i><div><b>${esc(title)}</b><small>${esc(desc)}</small></div>${meter != null ? `<span class="kb-gr" data-meter="${meter}"></span>` : ''}</div>${inner ? `<div class="fx-knobs">${inner}</div>` : ''}</div>`;
/** Auswahl für einen Options-Parameter (Pfad) */
const opt = (path, labels, cls = '') => chips(`data-opt="${path}" data-ov`, labels.map((l, i) => [i, l]), K.getP(S.d, path), cls);
const hzNote = (hz) => `${de(hz, 0)} Hz · ${K.noteOf(hz).name}`;
const resoLabels = () => K.RESO_H.map((h) => (h ? `${h}×` : 'Aus'));
const card = (title, inner, cls = '') => `<div class="kb-card ${cls}">${title ? `<h3>${title}</h3>` : ''}${inner}</div>`;

// ---------------------------------------------------------------- Seiten
function pageTempo() {
  const st = K.stepLen(S.d.bpm) / K.RATE * 1000;
  return card('Tempo', `
    <div class="kb-big lcd"><small>BPM</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><input type="number" id="kbBpm" inputmode="numeric" min="120" max="220" value="${S.d.bpm}" aria-label="Tempo"><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    ${chips('data-bpm', [150, 160, 170, 180, 190, 200].map((b) => [b, b]), S.d.bpm, 'kb-center')}
    <p class="fx-hint">1/16 = ${de(st, 0)} ms · ein Viertel = ${de(st * 4, 0)} ms. Der Kickbass wird in 16teln lang gebaut und passt damit immer ins Raster.</p>`)
  + card('Grundton', `
    <div class="kb-notes">${K.NOTE_NAMES.map((n, i) => `<button class="kb-note${i === S.d.note ? ' on' : ''}" data-note="${i}"><b>${n}</b><small>${de(K.f0Of(i), 1)} Hz</small></button>`).join('')}</div>
    <div class="kb-row">${kn('fine')}<p class="fx-hint">Der Kickbass wird genau auf diesen Ton gestimmt, der Körper des Tops auf ein Vielfaches davon. Nimm die Tonart deines Tracks. Tiefer drückt mehr, braucht aber eine Anlage, die es kann – F bis A (44–55 Hz) ist ein guter Bereich.</p></div>`);
}
function pageStil() {
  const grp = (g, title, sub) => `<h3 class="kb-grp">${title}<small>${sub}</small></h3><div class="kb-styles">${K.STYLES.filter((s) => s.grp === g).map((s) => `<button class="kb-style${s.id === S.d.style ? ' on' : ''}${g === 'schrill' ? ' hot' : ''}" data-style="${s.id}"><b>${esc(s.label)}</b><small>${esc(s.desc)}</small></button>`).join('')}</div>`;
  return grp('druck', 'Druck & Bass', 'Bassig, verzerrt, viel Sub')
    + grp('schrill', 'Schrill & Höllisch', 'Kreischt hoch oben – auf Obertönen des Grundtons, mit sauberem Sub darunter')
    + `<p class="fx-hint">Die Stile sind Ausgangspunkte. Top-Kick und Kickbass lassen sich danach frei kombinieren – auch eine schrille Top-Kick auf einem runden Kickbass.</p>`;
}
function pageIdee() {
  const st = K.STYLES.find((s) => s.id === S.d.style) || K.STYLES[0];
  return card('', K.QUESTIONS.map((q) => `<div class="kb-q"><span>${esc(q.q)}</span><div class="seg seg-full seg-wrap">${q.a.map((a, i) => `<button class="${S.ans[q.id] === i ? 'on' : ''}" data-q="${q.id}" data-a="${i}">${esc(a)}</button>`).join('')}</div></div>`).join(''))
    + `<button class="btn primary large kb-wide" data-act="answers">${ic('sparkle')}<span>Vorschlag bauen</span></button>
    <p class="fx-hint kb-center">Basis: Stil „${esc(st.label)}“ + deine Antworten. Ersetzt die aktuellen Einstellungen (↶ macht es rückgängig).</p>`;
}
const TOP_LAYERS = [['klick', 'Klick', 'click'], ['tok', 'Tok', 'tok'], ['koerper', 'Körper', 'body'], ['rauschen', 'Rauschen', 'noise'], ['kreischer', 'Kreischer', 'scream'], ['form', 'Form', '']];
function topLayer(id) {
  const T = S.d.top;
  switch (id) {
    case 'klick': return mod('A', 'Klick', 'Der erste Millisekunden-Knack – Art, Ton und Länge', T.click > 0.02, null, kn('top.click') + kn('top.clickTone') + kn('top.clickLen'))
      + `<div class="kb-sub kb-in">Art ${opt('top.clickType', K.CLICK_TYPES)}</div>`;
    case 'tok': return mod('B', 'Tok', 'Springt von oben auf seine Tonhöhe – der „Tok“', T.tok > 0.02, null, kn('top.tok') + kn('top.tokHz') + kn('top.tokLen') + kn('top.tokSweep'))
      + `<div class="kb-sub kb-in">Wellenform ${opt('top.tokWave', K.WAVES)}<small>Tok-Ton ${hzNote(T.tokHz)}</small></div>`;
    case 'koerper': return mod('C', 'Körper', `Fällt auf ein Vielfaches des Grundtons – jetzt ${hzNote(f0() * K.HARMS[T.harm])}`, T.body > 0.02, null, kn('top.body') + kn('top.bodyLen') + kn('top.bodyFall'))
      + `<div class="kb-sub kb-in">Stimmung ${chips('data-harm', K.HARMS.map((h, i) => [i, `${h}×`]), T.harm)}Wellenform ${opt('top.bodyWave', K.WAVES)}</div>`;
    case 'rauschen': return mod('D', 'Rauschen', 'Luft, Snap und Zischen obenrum', T.noise > 0.02, null, kn('top.noise') + kn('top.noiseLen') + kn('top.noiseTone'));
    case 'kreischer': return mod('E', 'Kreischer', `Schriller Ton auf einem Oberton des Grundtons – jetzt ${hzNote(f0() * K.SCREAM_H[T.screamH])}`, T.scream > 0.02, null,
      kn('top.scream') + kn('top.screamLen') + kn('top.screamBend') + kn('top.screamTime') + kn('top.screamGrit') + kn('top.screamVib'))
      + `<div class="kb-sub kb-in">Oberton ${chips('data-opt="top.screamH" data-ov', K.SCREAM_H.map((h, i) => [i, `${h}×`]), T.screamH)}<small>Gleiten: + fällt von oben in den Ton („piuu“), − steigt hinein („fiep“). Er endet immer auf dem Oberton – deshalb harmoniert er mit dem Sub.</small></div>`;
    default: return mod('F', 'Form', 'Gesamtlänge, Hüllkurve, Anschlag und die Übergabe an den Kickbass', true, null, kn('top.len') + kn('top.shape') + kn('top.trans') + kn('top.xo'));
  }
}
function pageTop() {
  const T = S.d.top, L = S.topLayer || 'klick';
  return card('Vorlagen', `${chips('data-tops', K.TOPS.map((t) => [t.id, esc(t.label)]), '')}
      <button class="btn small kb-dice" data-act="topdice">${ic('sparkle')}Top würfeln</button>
      <p class="fx-hint">Vorlagen und Würfeln ändern nur den Top – der Kickbass und die Übergabe bleiben.</p>`)
  + card('Mixer', `<div class="fx-knobs kb-mixer">${TOP_LAYERS.filter((l) => l[2]).map(([, label, k]) => kn('top.' + k, { label })).join('')}</div>`)
  + `<div class="fx-chips kb-layers">${TOP_LAYERS.map(([id, label, k]) => `<button class="fx-chip${id === L ? ' on' : ''}" data-layer="${id}"><i class="kb-dot${k && T[k] > 0.02 ? ' lit' : ''}"></i>${label}</button>`).join('')}</div>
  <div class="kb-mods">${topLayer(L)}</div>
  <canvas class="kb-spec" id="kbSpecTop" aria-label="Spektrum Top-Kick"></canvas>
  <p class="fx-hint">Gelb = Top, rot = Kickbass. Die Linie zeigt die Übergabe (${de(T.xo, 0)} Hz): darunter gehört alles dem Bass. EQ, Reso und Verzerrer des Tops stellst du in der Druck-Kette ein.</p>`;
}
function pageBass() {
  const B = S.d.bass, ch = K.CHARS[B.char], step = K.stepLen(S.d.bpm) / K.RATE * 1000, pat = K.PATTERNS[S.d.pattern];
  return `${card('Charakter', `${chips('data-char', K.CHARS.map((c, i) => [i, esc(c.label)]), B.char)}<p class="fx-desc">${esc(ch.desc)}</p>
    <div class="fx-knobs">${kn('bass.pStart')}${kn('bass.pTime')}${kn('bass.shape')}${kn('bass.depth', { label: ch.k[0] })}${ch.k[1] ? kn('bass.rate', { label: ch.k[1] }) : ''}</div>`)}
  ${card('Länge', `${chips('data-len', [1, 2, 3, 4, 5, 6, 8].map((n) => [n, `${n}/16`]), B.len16)}
    <p class="fx-hint">= ${de(B.len16 * step, 0)} ms bei ${S.d.bpm} BPM.${B.len16 > 4 ? ' Länger als ein Viertel: die nächste Kick schneidet den Schwanz ab – gewollt für durchgehenden Druck.' : B.len16 === 4 ? ' Genau bis zur nächsten Kick.' : ` Endet ${de((4 - B.len16) * step, 0)} ms vor der nächsten Kick.`}</p>`)}
  ${card('Muster', `${chips('data-pat', K.PATTERNS.map((p, i) => [i, esc(p.label)]), S.d.pattern)}<p class="fx-desc">${esc(pat.desc)}</p>
    <div class="kb-row"><div class="kb-sub">Bass-Note ${chips('data-nlen', [[1, '1/16'], [2, '2/16']], B.noteLen)}</div>${kn('bass.noteDb')}</div>
    <p class="fx-hint">Die Bass-Note ist ein eigenes kurzes Sample ohne Kick-Anschlag – damit baust du das Muster auf der Electribe nach. Der Loop (oben „Loop“) spielt es zum Anhören.</p>`)}`;
}
function pageKette() {
  const B = S.d.bass, T = S.d.top, isB = S.chain === 'bass';
  const head = `<div class="seg seg-full kb-chainsw"><button class="${isB ? 'on' : ''}" data-chain="bass">Kickbass-Kette</button><button class="${isB ? '' : 'on'}" data-chain="top">Top-Kette</button></div>`;
  if (isB) return head + `<div class="kb-mods kb-chain">
    ${mod(1, 'Sättigung', 'Röhre, sanft – macht dick, bevor es hart wird', B.sat > 0.01, null, kn('bass.sat'))}
    ${mod(2, 'EQ', `Low Cut, Sub-Boost auf ${de(f0(), 0)} Hz, Matsch bei 300 Hz raus, Knurren bei 900 Hz`, true, null, kn('bass.low') + kn('bass.subDb') + kn('bass.mud') + kn('bass.knurr'))}
    ${mod(3, 'Kompressor', 'Holt den Schwanz hoch – mehr Körper', B.comp > 0.01, 'b.comp', kn('bass.comp'))}
    ${mod('3b', 'Reso (gestimmt)', `Hebt einen Oberton vor dem Verzerrer an – dort kreischt es dann${B.resoH ? ` · ${hzNote(f0() * K.RESO_H[B.resoH])}` : ''}`, B.resoH && B.resoDb > 0.05, null, B.resoH ? kn('bass.resoDb') + kn('bass.resoQ') : '')}
    <div class="kb-sub kb-in">${opt('bass.resoH', resoLabels())}</div>
    ${mod(4, 'Verzerrer', '4× überabgetastet – kein Aliasing', B.drive > 0.5 && B.mix > 0.01, null, '')}
    <div class="kb-sub kb-in">${chips('data-bdist', K.SHAPES.map((s, i) => [i, s]), B.dist)}<small>${esc(K.SHAPE_DESC[B.dist])}</small><div class="fx-knobs">${kn('bass.drive')}${kn('bass.tone')}${kn('bass.mix')}</div></div>
    ${mod(5, 'Sub-Verstärker', 'Unten ein sauberer Sinus, die Verzerrung nur obenrum – Druck ohne Matsch', B.subOn, null, B.subOn ? kn('bass.subLvl') + kn('bass.subX') : '')}
    <div class="kb-sub kb-in">${chips('data-subon', [[1, 'An'], [0, 'Aus']], B.subOn ? 1 : 0)}</div>
    ${mod(6, 'Transient-Platz', 'Duckt die Bass-Mitten im Anschlag – der Klick des Tops kommt durch', B.duck > 0.01, null, kn('bass.duck'))}
    ${mod(7, 'Parallel-Druck', 'Stark komprimierte Kopie drunter (New-York-Kompression)', B.par > 0.01, 'b.par', kn('bass.par'))}
    ${mod(8, 'Clipper', 'Schneidet Spitzen weich ab – lauter ohne Pumpen', B.clip > 0.05, 'b.clip', kn('bass.clip'))}
    ${mod(9, 'Limiter', 'Vorausschau 1,5 ms, Decke −0,3 dB', true, 'b.lim', kn('bass.lim'))}
  </div>`;
  return head + `<div class="kb-mods kb-chain">
    ${mod(1, 'Transient', 'Anschlag hervorheben', T.trans > 0.01, null, kn('top.trans'))}
    ${mod(2, 'EQ', `Hochpass 24 dB/Okt. bei ${de(T.xo, 0)} Hz, Pappe, Präsenz und Luft (10 kHz)`, true, null, kn('top.xo') + kn('top.mid') + kn('top.midHz') + kn('top.pres') + kn('top.presHz') + kn('top.air'))}
    ${mod(3, 'Reso (gestimmt)', `Spitze auf einem Oberton vor dem Verzerrer${T.resoH ? ` · ${hzNote(f0() * K.RESO_H[T.resoH])}` : ''}`, T.resoH && T.resoDb > 0.05, null, T.resoH ? kn('top.resoDb') + kn('top.resoQ') : '')}
    <div class="kb-sub kb-in">${opt('top.resoH', resoLabels())}</div>
    ${mod(4, 'Verzerrer', '4× überabgetastet, danach nochmal Hochpass', T.drive > 0.5, null, '')}
    <div class="kb-sub kb-in">${chips('data-tdist', K.SHAPES.map((s, i) => [i, s]), T.dist)}<small>${esc(K.SHAPE_DESC[T.dist])}</small><div class="fx-knobs">${kn('top.drive')}${kn('top.tone')}${kn('top.mix')}</div></div>
    ${mod(5, 'Zweiter Verzerrer', 'Noch eine Stufe obendrauf – für höllische Tops', T.drive2 > 0.05, null, '')}
    <div class="kb-sub kb-in">${opt('top.dist2', K.SHAPES)}<div class="fx-knobs">${kn('top.drive2')}</div></div>
    ${mod(6, 'Kompressor', 'Schnell – formt den Anschlag', T.comp > 0.01, 't.comp', kn('top.comp'))}
    ${mod(7, 'Clipper', 'Weiche Kante, 4× überabgetastet', T.clip > 0.05, 't.clip', kn('top.clip'))}
    ${mod(8, 'Limiter', 'Decke −0,3 dB', true, 't.lim', '')}
  </div>`;
}
function pageMix() {
  return `<canvas class="kb-over" id="kbOver" aria-label="Top und Kickbass übereinander"></canvas>
  <canvas class="kb-spec" id="kbSpecMix" aria-label="Spektrum"></canvas>
  <div class="kb-legend"><span style="--c:${PART_COL.top}">Top</span><span style="--c:${PART_COL.bass}">Kickbass</span><span style="--c:${PART_COL.mix}">Zusammen</span></div>
  ${card('Feinabstimmung', `<div class="fx-knobs">${kn('bal')}${kn('bass.offset')}${kn('top.xo')}${kn('bass.duck')}${kn('fine')}</div>
    <p class="fx-hint">Balance: + = mehr Top. Versatz: Bass startet ein paar ms später – gibt dem Klick Luft und hilft, wenn sich Top und Bass im Anschlag auslöschen.</p>`)}
  <div class="kb-checks" id="kbChecks"></div>
  <div class="kb-meters" id="kbMeters"></div>`;
}
const OUT = [
  ['top', 'Top-Kick', 'Nur der Anschlag – ohne Sub', ' TOP'],
  ['bass', 'Kickbass', 'Körper, Sub und Schwanz', ' BASS'],
  ['note', 'Bass-Note', 'Kurzes Sample für Rollbass & Co.', ' NOTE'],
  ['mix', 'Zusammen', 'Top + Kickbass als eine Kick', ' KICK'],
  ['loop', 'Loop 1 Takt', 'Mit Muster, zum Anhören oder als Loop', ' LOOP'],
];
const sName = (suf) => (S.d.name || 'Kick').replace(/\s+/g, ' ').trim().slice(0, 16 - suf.length) + suf;
function pageExport() {
  return card('Name', `<input type="text" class="kb-name" id="kbName" maxlength="12" value="${esc(S.d.name)}" autocomplete="off" aria-label="Name">
    <p class="fx-hint">Wird mit TOP, BASS, NOTE … zum Sample-Namen (max. 16 Zeichen).</p>`)
  + `<div class="kb-outs">${OUT.map(([k, label, desc, suf]) => `<div class="kb-out" style="--c:${PART_COL[k]}">
      <button class="round-btn kb-oplay" data-play="${k}" aria-label="${label} anhören">${ic('play')}</button>
      <div><b>${label}</b><small>${desc} · <span data-olen="${k}"></span></small><small class="kb-oname">${esc(sName(suf))}</small></div>
      <button class="btn small" data-all="${k}">.all</button><button class="btn small plain" data-wav="${k}">WAV</button></div>`).join('')}</div>
  <button class="btn primary large kb-wide" data-act="kit">${ic('layers')}<span>Alle drei in die .all</span></button>
  <p class="fx-hint">Auf der Electribe: Top-Kick und Kickbass auf zwei Parts legen und auf dieselben Steps setzen – so kannst du beide getrennt regeln. Die Bass-Note auf einen dritten Part für das Muster.</p>
  ${card('Meine Kicks', `<button class="btn small" data-act="keep">${ic('heart')}Aktuelle Kick merken</button>
    <div class="kb-keep">${keep.length ? keep.map((k) => `<div class="kb-keep-row"><button class="kb-keep-load" data-load="${k.id}"><b>${esc(k.name)}</b><small>${esc((K.STYLES.find((s) => s.id === k.d.style) || {}).label || '')} · ${k.d.bpm} BPM · ${K.NOTE_NAMES[k.d.note] || ''}</small></button><button class="icon-btn" data-del="${k.id}" aria-label="Löschen">${ic('trash')}</button></div>`).join('') : '<p class="fx-hint">Noch nichts gemerkt.</p>'}</div>`)}`;
}
const PAGES = { tempo: pageTempo, stil: pageStil, idee: pageIdee, top: pageTop, bass: pageBass, kette: pageKette, mix: pageMix, export: pageExport };

// ---------------------------------------------------------------- Aufbau
function renderHead() {
  const st = K.STYLES.find((s) => s.id === S.d.style) || K.STYLES[0];
  $('#kbHead').innerHTML = `
    <div class="lcd"><small>Tempo</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><b>${S.d.bpm}</b><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    <div class="lcd"><small>Grundton</small><div><button data-notestep="-1" aria-label="Tiefer">−</button><b>${noteLabel()}<em>${de(f0(), 1)}</em></b><button data-notestep="1" aria-label="Höher">+</button></div></div>
    <button class="lcd lcd-btn" data-go="1"><small>Stil</small><b>${esc(st.label)}</b></button>
    <button class="lcd lcd-btn kb-undo" data-act="undo" aria-label="Rückgängig"${undo.length ? '' : ' disabled'}><small>Zurück</small><b>↶</b></button>`;
}
function renderSteps() {
  $('#kbSteps').innerHTML = STEPS.map((s, i) => `<button class="kb-pill${i === S.step ? ' on' : i < S.step ? ' done' : ''}" data-go="${i}"><span>${i + 1}</span>${esc(s.label)}</button>`).join('');
  const on = $('#kbSteps .on');
  if (on) on.scrollIntoView?.({ block: 'nearest', inline: 'center' });
}
function view() {
  renderHead(); renderSteps();
  const s = STEPS[S.step];
  $('#kbPage').innerHTML = `<h2 class="kb-title"><span>${S.step + 1}</span>${esc(s.title)}</h2><p class="kb-lead">${esc(s.hint)}</p>${PAGES[s.id]()}`;
  $('#kbNav').innerHTML = `<button class="btn" data-go="${S.step - 1}"${S.step ? '' : ' disabled'}>${ic('chev-l')}Zurück</button>
    <button class="btn primary" data-go="${S.step + 1}"${S.step < STEPS.length - 1 ? '' : ' disabled'}>${S.step < STEPS.length - 1 ? esc(STEPS[S.step + 1].label) : 'Fertig'}${ic('chev-r')}</button>`;
  renderPlayer();
  afterRender();
}
function renderPlayer() {
  $('#kbParts').innerHTML = PARTS.map(([k, l]) => `<button class="${S.part === k ? 'on' : ''}" data-part="${k}">${l}</button>`).join('');
  const on = playingKey() === 'kb:' + S.part;
  $('#kbPlay').classList.toggle('on', on);
  $('#kbPlay').innerHTML = ic(on ? 'stop' : 'play');
}

// ---------------------------------------------------------------- Anzeigen nach dem Rendern
const dB = (x) => (x > -0.05 ? '' : '−') + de(Math.abs(x), 1) + ' dB';
function noteTxt(hz) { if (!hz) return '–'; const n = K.noteOf(hz); return `${n.name} ${de(hz, 1)} Hz`; }
function afterRender() {
  drawPlayer();
  if (!R) return;
  const a = R.an[S.part === 'loop' ? 'mix' : S.part];
  $('#kbInfo').textContent = S.part === 'loop'
    ? `Loop · 1 Takt · ${K.PATTERNS[S.d.pattern].label} · ${S.d.bpm} BPM`
    : `${PARTS.find((p) => p[0] === S.part)[1]} · ${de(a.ms, 0)} ms · Spitze ${dB(a.peak)} · RMS ${dB(a.rms)} · Sub ${Math.round(a.sub * 100)} %`;
  for (const el of $$('#kbPage [data-meter]')) {
    const [w, k] = el.dataset.meter.split('.'), st = R.st[w === 'b' ? 'bass' : 'top'];
    const v = st?.[k] ?? 0;
    if (k === 'clip') { el.textContent = v > 0.001 ? `${de(v * 100, 1)} % geclippt` : '–'; el.style.setProperty('--gr', Math.min(1, v * 3)); }
    else { el.textContent = v > 0.05 ? `−${de(v, 1)} dB` : '–'; el.style.setProperty('--gr', Math.min(1, v / 24)); }
  }
  for (const el of $$("#kbPage [data-olen]")) el.textContent = `${de((R[el.dataset.olen].length / K.RATE) * 1000, 0)} ms`;
  const cvT = $('#kbSpecTop');
  if (cvT) drawSpec(cvT, [['top', PART_COL.top], ['bass', PART_COL.bass]]);
  const cvM = $('#kbSpecMix');
  if (cvM) { drawSpec(cvM, [['top', PART_COL.top], ['bass', PART_COL.bass], ['mix', PART_COL.mix]]); drawOver($('#kbOver')); renderChecks(); }
}
function drawPlayer() {
  const cv = $('#kbWave');
  if (!cv) return;
  const k = 'kb:' + S.part, pr = progress(k);
  drawWave(cv, R?.peaks[S.part], { grid: S.part === 'loop' ? 16 : 0, prog: pr, color: PART_COL[S.part], played: '#fff' });
}
function tick() {
  cancelAnimationFrame(raf);
  const loop = () => { drawPlayer(); if (playingKey()?.startsWith('kb:')) raf = requestAnimationFrame(loop); else { renderPlayer(); drawPlayer(); } };
  raf = requestAnimationFrame(loop);
}
function prep(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (!w) return null;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d'); g.clearRect(0, 0, w, h);
  return { g, w, h, dpr };
}
function drawSpec(cv, list) {
  const c = prep(cv); if (!c) return;
  const { g, w, h, dpr } = c, fx = (f) => (Math.log(f / K.F_LO) / Math.log(K.F_HI / K.F_LO)) * w, top = 6 * dpr, bot = h - 14 * dpr;
  const fy = (v) => top + (-v / 60) * (bot - top);
  g.font = `${10 * dpr}px -apple-system, system-ui, sans-serif`; g.textAlign = 'center';
  for (const [f, l] of [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k']]) {
    g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(Math.round(fx(f)), top, 1, bot - top);
    g.fillStyle = 'rgba(235,235,245,0.4)'; g.fillText(l, fx(f), h - 3 * dpr);
  }
  const mark = (f, col, txt) => { const x = Math.round(fx(f)); g.fillStyle = col; g.fillRect(x, top, Math.max(1, dpr), bot - top); g.textAlign = 'left'; g.fillText(txt, x + 3 * dpr, top + 10 * dpr); g.textAlign = 'center'; };
  mark(f0(), 'rgba(255,55,95,0.8)', `${noteLabel()} ${de(f0(), 0)}`);
  mark(S.d.top.xo, 'rgba(255,179,64,0.8)', 'Übergabe');
  if (!R) return;
  for (const [k, col] of list) {
    const sp = R.spec[k];
    g.beginPath();
    for (let b = 0; b < sp.length; b++) { const x = ((b + 0.5) / sp.length) * w, y = fy(sp[b]); if (b) g.lineTo(x, y); else g.moveTo(x, y); }
    g.strokeStyle = col; g.lineWidth = 2 * dpr; g.lineJoin = 'round'; g.stroke();
  }
}
function drawOver(cv) {
  const c = cv && prep(cv); if (!c || !R) return;
  const { g, w, h, dpr } = c, ms = Math.min(260, Math.max(R.top.length, 1) / K.RATE * 1000 * 1.5), n = Math.round((ms / 1000) * K.RATE), mid = h / 2;
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, mid, w, 1);
  const line = (x, col, k) => {
    g.fillStyle = col;
    for (let px = 0; px < w; px++) {
      let mn = 0, mx = 0;
      for (let i = Math.floor((px / w) * n), e = Math.min(x.length, Math.floor(((px + 1) / w) * n)); i < e; i++) { const v = x[i] * k; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn > 0) g.fillRect(px, mid - mx * mid * 0.92, 1, Math.max(1, (mx - mn) * mid * 0.92));
    }
  };
  g.globalAlpha = 0.85; line(R.bass, PART_COL.bass, 1); g.globalAlpha = 0.9; line(R.top, PART_COL.top, 0.8); g.globalAlpha = 1;
  g.fillStyle = 'rgba(235,235,245,0.45)'; g.font = `${10 * dpr}px -apple-system, system-ui, sans-serif`; g.fillText(`${Math.round(ms)} ms`, w - 46 * dpr, h - 4 * dpr);
}
/** Prüfungen wie beim Abmischen */
export function checks(r, d) {
  const out = [], tf0 = K.f0Of(d.note, d.fine), a = r.an;
  const ch = K.CHARS[d.bass.char].id, moves = ['hart', 'wupper', 'rumpel'].includes(ch);
  if (a.bass.hz) {
    const c = Math.round(1200 * Math.log2(a.bass.hz / tf0));
    out.push(Math.abs(c) <= 30 ? ['ok', `Grundton getroffen: ${noteTxt(a.bass.hz)} (${c >= 0 ? '+' : '−'}${Math.abs(c)} ct)`]
      : [moves ? 'info' : 'warn', `Ton weicht ${c > 0 ? '+' : '−'}${Math.abs(c)} ct ab${moves ? ` – „${K.CHARS[d.bass.char].label}“ bewegt die Tonhöhe absichtlich` : ' – Pitch-Fall kürzer oder Halten höher'}`]);
  }
  out.push(a.top.sub < 0.06 ? ['ok', `Top lässt unten Platz (Sub ${Math.round(a.top.sub * 100)} %)`] : ['warn', `Top hat ${Math.round(a.top.sub * 100)} % Sub – Übergabe höher stellen`]);
  out.push(a.bass.sub >= 0.5 ? ['ok', `Kickbass trägt den Sub (${Math.round(a.bass.sub * 100)} %)`] : ['warn', `Wenig Sub im Kickbass (${Math.round(a.bass.sub * 100)} %) – Sub-Pegel oder Sub-Boost hoch`]);
  const n = Math.round(K.RATE * 0.03);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n && i < r.top.length && i < r.bass.length; i++) { xy += r.top[i] * r.bass[i]; xx += r.top[i] ** 2; yy += r.bass[i] ** 2; }
  const cor = xy / Math.sqrt(xx * yy + 1e-12);
  out.push(cor > -0.25 ? ['ok', 'Top und Kickbass arbeiten im Anschlag zusammen'] : ['warn', 'Top und Kickbass löschen sich im Anschlag teilweise aus – Versatz 1–3 ms probieren']);
  const T = d.top, B = d.bass, parts = [];
  if (T.scream > 0.02) parts.push(`Kreischer ${K.SCREAM_H[T.screamH]}× (${K.noteOf(tf0 * K.SCREAM_H[T.screamH]).name})`);
  if (K.CHARS[B.char].schrill) parts.push(`${K.CHARS[B.char].label} ${K.lageOf(B.char, B.rate)}${ch === 'hoelle' ? ':1' : '×'}`);
  if (B.resoH && B.resoDb > 0.05) parts.push(`Bass-Reso ${K.RESO_H[B.resoH]}×`);
  if (T.resoH && T.resoDb > 0.05) parts.push(`Top-Reso ${K.RESO_H[T.resoH]}×`);
  if (parts.length) out.push(['ok', `Schrilles sitzt auf Obertönen von ${K.noteOf(tf0).name}: ${parts.join(', ')} – harmoniert mit dem Sub`]);
  if (a.bass.crest < 4) out.push(['info', `Kickbass sehr dicht (Crest ${de(a.bass.crest, 1)} dB) – maximal laut, kaum Dynamik`]);
  else if (a.bass.crest > 9) out.push(['info', `Kickbass hat noch Luft (Crest ${de(a.bass.crest, 1)} dB) – Clipper oder Parallel-Druck hoch für mehr Dichte`]);
  if (d.top.xo > d.bass.subX * 2.2) out.push(['info', 'Lücke zwischen Sub-Grenze und Übergabe – Kickbass-Mitten füllen sie (Knurren, Drive)']);
  return out;
}
function renderChecks() {
  const el = $('#kbChecks'); if (!el || !R) return;
  el.innerHTML = checks(R, S.d).map(([k, t]) => `<div class="kb-check ${k}"><i>${k === 'ok' ? '✓' : k === 'warn' ? '!' : 'i'}</i>${esc(t)}</div>`).join('');
  const row = (k, l) => { const a = R.an[k]; return `<tr><th style="color:${PART_COL[k]}">${l}</th><td>${de(a.ms, 0)} ms</td><td>${dB(a.peak)}</td><td>${dB(a.rms)}</td><td>${de(a.crest, 1)}</td><td>${Math.round(a.sub * 100)} %</td><td>${a.hz ? noteTxt(a.hz).split(' ')[0] : '–'}</td></tr>`; };
  $('#kbMeters').innerHTML = `<table><tr><th></th><th>Länge</th><th>Spitze</th><th>RMS</th><th>Crest</th><th>Sub</th><th>Ton</th></tr>${row('top', 'Top')}${row('bass', 'Bass')}${row('mix', 'Zus.')}</table>`;
}

// ---------------------------------------------------------------- Abspielen & Export
function playPart(k) {
  if (!R) return toast('Wird noch berechnet …', 900);
  const key = 'kb:' + k;
  if (playingKey() === key) { stop(); renderPlayer(); return; }
  play(key, R[k], { loop: k === 'loop', onStop: () => { renderPlayer(); drawPlayer(); } });
  renderPlayer(); tick();
}
async function toAll(keys) {
  if (!R) return;
  const items = keys.map((k) => ({ name: sName(OUT.find((o) => o[0] === k)[3]), pcm: R[k], loop: k === 'loop' }));
  await toAllDialog(items, switchTab, { cat: keys.length === 1 && keys[0] === 'loop' ? E.CAT.Loop : E.CAT.Kick, what: 'Samples' });
}

// ---------------------------------------------------------------- Ereignisse
function go(i) {
  i = +i;
  if (!(i >= 0 && i < STEPS.length)) return;
  S.step = i; save(); view();
  $('#tab-kick').scrollIntoView({ block: 'start' });
}
function setBpm(v) { S.d.bpm = Math.max(120, Math.min(220, Math.round(+v) || 170)); }
async function onClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset, D = S.d;
  if (d.go != null) return go(d.go);
  if (d.part) { const was = playingKey()?.startsWith('kb:'); S.part = d.part; save(); if (was) playPart(d.part); renderPlayer(); afterRender(); return; }
  if (b.id === 'kbPlay') return playPart(S.part);
  if (d.play) return playPart(d.play);
  if (d.bpmstep) { setBpm(D.bpm + +d.bpmstep); return commit(); }
  if (d.bpm) { setBpm(d.bpm); return commit(); }
  if (d.notestep) { D.note = (D.note + +d.notestep + 12) % 12; return commit(); }
  if (d.note != null) { D.note = +d.note; return commit(); }
  if (d.style) { S.d = K.applyStyle(D, d.style); toast(`Stil „${K.STYLES.find((s) => s.id === d.style).label}“ geladen`, 1300); return commit(); }
  if (d.q) { S.ans[d.q] = +d.a; save(); for (const x of $$(`[data-q="${d.q}"]`)) x.classList.toggle('on', x === b); return; }
  if (d.harm != null) { D.top.harm = +d.harm; return commit(); }
  if (d.opt) { K.setP(D, d.opt, +d.ov); return commit(); }
  if (d.tops) { S.d = K.applyTop(D, d.tops); toast(`Top „${K.TOPS.find((t) => t.id === d.tops).label}“`, 1000); return commit(); }
  if (d.layer) { S.topLayer = d.layer; save(); return view(); }
  if (d.char != null) { D.bass.char = +d.char; return commit(); }
  if (d.len) { D.bass.len16 = +d.len; return commit(); }
  if (d.pat != null) { D.pattern = +d.pat; return commit(); }
  if (d.nlen) { D.bass.noteLen = +d.nlen; return commit(); }
  if (d.chain) { S.chain = d.chain; save(); return view(); }
  if (d.bdist != null) { D.bass.dist = +d.bdist; return commit(); }
  if (d.tdist != null) { D.top.dist = +d.tdist; return commit(); }
  if (d.subon != null) { D.bass.subOn = d.subon === '1'; return commit(); }
  if (d.all) return toAll([d.all]);
  if (d.wav) { if (R) saveWav(R[d.wav], sName(OUT.find((o) => o[0] === d.wav)[3])); return; }
  if (d.load) {
    const k = keep.find((x) => x.id === d.load); if (!k) return;
    S.d = K.sanitize(k.d); toast(`„${k.name}“ geladen`, 1200); return commit();
  }
  if (d.del) {
    const k = keep.find((x) => x.id === d.del); if (!k) return;
    const ok = await modal({ title: 'Löschen?', html: `<p>„${esc(k.name)}“ aus „Meine Kicks“ entfernen?</p>`, buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Löschen', value: true, cls: 'danger' }] });
    if (ok) { keep = keep.filter((x) => x !== k); saveKeep(); view(); }
    return;
  }
  switch (d.act) {
    case 'undo': return doUndo();
    case 'topdice': S.d = K.randomTop(D); return commit();
    case 'answers': S.d = K.applyAnswers(K.applyStyle(D, D.style), S.ans); toast('Vorschlag gebaut – jetzt den Top formen', 1600); commit(false); return go(3);
    case 'kit': return toAll(['top', 'bass', 'note']);
    case 'keep': {
      const name = D.name || 'Kick';
      keep.unshift({ id: Math.random().toString(36).slice(2, 10), name, d: JSON.parse(JSON.stringify(D)), t: Date.now() });
      keep = keep.slice(0, 40); saveKeep(); toast(`„${name}“ gemerkt`, 1200); return view();
    }
    default:
  }
}
function onInput(e) {
  const t = e.target;
  if (t.dataset?.k) {
    const s = K.SPEC[t.dataset.k];
    K.setP(S.d, s.path, K.fromNorm(s, t.value));
    if (e.type === 'change') { commit(false); if (['top.xo', 'top.harm', 'fine'].includes(s.path) || ['tempo', 'top'].includes(STEPS[S.step].id)) refreshTexts(); }
    else schedule(60);
    return;
  }
  if (t.id === 'kbBpm' && e.type === 'change') { setBpm(t.value); commit(); return; }
  if (t.id === 'kbName') { S.d.name = t.value.slice(0, 12); save(); for (const el of $$('.kb-oname')) el.textContent = sName(OUT[[...$$('.kb-oname')].indexOf(el)][3]); }
}
/** Texte, die von Reglern abhängen (Hz-Angaben), ohne Regler neu zu bauen */
function refreshTexts() {
  const sc = window.scrollY; view(); window.scrollTo({ top: sc });
}

export function initKick(opts = {}) {
  switchTab = opts.switchTab || switchTab;
  registerFormats();
  const el = $('#tab-kick');
  el.innerHTML = `
    <div class="fx-lcds kb-head" id="kbHead"></div>
    <div class="fx-player kb-player">
      <button class="round-btn fx-bplay" id="kbPlay" aria-label="Abspielen"></button>
      <div class="fx-player-main">
        <div class="seg seg-full kb-parts" id="kbParts"></div>
        <canvas class="fx-mix kb-wave" id="kbWave" aria-label="Wellenform"></canvas>
        <small id="kbInfo">Wird berechnet …</small>
      </div>
    </div>
    <div class="kb-steps" id="kbSteps"></div>
    <div class="kb-page" id="kbPage"></div>
    <div class="kb-nav" id="kbNav"></div>`;
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  initKnobs(el);
  view();
}
export function onKickShown() { view(); if (!R) schedule(0); }
export function onKickHidden() { if (playingKey()?.startsWith('kb:')) stop(); }
