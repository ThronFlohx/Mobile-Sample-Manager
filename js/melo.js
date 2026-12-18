// melo.js — Tab „Melo“: Melo-Builder. Melodien bauen, wie man sie im Kopf hat – auch ohne Musiktheorie.
// Die Theorie (melotheory.js) sorgt dafür, dass alles zusammenpasst; der Klang (melosynth.js) rendert im Worker.
//  1 Tempo & Tonart → 2 Richtung → 3 Akkorde → 4 Melodie → 5 Begleitung → 6 Klang → 7 Export
import * as E from './e2s.js';
import * as T from './melotheory.js';
import * as M from './melosynth.js';
import { play, stop, playingKey, progress, swap, drawWave, toAllDialog, saveWav, peaksOf } from './fxcore.js';
import { saveFile } from './store.js';
import { audioCtx } from './audio.js';
import { knob, initKnobs, addKnobFormat } from './knob.js';
import { $, $$, esc, toast, modal, ic } from './ui.js';

const KEY = 'msm.melo', KEEP = 'msm.melo.keep';
export const STEPS = [
  { id: 'tempo', label: 'Tempo & Tonart', title: 'Tempo, Tonart, Länge', hint: 'Die Tonart bestimmt, welche Töne im Raster stehen – es sind nur Töne da, die zusammenpassen. Du musst keine Theorie können.' },
  { id: 'stil', label: 'Richtung', title: 'Welche Richtung?', hint: 'Eine Richtung stellt Tempo, Tonleiter, Akkorde, Rhythmen und Klänge passend ein. Deine Melodie bleibt dabei erhalten.' },
  { id: 'akkorde', label: 'Akkorde', title: 'Akkorde: das Fundament', hint: 'Akkorde geben die Stimmung vor. Im Melodie-Raster leuchten später die Töne, die zum Akkord des Takts passen.' },
  { id: 'melodie', label: 'Melodie', title: 'Melodie bauen', hint: 'Tippe Töne ins Raster, zieh sie länger oder hoch/runter – oder male eine Kontur. Darüber der Kick-Streifen, darunter die Pitch-Kurve.' },
  { id: 'begleitung', label: 'Begleitung', title: 'Begleitung', hint: 'Stabs, Bass und Arp folgen automatisch deinen Akkorden. Die Kick kommt aus dem Kick-Builder – mit Mustern für den Wechsel zwischen Kick und Melo.' },
  { id: 'klang', label: 'Klang', title: 'Klang & Instrumente', hint: 'Für jede Spur ein Instrument aus 142 Klängen. Antippen spielt eine Hörprobe.' },
  { id: 'export', label: 'Export', title: 'Export', hint: 'Jede Spur einzeln oder alles zusammen in die .all, als WAV oder MIDI – oder ein Einzelton fürs Keyboard der Electribe.' },
];
const PARTS = [['lead', 'Lead'], ['melo', 'Melo'], ['mix', 'Mit Kick']];
const COL = { lead: '#ffb340', stab: '#bf8cff', bass: '#ff375f', arp: '#64d2ff', kick: '#8e8e93', melo: '#30d158', mix: '#bf8cff', ton: '#ffd60a' };
const LAYERS = [['lead', 'Lead'], ['stab', 'Stabs'], ['bass', 'Bass'], ['arp', 'Arp']];
const TOOLS = [['pen', 'Stift', 'pencil'], ['erase', 'Radierer', 'x'], ['slide', 'Slide', 'loop'], ['accent', 'Betonung', 'bolt'], ['fx', 'Effekt', 'sparkle'], ['pitch', 'Pitch', 'sliders'], ['contour', 'Kontur', 'wave']];
const LENS = [[1, '1/16'], [2, '1/8'], [3, '1/8.'], [4, '1/4'], [8, '1/2']];
const FX_SYM = T.FX.map((f) => f[2]);

const DEF = { v: 1, step: 0, part: 'mix', tool: 'pen', len: 2, bar: 0, scope: 'bar', rhy: 'zappel', tgt: 'lead', icat: 'fit', fxp: 5, d: T.defaultDesign() };
let S = load(KEY, DEF);
S = { ...DEF, ...S };
S.d = T.sanitize(S.d, M.PRESET_IDS);
S.step = Math.max(0, Math.min(STEPS.length - 1, S.step | 0));
S.bar = Math.max(0, Math.min(S.d.bars - 1, S.bar | 0));
let keep = load(KEEP, []).filter((k) => k && k.d);
S.fxp = Math.max(1, Math.min(T.FX.length - 1, S.fxp | 0 || 5));
let R = null, gen = 0, timer = 0, raf = 0, switchTab = () => {}, ideaSeed = 1, startSeed = 1, toolSeed = 1, shown = false;
let undo = [], redo = [], lastSnap = JSON.stringify(S.d);

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* voll */ } }
function saveKeep() { try { localStorage.setItem(KEEP, JSON.stringify(keep)); } catch (e) { /* voll */ } }
const kickDesign = () => { try { return JSON.parse(localStorage.getItem('msm.kick'))?.d || null; } catch (e) { return null; } };

// ---------------------------------------------------------------- Rendern (Worker)
let worker = null, wid = 0;
const pend = new Map();
function fallback(msg) {
  const d = msg.d, steps = d.bars * T.SPB, o = {};
  o.lead = M.render(d.lead.notes, d.lead.inst, { bpm: d.bpm, steps, tweaks: d.lead.tw, pb: d.lead.pb });
  if (d.stab.on) o.stab = M.render(T.stabNotes(d), d.stab.inst, { bpm: d.bpm, steps, tweaks: d.stab.tw, mono: false });
  if (d.bass.on) o.bass = M.render(T.bassNotes(d), d.bass.inst, { bpm: d.bpm, steps, tweaks: d.bass.tw });
  if (d.arp.on) o.arp = M.render(T.arpNotes(d), d.arp.inst, { bpm: d.bpm, steps, tweaks: d.arp.tw, mono: false });
  if (d.kick.on || d.kick.hat) o.kick = M.renderGuide(d.kick.own ? msg.kick : null, { bpm: d.bpm, bars: d.bars, root: d.root, hat: d.kick.hat, kickOn: d.kick.on, hits: T.kickHits(d) });
  const G = { lead: 1, stab: 0.62, bass: 0.82, arp: 0.5, kick: 0.95 }, vol = { lead: d.lead.vol, stab: d.stab.vol, bass: d.bass.vol, arp: d.arp.vol, kick: d.kick.vol };
  o.melo = M.mixLayers(['lead', 'stab', 'bass', 'arp'].filter((k) => o[k]).map((k) => ({ pcm: o[k], vol: vol[k] * G[k] })));
  o.mix = M.mixLayers(['lead', 'stab', 'bass', 'arp', 'kick'].filter((k) => o[k]).map((k) => ({ pcm: o[k], vol: vol[k] * G[k] })));
  return o;
}
function send(msg) {
  if (worker === null) {
    try {
      worker = new Worker(new URL('./melo-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const p = pend.get(e.data.id); if (p) { pend.delete(e.data.id); p(e.data); } };
      worker.onerror = () => { worker = false; for (const [id, p] of pend) { pend.delete(id); p(fallback({ d: S.d, kick: kickDesign() })); } };
    } catch (e) { worker = false; }
  }
  if (!worker) return new Promise((res) => setTimeout(() => res(fallback(msg)), 0));
  return new Promise((res) => { const id = ++wid; pend.set(id, res); worker.postMessage({ id, ...JSON.parse(JSON.stringify(msg)) }); });
}
function schedule(ms = 120) {
  clearTimeout(timer);
  const my = ++gen;
  timer = setTimeout(async () => {
    const r = await send({ job: 'mix', d: S.d, kick: kickDesign() });
    if (my !== gen) return;
    R = r;
    R.peaks = {};
    for (const k of ['lead', 'stab', 'bass', 'arp', 'kick', 'melo', 'mix']) if (R[k]) R.peaks[k] = peaksOf(R[k], 360);
    const pk = playingKey();
    if (pk?.startsWith('ml:') && R[pk.slice(3)]) swap(pk, R[pk.slice(3)], true);
    afterRender();
  }, ms);
}

// ---------------------------------------------------------------- Vorhören einzelner Töne (sofort, ohne die Wiedergabe zu stoppen)
const noteCache = new Map();
function previewNote(m, layer = 'lead', steps = 2) {
  const L = layer === 'lead' ? S.d.lead : S.d[layer];
  const key = [m, L.inst, JSON.stringify(L.tw), steps, S.d.bpm].join('|');
  let pcm = noteCache.get(key);
  if (!pcm) {
    pcm = M.renderNote(m, L.inst, { bpm: S.d.bpm, steps, tweaks: L.tw, tail: 0.5 });
    if (noteCache.size > 80) noteCache.clear();
    noteCache.set(key, pcm);
  }
  try {
    const c = audioCtx(), b = c.createBuffer(1, pcm.length, M.RATE);
    b.getChannelData(0).set(pcm);
    const src = c.createBufferSource(), g = c.createGain();
    g.gain.value = 0.55; src.buffer = b; src.connect(g); g.connect(c.destination); src.start();
  } catch (e) { /* ohne Audio */ }
}
function previewChord(deg, layer = 'stab') {
  for (const m of T.chordMidi(deg, S.d.root, S.d.scale)) previewNote(m, layer, 4);
}

// ---------------------------------------------------------------- Zustand ändern
function commit(full = true) {
  const now = JSON.stringify(S.d);
  if (now !== lastSnap) { undo.push(lastSnap); redo = []; if (undo.length > 60) undo.shift(); lastSnap = now; }
  save(); schedule();
  if (full) view(); else { renderHead(); refreshMelody(); }
}
function setD(d) { S.d = T.sanitize(d, M.PRESET_IDS); S.bar = Math.min(S.bar, S.d.bars - 1); }
function doUndo(back = true) {
  const from = back ? undo : redo, to = back ? redo : undo;
  if (!from.length) return toast(back ? 'Nichts zum Rückgängigmachen' : 'Nichts zum Wiederholen', 1200);
  to.push(lastSnap);
  setD(JSON.parse(from.pop())); lastSnap = JSON.stringify(S.d);
  save(); schedule(); view(); toast(back ? 'Rückgängig' : 'Wiederholt', 800);
}
const scaleOf = () => T.scaleById(S.d.scale);
const keyLabel = () => `${T.NOTE_NAMES[S.d.root]} ${scaleOf().short}`;
const instName = (id) => M.presetById(id).name;
const isFas = () => T.styleById(S.d.style).grp === 'fasching';

// ---------------------------------------------------------------- Bausteine
const chips = (attr, list, cur, cls = '') => `<div class="fx-chips ${cls}">${list.map(([v, l]) => `<button class="fx-chip${String(v) === String(cur) ? ' on' : ''}" ${attr}="${v}">${l}</button>`).join('')}</div>`;
const card = (title, inner, cls = '') => `<div class="kb-card ${cls}">${title ? `<h3>${title}</h3>` : ''}${inner}</div>`;
const chordBtn = (deg, on, attr, bar = '') => `<button class="ml-chord${on ? ' on' : ''}" style="--c:${T.CHORD_COLORS[deg]}" ${attr}="${deg}"${bar !== '' ? ` data-cbar="${bar}"` : ''}><b>${esc(T.chordName(deg, S.d.root, S.d.scale))}</b><small>${T.chordRoman(deg, S.d.root, S.d.scale)}</small></button>`;
const volKnob = (k, label) => knob({ attr: `data-vol="${k}"`, value: k === 'lead' ? S.d.lead.vol : S.d[k].vol, def: { lead: 0.9, stab: 0.55, bass: 0.7, arp: 0.45, kick: 0.8 }[k], label, fmt: 'ml:pct' });
const onOff = (k, on) => `<div class="seg ml-onoff"><button class="${on ? 'on' : ''}" data-on="${k}" data-ov="1">An</button><button class="${on ? '' : 'on'}" data-on="${k}" data-ov="0">Aus</button></div>`;

// ---------------------------------------------------------------- 1 Tempo & Tonart
function pageTempo() {
  const D = S.d;
  return card('Tempo', `
    <div class="kb-big lcd"><small>BPM</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><input type="number" id="mlBpm" inputmode="numeric" min="100" max="220" value="${D.bpm}" aria-label="Tempo"><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    ${chips('data-bpm', [150, 160, 170, 175, 180, 190, 200].map((b) => [b, b]), D.bpm, 'kb-center')}
    <p class="fx-hint">Hardtekk läuft meist zwischen 160 und 200 BPM.</p>`)
  + card('Grundton', `<div class="kb-notes">${T.NOTE_NAMES.map((n, i) => `<button class="kb-note${i === D.root ? ' on' : ''}" data-root="${i}"><b>${n}</b></button>`).join('')}</div>
    <p class="fx-hint">Nimm denselben Ton wie deine Kick (im Kick-Builder: Grundton) – dann passt alles zusammen. Die Führungs-Kick hier wird automatisch auf diesen Ton gestimmt.</p>`)
  + card('Stimmung (Tonleiter)', `<div class="ml-scales">${T.SCALES.map((s) => `<button class="ml-scale${s.id === D.scale ? ' on' : ''}" data-scale="${s.id}"><b>${esc(s.name)}</b><small>${esc(s.mood)}</small></button>`).join('')}</div>
    <p class="fx-hint">Dur klingt fröhlich, Moll traurig oder hart. Pentatonik hat nur 5 Töne – da klingt fast alles gut. Beim Wechsel wird deine Melodie mitgenommen.</p>`)
  + card('Länge', `${chips('data-bars', T.BARS.map((b) => [b, b === 1 ? '1 Takt' : `${b} Takte`]), D.bars, 'kb-center')}
    <p class="fx-hint">Typisch für eine Hookline sind 2 oder 4 Takte. Beim Verlängern wird deine Melodie wiederholt.</p>`);
}

// ---------------------------------------------------------------- 2 Richtung
function pageStil() {
  return T.STYLE_GROUPS.map(([g, title, sub]) => `<h3 class="kb-grp">${title}<small>${esc(sub)}</small></h3><div class="kb-styles">${T.STYLES.filter((s) => s.grp === g).map((s) => `<button class="kb-style${s.id === S.d.style ? ' on' : ''}${g === 'fasching' ? ' hot' : ''}" data-style="${s.id}"><b>${esc(s.name)}</b><small>${esc(s.desc)}</small><small class="ml-meta">${s.bpm} BPM · ${esc(T.scaleById(s.scale).name)} · ${esc(instName(s.lead))}</small></button>`).join('')}</div>`).join('')
  + `<p class="fx-hint">Die Richtungen sind eigene Interpretationen der Szene-Sounds, keine Kopien bestimmter Tracks. Alles lässt sich danach ändern.</p>`;
}

// ---------------------------------------------------------------- 3 Akkorde
function pageAkkorde() {
  const D = S.d, progs = T.progsFor(D.scale);
  return card('Akkordfolge', `<div class="ml-progs">${progs.map((p) => `<button class="ml-prog${p.id === D.prog ? ' on' : ''}" data-prog="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small><span>${p.deg.map((g) => `<i style="--c:${T.CHORD_COLORS[g]}">${esc(T.chordName(g, D.root, D.scale))}</i>`).join('')}</span></button>`).join('')}</div>`)
  + card('Pro Takt', `<div class="ml-bars">${D.chords.map((g, b) => `<div class="ml-barrow"><span>Takt ${b + 1}</span><div class="ml-chords">${[0, 1, 2, 3, 4, 5, 6].map((x) => chordBtn(x, x === g, 'data-chord', b)).join('')}</div></div>`).join('')}</div>
    <p class="fx-hint">Antippen spielt den Akkord und setzt ihn für den Takt. Gleiche Farbe = gleicher Akkord. Die Melodie bleibt, wie sie ist – „Auf Akkorde“ im Melodie-Schritt passt sie an.</p>`);
}

// ---------------------------------------------------------------- 4 Melodie
function pageMelodie() {
  const D = S.d;
  const bars = D.bars > 1 ? `<div class="ml-barsel">${D.chords.map((g, b) => `<button class="ml-barbtn${b === S.bar ? ' on' : ''}" data-bar="${b}" style="--c:${T.CHORD_COLORS[g]}"><b>${b + 1}</b><small>${esc(T.chordName(g, D.root, D.scale))}</small></button>`).join('')}</div>` : '';
  const toolBtns = TOOLS.map(([id, l, i]) => `<button class="ml-tool${S.tool === id ? ' on' : ''}" data-tool="${id}">${ic(i)}<span>${l}</span></button>`).join('');
  const sub = S.tool === 'pen' ? `<div class="ml-sub"><small>Neue Töne:</small>${chips('data-len', LENS, S.len)}</div>`
    : S.tool === 'contour' ? `<div class="ml-sub"><small>Rhythmus der Kontur:</small>${chips('data-rhy', T.RHYTHMS.map((r) => [r.id, r.name]), S.rhy, 'ml-scroll')}</div>`
      : S.tool === 'fx' ? `<div class="ml-sub"><small>Ton antippen:</small>${chips('data-fxp', T.FX.slice(1).map(([v, l, sym]) => [v, `${sym} ${l}`]), S.fxp)}</div>`
        : S.tool === 'pitch' ? `<div class="ml-sub"><small>Takt ${S.bar + 1}:</small>${chips('data-pbp', [...T.PB_PRESETS.map((p) => [p.id, p.name]), ['clear', 'Gerade']], '')}</div>`
          : `<p class="ml-subhint">${{ erase: 'Töne antippen oder darüber wischen zum Löschen.', slide: 'Ton antippen: rutscht in den nächsten Ton (Slide/Glide).', accent: 'Ton antippen: betont (laut) ↔ leise.' }[S.tool]}</p>`;
  return `
  <canvas class="ml-over" id="mlOver" aria-label="Übersicht aller Takte"></canvas>
  ${bars}
  <div class="ml-tools">${toolBtns}</div>
  ${sub}
  <div class="ml-rollbox"><div class="ml-rollbar">
    <button class="round-btn ml-mplay" data-act="mplay" aria-label="Abspielen">${ic('play')}</button>
    <button class="icon-btn" data-act="undo" aria-label="Rückgängig"${undo.length ? '' : ' disabled'}>${ic('undo')}</button>
    <button class="icon-btn" data-act="redo" aria-label="Wiederholen"${redo.length ? '' : ' disabled'}>${ic('redo')}</button>
    <button class="btn small ml-chrom" data-act="chromatic">${S.d.chromatic ? 'Nur passende Töne' : 'Alle 12 Töne'}</button>
  </div>
  <div class="ml-rollwrap"><canvas class="ml-klane" id="mlKick" aria-label="Kick-Streifen"></canvas><canvas class="ml-roll" id="mlRoll" aria-label="Noten-Raster"></canvas><canvas class="ml-pblane" id="mlPb" aria-label="Pitch-Kurve"></canvas></div></div>
  <p class="ml-subhint ml-lanehint"><b>Kick</b> oben antippen: Kick an/aus – dazwischen spielt die Melo. <b>Pitch</b> unten: mit dem Finger eine Kurve malen, die Töne werden hoch- und runtergebogen – so klingt es schräg und unmelodisch.</p>
  ${card('Ideen für Takt ' + (S.bar + 1), `<div class="ml-ideas" id="mlIdeas">${ideasHtml()}</div>
    <div class="ml-rowbtns"><button class="btn small" data-act="newideas">${ic('sparkle')}Neue Ideen</button><button class="btn small" data-act="startidea">${ic('bulb')}Ganze Melo vorschlagen</button></div>
    <p class="fx-hint">Antippen übernimmt – „Zurück“ macht es rückgängig. Die Ideen nutzen Rhythmen deiner Richtung und landen auf passenden Tönen.</p>`)}
  ${card('Werkzeuge', `${chips('data-scope', [['bar', `Nur Takt ${S.bar + 1}`], ['all', 'Alle Takte']], S.scope, 'kb-center')}
    <div class="ml-grid">${[
      ['up', 'up', 'Tonleiter hoch'], ['down', 'down', 'Tonleiter runter'], ['octup', 'up', 'Oktave hoch'], ['octdown', 'down', 'Oktave runter'],
      ['chords', 'target', 'Auf Akkorde'], ['end', 'check', 'Schluss'], ['mirror', 'sort', 'Spiegeln'], ['reverse', 'revert', 'Umdrehen'],
      ['double', 'chev-rr', 'Doppelt schnell'], ['half', 'chev-ll', 'Halb so schnell'], ['trill', 'sparkle', 'Triller'], ['accent', 'bolt', 'Betonen'],
    ].map(([t, i, l]) => `<button class="ml-tbtn" data-tool2="${t}">${ic(i)}<span>${l}</span></button>`).join('')}</div>
    <button class="btn small danger-text" data-tool2="clear">${ic('trash')}${S.scope === 'all' ? 'Alles leeren' : `Takt ${S.bar + 1} leeren`}</button>`)}
  ${card('Fasching-Werkzeuge', `<div class="ml-grid ml-grid3">${[
      ['chaos', 'sparkle', 'Chaos'], ['squeak', 'up', 'Quietsch-Sprünge'], ['stutter', 'dup', 'Stottern'],
      ['gaps', 'kick', 'Kick-Lücken'], ['pfx', 'bolt', 'Pitch-Effekte'], ['pbrand', 'sliders', 'Pitch-Kurve'],
    ].map(([t, i, l]) => `<button class="ml-tbtn hot" data-tool2="${t}">${ic(i)}<span>${l}</span></button>`).join('')}</div>
    <button class="btn small" data-tool2="pbclear">${ic('revert')}Pitch-Kurve ${S.scope === 'all' ? 'überall' : `in Takt ${S.bar + 1}`} gerade</button>
    <p class="fx-hint">Jedes Antippen würfelt neu – so lange drücken, bis es irre genug ist. „Kick-Lücken“ räumt die Töne weg, wo die Kick schlägt: Kick und Melo lösen sich ab. „Pitch-Effekte“ verteilt Sturzflug, Rakete, Zappeln & Co.</p>`)}
  ${card('Rhythmus für Takt ' + (S.bar + 1), `<div class="ml-rhys">${T.RHYTHMS.map((r) => `<button class="ml-rhy" data-rhythm="${r.id}"><canvas data-rpat="${r.id}"></canvas><b>${esc(r.name)}</b><small>${esc(r.desc)}</small></button>`).join('')}</div>
    <p class="fx-hint">Legt den Rhythmus auf den Takt und behält deine Tonfolge. Ist der Takt leer, kommen Akkordtöne.</p>`)}
  ${D.bars > 1 ? card('Wiederholen', `<div class="ml-copy">${[...Array(D.bars).keys()].filter((b) => b !== S.bar).map((b) => `<button class="btn small" data-copyfrom="${b}">Wie Takt ${b + 1}</button>`).join('')}</div>
    ${S.bar > 0 ? `<button class="btn small" data-act="answer">${ic('arrow-in')}Antwort auf Takt ${S.bar}</button>` : ''}
    <button class="btn small" data-act="fillall">${ic('dup')}Takt ${S.bar + 1} in alle Takte</button>
    <p class="fx-hint">„Wie Takt …“ kopiert das Motiv und lässt es den Akkorden folgen – so entsteht eine Hook, die sich wiederholt und trotzdem passt. „Antwort“ nimmt das Motiv des vorigen Takts mit anderem Ende (Frage → Antwort).</p>`) : ''}
  ${card('Prüfen', `<div class="kb-checks" id="mlChecks"></div>`)}
  ${card('So geht’s', `<ul class="ml-help">
    <li><b>Tippen</b> setzt einen Ton und spielt ihn vor. <b>Ziehen</b> nach rechts macht ihn länger.</li>
    <li>Einen Ton <b>hoch/runter ziehen</b> ändert die Tonhöhe, <b>seitlich</b> verschiebt ihn. Nochmal antippen löscht ihn.</li>
    <li><b>Leuchtende Zeilen</b> sind Töne des aktuellen Akkords – darauf klingt es immer rund, vor allem auf den Schlägen (dicke Linien).</li>
    <li>Der <b>Grundton</b> ist orange markiert – darauf zu enden klingt abgeschlossen.</li>
    <li><b>Kontur</b>: einfach die Melodie mit dem Finger als Linie malen – rauf, runter, Sprünge. Der Builder macht Töne daraus.</li>
    <li><b>Fasching</b> lebt vom Pitch, nicht von der Tonleiter: Effekte wie ⇊ Sturzflug, ⇈ Rakete, ✱ Zappeln, ∩ Jaulen – oder unten im Pitch-Streifen eine Kurve malen. Dazu im Kick-Streifen Lücken lassen, damit Kick und Melo sich abwechseln. Schräg ist gewollt: „Alle 12 Töne“ erlaubt auch schiefe Töne.</li></ul>`)}`;
}
function ideasHtml() {
  const list = T.ideas(S.d, S.bar, ideaSeed);
  return list.map((it, i) => `<button class="ml-idea" data-idea="${i}"><canvas data-ipre="${i}"></canvas><b>${esc(it.name)}</b><small>${esc(it.desc)}</small></button>`).join('');
}

// ---------------------------------------------------------------- 5 Begleitung
function pageBegleitung() {
  const D = S.d, inst = (k) => `<button class="ml-instbtn" data-goinst="${k}" style="--c:${COL[k]}">${ic('knob')}<span><small>Klang</small><b>${esc(instName(D[k].inst))}</b></span>${ic('chev-r')}</button>`;
  return card('Mixer', `<div class="fx-knobs kb-mixer">${volKnob('lead', 'Lead')}${volKnob('stab', 'Stabs')}${volKnob('bass', 'Bass')}${volKnob('arp', 'Arp')}${volKnob('kick', 'Kick')}</div>`)
  + card(`<span class="ml-dotc" style="--c:${COL.stab}"></span>Stabs & Akkorde`, `${onOff('stab', D.stab.on)}
    ${D.stab.on ? `${inst('stab')}<small class="ml-lab">Muster</small>${chips('data-spat', T.STAB_PATS.map((p) => [p.id, p.name]), D.stab.pat)}
    <small class="ml-lab">Form</small>${chips('data-shape', T.STAB_SHAPES, D.stab.shape)}
    <small class="ml-lab">Lage</small>${chips('data-sreg', T.REG.map((r) => [r[0], r[1]]), D.stab.reg)}` : ''}
    <p class="fx-hint">Die Akkorde als kurze Stöße. Offbeat und Hüpfer sind typisch für Tekk, Humpta für Kirmes. Die Töne wählt der Builder so, dass die Akkorde weich ineinander übergehen.</p>`)
  + card(`<span class="ml-dotc" style="--c:${COL.bass}"></span>Bass`, `${onOff('bass', D.bass.on)}
    ${D.bass.on ? `${inst('bass')}<small class="ml-lab">Muster</small>${chips('data-bpat', T.BASS_PATS.map((p) => [p.id, p.name]), D.bass.pat)}` : ''}
    <p class="fx-hint">Spielt den Grundton jedes Akkords. Offbeat sitzt zwischen den Kicks, „Rasend“ hämmert jedes 16tel. Hat deine Kick schon viel Bass (Kickbass), lass den Bass aus oder nimm „Offbeat“.</p>`)
  + card(`<span class="ml-dotc" style="--c:${COL.arp}"></span>Arp`, `${onOff('arp', D.arp.on)}
    ${D.arp.on ? `${inst('arp')}<small class="ml-lab">Richtung</small>${chips('data-apat', T.ARP_PATS.map((p) => [p.id, p.name]), D.arp.pat)}
    <small class="ml-lab">Tempo</small>${chips('data-arate', [[1, '1/16'], [2, '1/8']], D.arp.rate)}
    <small class="ml-lab">Umfang</small>${chips('data-aspan', [[1, '1 Oktave'], [2, '2 Oktaven']], D.arp.span)}
    <small class="ml-lab">Lage</small>${chips('data-areg', T.REG.map((r) => [r[0], r[1]]), D.arp.reg)}` : ''}
    <p class="fx-hint">Läuft die Akkordtöne schnell auf und ab – bringt Bewegung, ohne der Melodie im Weg zu stehen.</p>`)
  + card(`<span class="ml-dotc" style="--c:${COL.kick}"></span>Kick`, `${chips('data-kick', [['own', 'Kick aus dem Kick-Builder'], ['std', 'Standard-Kick'], ['off', 'Keine Kick']], D.kick.on ? (D.kick.own ? 'own' : 'std') : 'off')}
    <small class="ml-lab">Kick-Muster</small><div class="ml-kpats">${T.KICK_PATS.map((k) => `<button class="ml-kpat${k.id === D.kick.pat ? ' on' : ''}" data-kpat="${k.id}"><canvas data-kpre="${k.id}"></canvas><b>${esc(k.name)}</b><small>${esc(k.desc)}</small></button>`).join('')}</div>
    <small class="ml-lab">Offbeat-Hihat</small>${chips('data-hat', [[1, 'An'], [0, 'Aus']], D.kick.hat ? 1 : 0)}
    <p class="fx-hint">Die Kick wird auf ${T.NOTE_NAMES[D.root]} gestimmt. Bei Faschingsmukke wechseln sich Kick und Melo ständig ab – „Halb-halb“, „Pingpong“ oder „Takt-Wechsel“ lassen Platz für die Quietscher. Einzelne Kicks setzt du im Melodie-Schritt im Kick-Streifen über dem Raster. Exportieren kannst du die Kick-Spur extra.${kickDesign() ? '' : ' Im Kick-Builder ist noch keine eigene Kick gespeichert – es läuft die Standard-Kick.'}</p>`);
}

// ---------------------------------------------------------------- 6 Klang
const SUGGEST = { lead: { fasching: 'fasching', emo: 'emo', hart: 'rave', kirmes: 'kirmes' }, stab: 'stab', bass: 'bass', arp: 'arp' };
function fitList(tgt) {
  const st = T.styleById(S.d.style), cat = tgt === 'lead' ? SUGGEST.lead[st.grp] : SUGGEST[tgt];
  const first = tgt === 'lead' ? st.lead : st[tgt].inst;
  const ids = [first, ...M.PRESETS.filter((p) => p.cat === cat).map((p) => p.id)];
  if (tgt === 'lead' && st.grp === 'fasching') ids.push('kaputtorgel', 'acidquietsch', 'kreischer', 'screech', 'roboter', 'theremin', 'tekkpfeife');
  if (tgt === 'lead' && st.grp === 'kirmes') ids.push('quietsch', 'troete', 'mickey', 'kazoo', 'hardlead');
  if (tgt === 'bass' && st.grp === 'fasching') ids.unshift('knarzbass', 'hackbass', 'rasebass', 'gummibass');
  if (tgt === 'bass' && st.grp === 'kirmes') ids.unshift('tuba', 'gummibass');
  if (tgt === 'stab' && st.grp === 'fasching') ids.unshift('ravestabdreck', 'detunestab', 'kaputtorgel', 'orchesterhit');
  if (tgt === 'stab' && st.grp === 'kirmes') ids.unshift('blechstab', 'kirmesorgel', 'akkordeon');
  if (tgt === 'arp' && st.grp === 'fasching') ids.unshift('fiepser', 'mausfiep');
  if (tgt === 'stab' && st.grp === 'emo') ids.push('streicher', 'warmpad', 'glaspad', 'choraah');
  return [...new Set(ids)];
}
function pageKlang() {
  const D = S.d, L = S.tgt === 'lead' ? D.lead : D[S.tgt], tw = L.tw;
  const cats = [['fit', 'Passt zum Stil'], ...M.CATS, ['all', 'Alle']];
  const ids = S.icat === 'fit' ? fitList(S.tgt) : S.icat === 'all' ? M.PRESET_IDS : M.PRESETS.filter((p) => p.cat === S.icat).map((p) => p.id);
  const off = S.tgt !== 'lead' && !D[S.tgt].on;
  return `<div class="seg seg-full ml-tgt">${LAYERS.map(([k, l]) => `<button class="${S.tgt === k ? 'on' : ''}" data-tgt="${k}" style="--c:${COL[k]}">${l}</button>`).join('')}</div>
  ${off ? `<p class="ml-warn">${ic('alert')}Diese Spur ist aus. <button class="btn small" data-on="${S.tgt}" data-ov="1">Einschalten</button></p>` : ''}
  <div class="ml-cur" style="--c:${COL[S.tgt]}"><small>${LAYERS.find((x) => x[0] === S.tgt)[1]} spielt</small><b>${esc(instName(L.inst))}</b><span>${esc(M.presetById(L.inst).desc)}</span></div>
  ${chips('data-icat', cats, S.icat, 'ml-scroll')}
  <div class="ml-insts">${ids.map((id) => { const p = M.presetById(id); return `<button class="ml-inst${id === L.inst ? ' on' : ''}${p.cat === 'fasching' ? ' hot' : ''}" data-inst="${id}"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`; }).join('')}</div>
  ${card('Feinschliff', `<small class="ml-lab">Oktave</small>${chips('data-oct', [[-2, '−2'], [-1, '−1'], [0, '0'], [1, '+1'], [2, '+2']], tw.oct, 'kb-center')}
    <div class="fx-knobs ml-tw">${M.TWEAKS.map(([k, l]) => knob({ attr: `data-tw="${k}"`, value: tw[k], def: 0.5, label: l, fmt: 'pm' })).join('')}</div>
    <button class="btn small" data-act="twreset">${ic('revert')}Zurücksetzen</button>
    <p class="fx-hint">Hell: Klangfarbe · Länge: wie lange Töne klingen · Biss: Verzerrung · Echo und Hall: Raum. Alles relativ zum Instrument.</p>`)}`;
}

// ---------------------------------------------------------------- 7 Export
const OUT = [
  ['lead', 'Lead', 'Nur die Melodie', ' LEAD'],
  ['stab', 'Stabs', 'Akkord-Stöße', ' STAB'],
  ['bass', 'Bass', 'Basslinie', ' BASS'],
  ['arp', 'Arp', 'Arpeggio', ' ARP'],
  ['melo', 'Melo komplett', 'Alle Spuren ohne Kick', ' MELO'],
  ['kick', 'Kick-Spur', 'Kick-Muster mit Lücken (und Hihat)', ' KICK'],
  ['mix', 'Mit Kick', 'Zum Anhören oder als Referenz', ' MIX'],
];
const outKeys = () => OUT.map(([k]) => k).filter((k) => ['lead', 'melo', 'mix'].includes(k) || (k === 'kick' ? S.d.kick.on : S.d[k].on));
const sName = (suf) => (S.d.name || 'Melo').replace(/\s+/g, ' ').trim().slice(0, 16 - suf.length) + suf;
function pageExport() {
  const ok = outKeys(), outs = OUT.filter(([k]) => ok.includes(k));
  return card('Name', `<input type="text" class="kb-name" id="mlName" maxlength="11" value="${esc(S.d.name)}" autocomplete="off" aria-label="Name" placeholder="Melo">
    <p class="fx-hint">Wird mit LEAD, STAB, BASS … zum Sample-Namen (max. 16 Zeichen).</p>`)
  + `<div class="kb-outs">${outs.map(([k, label, desc, suf]) => `<div class="kb-out" style="--c:${COL[k]}">
      <button class="round-btn kb-oplay" data-play="${k}" aria-label="${label} anhören">${ic('play')}</button>
      <div><b>${label}</b><small>${desc} · ${S.d.bars} ${S.d.bars > 1 ? 'Takte' : 'Takt'} · Loop</small><small class="kb-oname">${esc(sName(suf))}</small></div>
      <button class="btn small" data-all="${k}">.all</button><button class="btn small plain" data-wav="${k}">WAV</button></div>`).join('')}
    <div class="kb-out" style="--c:${COL.ton}">
      <button class="round-btn kb-oplay" data-act="tonplay" aria-label="Einzelton anhören">${ic('play')}</button>
      <div><b>Einzelton</b><small>Lead-Klang als Ton auf C – zum Spielen mit dem Keyboard der Electribe</small><small class="kb-oname">${esc(sName(' TON'))}</small></div>
      <button class="btn small" data-act="tonall">.all</button><button class="btn small plain" data-act="tonwav">WAV</button></div>
  </div>
  <button class="btn primary large kb-wide" data-act="kit">${ic('layers')}<span>Alle Spuren einzeln in die .all${isFas() && S.d.kick.on ? ' (mit Kick-Spur)' : ''}</span></button>
  <button class="btn large kb-wide" data-act="midi">${ic('note')}<span>MIDI-Datei (alle Spuren)</span></button>
  <p class="fx-hint">Auf der Electribe: jede Spur auf einen eigenen Part mit Loop-Wiedergabe, Trigger auf Step 1 – so kannst du Lead, Stabs und Bass getrennt mischen und muten. Die Loops sind nahtlos: Hall und Echo laufen über das Ende auf den Anfang. Die MIDI-Datei öffnet jede DAW.</p>
  ${card('Meine Melos', `<button class="btn small" data-act="keep">${ic('heart')}Aktuelle Melo merken</button>
    <div class="kb-keep">${keep.length ? keep.map((k) => `<div class="kb-keep-row"><button class="kb-keep-load" data-load="${k.id}"><b>${esc(k.name)}</b><small>${esc(T.styleById(k.d.style).name)} · ${k.d.bpm} BPM · ${esc(T.NOTE_NAMES[k.d.root] || '')} ${esc(T.scaleById(k.d.scale).name)} · ${k.d.bars} T.</small></button><button class="icon-btn" data-del="${k.id}" aria-label="Löschen">${ic('trash')}</button></div>`).join('') : '<p class="fx-hint">Noch nichts gemerkt.</p>'}</div>`)}
  ${card('Neu anfangen', `<button class="btn small danger-text" data-act="reset">${ic('trash')}Leere Melo (Einstellungen bleiben)</button>`)}`;
}
const PAGES = { tempo: pageTempo, stil: pageStil, akkorde: pageAkkorde, melodie: pageMelodie, begleitung: pageBegleitung, klang: pageKlang, export: pageExport };

// ---------------------------------------------------------------- Aufbau
function renderHead() {
  const st = T.styleById(S.d.style);
  $('#mlHead').innerHTML = `
    <div class="lcd"><small>Tempo</small><div><button data-bpmstep="-1" aria-label="Langsamer">−</button><b>${S.d.bpm}</b><button data-bpmstep="1" aria-label="Schneller">+</button></div></div>
    <button class="lcd lcd-btn" data-go="0"><small>Tonart</small><b>${esc(keyLabel())}</b></button>
    <button class="lcd lcd-btn" data-go="1"><small>Richtung</small><b>${esc(st.name)}</b></button>
    <button class="lcd lcd-btn kb-undo" data-act="undo" aria-label="Rückgängig"${undo.length ? '' : ' disabled'}><small>Zurück</small><b>↶</b></button>`;
}
function renderSteps() {
  $('#mlSteps').innerHTML = STEPS.map((s, i) => `<button class="kb-pill${i === S.step ? ' on' : i < S.step ? ' done' : ''}" data-go="${i}"><span>${i + 1}</span>${esc(s.label)}</button>`).join('');
  const on = $('#mlSteps .on');
  if (on) on.scrollIntoView?.({ block: 'nearest', inline: 'center' });
}
function view() {
  if (!$('#mlHead')) return;
  renderHead(); renderSteps();
  const s = STEPS[S.step];
  $('#tab-melo').classList.toggle('ml-edit', s.id === 'melodie');
  $('#mlPage').innerHTML = `<h2 class="kb-title"><span>${S.step + 1}</span>${esc(s.title)}</h2><p class="kb-lead">${esc(s.hint)}</p>${PAGES[s.id]()}`;
  $('#mlNav').innerHTML = `<button class="btn" data-go="${S.step - 1}"${S.step ? '' : ' disabled'}>${ic('chev-l')}Zurück</button>
    <button class="btn primary" data-go="${S.step + 1}"${S.step < STEPS.length - 1 ? '' : ' disabled'}>${S.step < STEPS.length - 1 ? esc(STEPS[S.step + 1].label) : 'Fertig'}${ic('chev-r')}</button>`;
  renderPlayer();
  afterRender();
  if (s.id === 'melodie') { roll.layout(); drawMini(); drawIdeaPreviews(); klane.draw(); pblane.draw(); }
  if (s.id === 'begleitung') drawKickPreviews();
}
function renderPlayer() {
  $('#mlParts').innerHTML = PARTS.map(([k, l]) => `<button class="${S.part === k ? 'on' : ''}" data-part="${k}">${l}</button>`).join('');
  const on = playingKey() === 'ml:' + S.part;
  for (const b of [$('#mlPlay'), $('#mlPage .ml-mplay')]) if (b) { b.classList.toggle('on', on); b.innerHTML = ic(on ? 'stop' : 'play'); }
}
function afterRender() {
  drawPlayer();
  const D = S.d, n = D.lead.notes.length;
  $('#mlInfo').textContent = `${PARTS.find((p) => p[0] === S.part)[1]} · ${D.bars} ${D.bars > 1 ? 'Takte' : 'Takt'} · ${D.bpm} BPM · ${keyLabel()} · ${n} Töne${R ? '' : ' · wird berechnet …'}`;
  const ch = $('#mlChecks');
  if (ch) ch.innerHTML = T.checks(D).map(([k, t]) => `<div class="kb-check ${k}"><i>${k === 'ok' ? '✓' : k === 'warn' ? '!' : 'i'}</i><span>${esc(t)}</span></div>`).join('');
}
function drawPlayer() {
  const cv = $('#mlWave');
  if (!cv) return;
  const pr = progress('ml:' + S.part);
  drawWave(cv, R?.peaks[S.part], { grid: S.d.bars * 4 <= 32 ? S.d.bars * 4 : S.d.bars, prog: pr, color: COL[S.part], played: '#fff' });
}
function tick() {
  cancelAnimationFrame(raf);
  const loop = () => {
    drawPlayer();
    if (STEPS[S.step].id === 'melodie') { roll.draw(); drawMini(); }
    if (playingKey()?.startsWith('ml:')) raf = requestAnimationFrame(loop); else { renderPlayer(); drawPlayer(); if (STEPS[S.step].id === 'melodie') roll.draw(); }
  };
  raf = requestAnimationFrame(loop);
}
/** Aktuelle Abspielposition in 16teln (oder −1) */
function playStep() {
  const k = playingKey();
  if (!k?.startsWith('ml:')) return -1;
  const p = progress(k);
  return p >= 0 ? p * S.d.bars * T.SPB : -1;
}

// ---------------------------------------------------------------- Noten-Raster
function prepCanvas(cv, cssH) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cssH) cv.style.height = cssH + 'px';
  const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (!w || !h) return null;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w: cv.clientWidth, h: cv.clientHeight };
}
const LABW = 38;
const roll = {
  rows: [], rowH: 26, drag: null, path: null,
  layout() {
    const D = S.d, base = T.baseOf(D.root);
    let lo = base - 5, hi = base + 19;
    const bn = T.barNotes(D, S.bar);
    for (const n of bn) { lo = Math.min(lo, n.m - 1); hi = Math.max(hi, n.m + 1); }
    const has = new Set(bn.map((n) => n.m));
    this.rows = [];
    for (let m = hi; m >= lo; m--) if (D.chromatic || T.inScale(m, D.root, D.scale) || has.has(m)) this.rows.push(m);
    this.rowH = D.chromatic ? 19 : this.rows.length > 16 ? 23 : 26;
    const cv = $('#mlRoll');
    if (!cv) return;
    cv.style.height = this.rows.length * this.rowH + 'px';
    this.draw();
  },
  geo() { const cv = $('#mlRoll'); if (!cv) return null; const w = cv.clientWidth; return { cv, w, cw: (w - LABW) / T.SPB }; },
  rowOf(y) { return Math.max(0, Math.min(this.rows.length - 1, Math.floor(y / this.rowH))); },
  draw() {
    const cv = $('#mlRoll');
    if (!cv) return;
    const c = prepCanvas(cv);
    if (!c) return;
    const { g, w, h } = c, D = S.d, cw = (w - LABW) / T.SPB, rh = this.rowH, b0 = S.bar * T.SPB;
    const deg = D.chords[S.bar] ?? 0, cpc = T.chordPcs(deg, D.root, D.scale), ccol = T.CHORD_COLORS[deg];
    const rootPc = ((D.root % 12) + 12) % 12, chordRootPc = T.chordMidi(deg, D.root, D.scale)[0] % 12;
    g.clearRect(0, 0, w, h);
    g.font = '600 11px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle';
    this.rows.forEach((m, i) => {
      const y = i * rh, pc = m % 12, inSc = T.inScale(m, D.root, D.scale), isC = cpc.has(pc);
      g.fillStyle = isC ? hexA(ccol, pc === chordRootPc ? 0.2 : 0.12) : !inSc ? 'rgba(0,0,0,0.35)' : i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.045)';
      g.fillRect(LABW, y, w - LABW, rh - 1);
      g.fillStyle = pc === rootPc ? 'rgba(255,159,10,0.22)' : 'rgba(255,255,255,0.05)';
      g.fillRect(0, y, LABW - 2, rh - 1);
      if (isC) { g.fillStyle = ccol; g.fillRect(LABW - 4, y + 3, 3, rh - 7); }
      g.fillStyle = pc === rootPc ? '#ff9f0a' : inSc ? 'rgba(235,235,245,0.75)' : 'rgba(235,235,245,0.35)';
      g.textAlign = 'left';
      g.fillText(T.noteName(m), 5, y + rh / 2);
    });
    if (D.kick.on) { // wo die Kick spielt: leicht abgedunkelt
      const z = T.kickZone(D);
      g.fillStyle = 'rgba(255,55,95,0.07)';
      for (let s = 0; s < T.SPB; s++) if (z.has(b0 + s)) g.fillRect(LABW + s * cw, 0, cw, h);
    }
    for (let s = 0; s <= T.SPB; s++) {
      g.fillStyle = s % 4 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)';
      g.fillRect(LABW + Math.round(s * cw) - (s === T.SPB ? 1 : 0), 0, s % 4 === 0 ? 1.5 : 1, h);
    }
    // Töne (auch Ausläufer aus dem vorigen Takt)
    const ns = D.lead.notes.filter((n) => n.s < b0 + T.SPB && n.s + n.l > b0);
    const yOf = (m) => { const i = this.rows.indexOf(m); return i < 0 ? -1 : i * rh; };
    for (const n of ns) {
      const y = yOf(n.m);
      if (y < 0) continue;
      const x0 = LABW + Math.max(0, n.s - b0) * cw, x1 = LABW + Math.min(T.SPB, n.s + n.l - b0) * cw;
      const sel = this.drag?.note === n;
      g.fillStyle = sel ? '#fff' : hexA('#ffb340', 0.45 + 0.55 * n.v);
      rr(g, x0 + 1.5, y + 2, Math.max(4, x1 - x0 - 3), rh - 5, 5); g.fill();
      if (n.v >= 0.95) { g.fillStyle = '#ff375f'; g.fillRect(x0 + 1.5, y + 2, 3, rh - 5); }
      g.fillStyle = '#1c1c1e'; g.textAlign = 'left';
      if (n.fx) g.fillText(FX_SYM[n.fx], x0 + 6, y + rh / 2);
      if (n.sl) {
        const nx = D.lead.notes.find((q) => q.s > n.s), ny = nx ? yOf(nx.m) : -1;
        g.strokeStyle = '#ffd60a'; g.lineWidth = 2; g.beginPath(); g.moveTo(x1 - 4, y + rh / 2);
        g.lineTo(nx ? LABW + Math.min(T.SPB + 0.3, nx.s - b0) * cw : x1 + 6, ny >= 0 ? ny + rh / 2 : y + rh / 2 + 6); g.stroke();
      }
    }
    // gebogene Tonhöhe (Pitch-Kurve) als Linie über den Tönen
    if (T.hasPb(D)) {
      const span = Math.max(1, this.rows[0] - this.rows[this.rows.length - 1]), pxSemi = (this.rows.length * rh) / (span + 1);
      g.strokeStyle = 'rgba(100,210,255,0.9)'; g.lineWidth = 2; g.lineJoin = 'round';
      for (const n of ns) {
        const y = yOf(n.m);
        if (y < 0) continue;
        const a = Math.max(n.s, b0), b = Math.min(n.s + n.l, b0 + T.SPB);
        g.beginPath();
        for (let x = a; x <= b + 1e-6; x += 0.25) {
          const px = LABW + (x - b0) * cw, py = Math.max(1, Math.min(h - 1, y + rh / 2 - T.pbAt(D, x) * pxSemi));
          if (x === a) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.stroke();
      }
    }
    // Kontur
    if (this.path?.length > 1) {
      g.strokeStyle = '#64d2ff'; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath();
      this.path.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
    }
    const ps = playStep();
    if (ps >= b0 && ps < b0 + T.SPB) { g.fillStyle = '#fff'; g.fillRect(LABW + (ps - b0) * cw, 0, 2, h); }
  },
  noteAt(step, m) { return S.d.lead.notes.find((n) => n.m === m && step >= n.s && step < n.s + n.l); },
  pos(e) {
    const G = this.geo(), r = G.cv.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const st = Math.max(0, Math.min(T.SPB - 1, Math.floor((x - LABW) / G.cw)));
    return { x, y, st, abs: S.bar * T.SPB + st, row: this.rowOf(y), m: this.rows[this.rowOf(y)], fx: (x - LABW) / G.cw };
  },
  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = this.pos(e);
    if (p.x < LABW) { previewNote(p.m); return; }
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    const D = S.d, hit = this.noteAt(p.abs, p.m);
    switch (S.tool) {
      case 'contour': this.path = [[p.x, p.y]]; this.drag = { t: 'contour', pts: [this.ptOf(p)] }; break;
      case 'erase': if (hit) { D.lead.notes = D.lead.notes.filter((n) => n !== hit); this.draw(); } this.drag = { t: 'erase' }; break;
      case 'slide': if (hit) { hit.sl = !hit.sl; previewNote(hit.m); commit(false); } break;
      case 'accent': if (hit) { hit.v = hit.v >= 0.95 ? 0.6 : 1; previewNote(hit.m); commit(false); } break;
      case 'fx': if (hit) { hit.fx = hit.fx === S.fxp ? 0 : S.fxp; toast(`${T.FX[hit.fx][2]} ${T.FX[hit.fx][1]}`, 700); commit(false); } break;
      default:
        if (hit) { this.drag = { t: 'grab', note: hit, st0: p.st, s0: hit.s, m0: hit.m, row0: p.row, moved: false }; previewNote(hit.m, 'lead', hit.l); }
        else {
          const l = Math.min(S.len, T.SPB - p.st), n = { s: p.abs, l, m: p.m, v: 0.85, sl: false, fx: 0 };
          D.lead.notes = D.lead.notes.filter((q) => !(q.s >= n.s && q.s < n.s + n.l));
          D.lead.notes.push(n); T.fixOverlaps(D);
          this.drag = { t: 'new', note: n, st0: p.st };
          previewNote(n.m, 'lead', l);
        }
        this.draw();
    }
  },
  ptOf(p) { // Pixel → Schritt/Tonhöhe (zwischen den Zeilen interpoliert)
    const fr = Math.max(0, Math.min(this.rows.length - 1, p.y / this.rowH - 0.5)), i = Math.floor(fr), t = fr - i;
    const a = this.rows[i], b = this.rows[Math.min(this.rows.length - 1, i + 1)];
    return { x: S.bar * T.SPB + Math.max(0, Math.min(T.SPB, p.fx)), y: a + (b - a) * t };
  },
  move(e) {
    const dr = this.drag;
    if (!dr) return;
    const p = this.pos(e), D = S.d;
    if (dr.t === 'contour') { this.path.push([p.x, p.y]); dr.pts.push(this.ptOf(p)); this.draw(); return; }
    if (dr.t === 'erase') { const hit = this.noteAt(p.abs, p.m); if (hit) { D.lead.notes = D.lead.notes.filter((n) => n !== hit); this.draw(); } return; }
    const n = dr.note;
    if (dr.t === 'new') { n.l = Math.max(1, p.st - dr.st0 + 1); T.fixOverlaps(D); this.draw(); return; }
    if (dr.t === 'grab') {
      if (p.row !== dr.row0 || p.st !== dr.st0) dr.moved = true;
      if (p.m !== n.m && p.row !== dr.row0) { n.m = p.m; previewNote(n.m); }
      const s = Math.max(S.bar * T.SPB, Math.min(S.bar * T.SPB + T.SPB - n.l, dr.s0 + (p.st - dr.st0)));
      if (s !== n.s) { n.s = s; dr.moved = true; }
      this.draw();
    }
  },
  up() {
    const dr = this.drag;
    this.drag = null;
    if (!dr) return;
    const D = S.d;
    if (dr.t === 'contour') {
      this.path = null;
      if (dr.pts.length > 2) { setD(T.contourToNotes(D, dr.pts, S.rhy)); commit(false); toast('Kontur → Töne', 900); } else this.draw();
      return;
    }
    if (dr.t === 'grab' && !dr.moved) D.lead.notes = D.lead.notes.filter((n) => n !== dr.note);
    T.fixOverlaps(D);
    commit(false);
  },
};
/** Kick-Streifen über dem Raster: 16 Felder, antippen schaltet die Kick */
const KH = 26;
const klane = {
  drag: null,
  draw() {
    const cv = $('#mlKick');
    if (!cv) return;
    const c = prepCanvas(cv, KH);
    if (!c) return;
    const { g, w, h } = c, D = S.d, cw = (w - LABW) / T.SPB, st = new Set(D.kick.steps[S.bar] || []);
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,55,95,0.16)'; g.fillRect(0, 0, LABW - 2, h - 1);
    g.fillStyle = D.kick.on ? '#ff375f' : 'rgba(235,235,245,0.35)'; g.font = '700 10px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText('KICK', 4, h / 2);
    for (let s = 0; s < T.SPB; s++) {
      const x = LABW + s * cw;
      g.fillStyle = s % 4 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)';
      g.fillRect(x + 1, 2, cw - 2, h - 5);
      if (st.has(s)) { g.fillStyle = D.kick.on ? '#ff375f' : 'rgba(255,55,95,0.35)'; rr(g, x + 2, 3, cw - 4, h - 7, 4); g.fill(); }
    }
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, h - 1, w, 1);
  },
  step(e) { const cv = $('#mlKick'), r = cv.getBoundingClientRect(), cw = (r.width - LABW) / T.SPB; return Math.floor((e.clientX - r.left - LABW) / cw); },
  down(e) {
    const s = this.step(e);
    if (s < 0 || s >= T.SPB) return;
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    const st = S.d.kick.steps[S.bar], on = !st.includes(s);
    this.drag = { on, last: -1 };
    this.set(s);
  },
  set(s) {
    if (s < 0 || s >= T.SPB || s === this.drag.last) return;
    this.drag.last = s;
    const D = S.d, st = new Set(D.kick.steps[S.bar]);
    if (this.drag.on) st.add(s); else st.delete(s);
    D.kick.steps[S.bar] = [...st].sort((a, b) => a - b);
    if (this.drag.on) D.kick.on = true;
    this.draw(); roll.draw();
  },
  move(e) { if (this.drag) this.set(this.step(e)); },
  up() { if (!this.drag) return; this.drag = null; commit(false); },
};
/** Pitch-Streifen unter dem Raster: freie Tonhöhen-Kurve (±24 Halbtöne) – malen mit dem Finger */
const PH = 96;
const pblane = {
  drag: null,
  draw() {
    const cv = $('#mlPb');
    if (!cv) return;
    const c = prepCanvas(cv, PH);
    if (!c) return;
    const { g, w, h } = c, D = S.d, cw = (w - LABW) / T.SPB, b0 = S.bar * T.SPB, mid = h / 2, k = (h / 2 - 4) / T.PB_MAX;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(100,210,255,0.1)'; g.fillRect(0, 0, LABW - 2, h);
    g.font = '600 10px -apple-system, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#64d2ff';
    g.fillText('PITCH', 3, 10); g.fillStyle = 'rgba(235,235,245,0.45)'; g.fillText('+24', 6, 24); g.fillText('0', 14, mid); g.fillText('−24', 6, h - 12);
    for (const v of [-24, -12, 12, 24]) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(LABW, mid - v * k, w - LABW, 1); }
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(LABW, mid, w - LABW, 1);
    for (let s = 0; s <= T.SPB; s += 4) { g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(LABW + s * cw, 0, 1, h); }
    // Töne als Schatten, damit man sieht, was gebogen wird
    g.fillStyle = 'rgba(255,179,64,0.14)';
    for (const n of T.barNotes(D, S.bar)) g.fillRect(LABW + (n.s - b0) * cw + 1, mid - 3, Math.max(3, n.l * cw - 2), 6);
    if (!T.hasPb(D)) { g.fillStyle = 'rgba(235,235,245,0.4)'; g.textAlign = 'center'; g.fillText('Hier eine Kurve malen ↕', LABW + (w - LABW) / 2, mid - 14); return; }
    g.strokeStyle = '#64d2ff'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
    for (let i = 0; i <= T.SPB * T.PBR; i++) { const x = b0 + i / T.PBR, px = LABW + (i / T.PBR) * cw, py = mid - T.pbAt(D, Math.min(x, b0 + T.SPB - 1e-3)) * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
    g.stroke();
  },
  pt(e) {
    const cv = $('#mlPb'), r = cv.getBoundingClientRect(), cw = (r.width - LABW) / T.SPB, k = (r.height / 2 - 4) / T.PB_MAX;
    let v = (r.height / 2 - (e.clientY - r.top)) / k;
    v = Math.max(-T.PB_MAX, Math.min(T.PB_MAX, Math.abs(v) < 0.8 ? 0 : v));
    return { x: S.bar * T.SPB + Math.max(0, Math.min(T.SPB - 1e-3, (e.clientX - r.left - LABW) / cw)), v, inLab: e.clientX - r.left < LABW };
  },
  down(e) {
    const p = this.pt(e);
    if (p.inLab) return;
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    this.drag = p;
    T.drawPb(S.d, p.x, p.v, p.x, p.v);
    this.draw(); roll.draw();
  },
  move(e) {
    if (!this.drag) return;
    const p = this.pt(e);
    T.drawPb(S.d, this.drag.x, this.drag.v, p.x, p.v);
    this.drag = p;
    this.draw(); roll.draw();
  },
  up() { if (!this.drag) return; this.drag = null; if (!T.hasPb(S.d)) S.d.lead.pb = []; commit(false); },
};
function drawKickPreviews() {
  for (const cv of $$('#mlPage [data-kpre]')) {
    const k = T.kickPatById(cv.dataset.kpre), c = prepCanvas(cv);
    if (!c) continue;
    const { g, w, h } = c, cw = w / 64;
    g.clearRect(0, 0, w, h);
    for (let b = 0; b < 4; b++) {
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(b * 16 * cw, 0, 1, h);
      g.fillStyle = '#ff375f';
      for (const s of k.f(b)) g.fillRect((b * 16 + s) * cw + 1, 3, Math.max(2, cw - 1), h - 6);
    }
  }
}
function refreshMelody() {
  if (STEPS[S.step].id !== 'melodie') return;
  roll.layout(); drawMini(); klane.draw(); pblane.draw();
  const ids = $('#mlIdeas'); if (ids) { ids.innerHTML = ideasHtml(); drawIdeaPreviews(); }
  afterRender();
  renderPlayer();
  const u = $('#mlPage [data-act="undo"]'), r = $('#mlPage [data-act="redo"]');
  if (u) u.disabled = !undo.length;
  if (r) r.disabled = !redo.length;
}
/** Übersicht aller Takte (antippen wählt den Takt) */
function drawMini() {
  const cv = $('#mlOver');
  if (!cv) return;
  const c = prepCanvas(cv);
  if (!c) return;
  const { g, w, h } = c, D = S.d, N = D.bars * T.SPB, ns = D.lead.notes, bw = w / D.bars;
  g.clearRect(0, 0, w, h);
  D.chords.forEach((deg, b) => { g.fillStyle = hexA(T.CHORD_COLORS[deg], b === S.bar ? 0.28 : 0.1); g.fillRect(b * bw + 1, 0, bw - 2, h); });
  g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(S.bar * bw + 1, 1, bw - 2, h - 2);
  if (D.kick.on) { g.fillStyle = 'rgba(255,55,95,0.7)'; for (const t of T.kickHits(D)) g.fillRect((t / N) * w, h - 3, Math.max(2, w / N - 1), 3); }
  if (ns.length) {
    let lo = Math.min(...ns.map((n) => n.m)) - 2, hi = Math.max(...ns.map((n) => n.m)) + 2;
    if (hi - lo < 12) { const mid = (hi + lo) / 2; lo = mid - 6; hi = mid + 6; }
    g.fillStyle = '#ffb340';
    for (const n of ns) g.fillRect((n.s / N) * w, h - 4 - ((n.m - lo) / (hi - lo)) * (h - 8), Math.max(2, (n.l / N) * w - 1), 3);
  }
  const ps = playStep();
  if (ps >= 0) { g.fillStyle = '#fff'; g.fillRect((ps / N) * w, 0, 1.5, h); }
}
/** Kleine Notenbilder: Rhythmus-Vorlagen und Ideen */
function drawPattern(cv, notes, from, len, lo, hi) {
  const c = prepCanvas(cv);
  if (!c) return;
  const { g, w, h } = c;
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.1)';
  for (let s = 0; s <= 4; s++) g.fillRect(Math.round((s / 4) * (w - 1)), 0, 1, h);
  g.fillStyle = '#ffb340';
  for (const n of notes) {
    const y = hi === lo ? h / 2 - 2 : h - 5 - ((n.m - lo) / (hi - lo)) * (h - 9);
    g.fillRect(((n.s - from) / len) * w + 1, y, Math.max(2, (n.l / len) * w - 2), 4);
  }
}
function drawIdeaPreviews() {
  const list = T.ideas(S.d, S.bar, ideaSeed);
  for (const cv of $$('#mlPage [data-ipre]')) {
    const it = list[+cv.dataset.ipre]; if (!it) continue;
    const ns = T.barNotes(it.d, S.bar), ms = ns.map((n) => n.m);
    drawPattern(cv, ns, S.bar * T.SPB, T.SPB, Math.min(...ms, 60) - 1, Math.max(...ms, 60) + 1);
  }
  for (const cv of $$('#mlPage [data-rpat]')) {
    const r = T.rhythmById(cv.dataset.rpat);
    drawPattern(cv, r.p.map(([s, l]) => ({ s, l, m: 0 })), 0, T.SPB, 0, 0);
  }
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---------------------------------------------------------------- Abspielen & Export
function playPart(k) {
  if (!R || !R[k]) return toast('Wird noch berechnet …', 900);
  const key = 'ml:' + k;
  if (playingKey() === key) { stop(); renderPlayer(); return; }
  play(key, R[k], { loop: true, onStop: () => { renderPlayer(); drawPlayer(); } });
  renderPlayer(); tick();
}
const outName = (k) => sName(OUT.find((o) => o[0] === k)[3]);
async function toAll(keys) {
  if (!R) return toast('Wird noch berechnet …', 900);
  const items = keys.filter((k) => R[k]).map((k) => ({ name: outName(k), pcm: R[k], loop: true }));
  if (!items.length) return;
  await toAllDialog(items, switchTab, { cat: E.CAT.Phrase, what: 'Spuren', again: 'Weiter bauen' });
}
function tonPcm() { return M.renderNote(60, S.d.lead.inst, { bpm: S.d.bpm, steps: 8, tweaks: S.d.lead.tw, tail: 1.5 }); }
function midiExport() {
  const D = S.d, tr = [{ name: 'Lead', notes: D.lead.notes, ch: 0 }];
  if (D.stab.on) tr.push({ name: 'Stabs', notes: T.stabNotes(D), ch: 1 });
  if (D.bass.on) tr.push({ name: 'Bass', notes: T.bassNotes(D), ch: 2 });
  if (D.arp.on) tr.push({ name: 'Arp', notes: T.arpNotes(D), ch: 3 });
  if (D.kick.on) tr.push({ name: 'Kick', notes: T.kickHits(D).map((s) => ({ s, l: 1, m: 36, v: 1 })), ch: 9 });
  saveFile(T.toMidi(tr, D.bpm), `${(D.name || 'Melo').replace(/[^\w\- ]+/g, '').trim() || 'Melo'}.mid`, 'audio/midi');
}

// ---------------------------------------------------------------- Ereignisse
function go(i) {
  i = +i;
  if (!(i >= 0 && i < STEPS.length)) return;
  S.step = i; save(); view();
  $('#tab-melo').scrollIntoView({ block: 'start' });
}
function setBpm(v) { S.d.bpm = Math.max(100, Math.min(220, Math.round(+v) || 172)); }
function setKey(root, scale) {
  const D = S.d;
  D.lead.notes = T.remapScale(D.lead.notes, D.root, D.scale, root, scale);
  D.root = root; D.scale = scale;
  if (!T.progsFor(scale).some((p) => p.id === D.prog)) { D.prog = T.progsFor(scale)[0].id; D.chords = T.spreadProg(T.progById(D.prog).deg, D.bars); }
}
const TOOL_MSG = { chaos: 'Chaos!', squeak: 'Quietsch-Sprünge', stutter: 'Gestottert', gaps: 'Kick-Lücken: Melo nur zwischen den Kicks', pfx: 'Pitch-Effekte verteilt', pbclear: 'Pitch-Kurve gerade' };
function applyTool(name, arg) {
  const bar = S.scope === 'all' ? -1 : S.bar;
  if (name === 'pbrand') {
    const st = T.styleById(S.d.style), list = st.idea.fas?.pbs || T.PB_PRESETS.map((p) => p.id);
    const seed = toolSeed++, pick = (b) => list[(seed * 7 + b * 3) % list.length];
    let d = S.d;
    for (const b of bar < 0 ? [...Array(d.bars).keys()] : [bar]) d = T.pbPreset(d, b, pick(b), seed + b);
    setD(d); toast(`Pitch-Kurve: ${T.PB_PRESETS.find((p) => p.id === pick(Math.max(0, bar)))?.name || ''}`, 900);
    return commit(false);
  }
  if (name === 'pbclear') setD(T.pbClear(S.d, bar));
  else setD(T.tool(S.d, name, bar, arg ?? toolSeed++));
  if (TOOL_MSG[name]) toast(TOOL_MSG[name], 900);
  commit(false);
}
async function onClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset, D = S.d;
  if (d.go != null) return go(d.go);
  if (d.part) { const was = playingKey()?.startsWith('ml:'); S.part = d.part; save(); if (was) playPart(d.part); renderPlayer(); afterRender(); return; }
  if (b.id === 'mlPlay') return playPart(S.part);
  if (d.play) return playPart(d.play);
  if (d.bpmstep) { setBpm(D.bpm + +d.bpmstep); return commit(); }
  if (d.bpm) { setBpm(d.bpm); return commit(); }
  if (d.root != null) { setKey(+d.root, D.scale); previewNote(T.baseOf(+d.root)); return commit(); }
  if (d.scale) { setKey(D.root, d.scale); toast(`${T.scaleById(d.scale).name}: ${T.scaleById(d.scale).mood}`, 1300); return commit(); }
  if (d.bars) { T.setBars(D, +d.bars); S.bar = Math.min(S.bar, D.bars - 1); return commit(); }
  if (d.style) {
    setD(T.applyStyle(D, d.style));
    if (!S.d.lead.notes.length) setD(T.startIdea(S.d, startSeed++));
    toast(`Richtung „${T.styleById(d.style).name}“ – ${S.d.lead.notes.length ? 'Melodie übernommen' : 'los geht’s'}`, 1500); return commit();
  }
  if (d.prog) { T.setProg(D, d.prog); previewChord(D.chords[0]); return commit(); }
  if (d.chord != null && d.cbar != null) { D.chords[+d.cbar] = +d.chord; previewChord(+d.chord); return commit(); }
  if (d.bar != null) { S.bar = +d.bar; save(); previewChord(D.chords[S.bar], D.stab.on ? 'stab' : 'lead'); return view(); }
  if (d.tool) { S.tool = d.tool; save(); return view(); }
  if (d.len) { S.len = +d.len; save(); for (const x of $$('[data-len]')) x.classList.toggle('on', x === b); return; }
  if (d.rhy) { S.rhy = d.rhy; save(); for (const x of $$('[data-rhy]')) x.classList.toggle('on', x === b); return; }
  if (d.scope) { S.scope = d.scope; save(); return view(); }
  if (d.tool2) { applyTool(d.tool2); return; }
  if (d.fxp) { S.fxp = +d.fxp; save(); for (const x of $$('[data-fxp]')) x.classList.toggle('on', x === b); return; }
  if (d.pbp) { setD(d.pbp === 'clear' ? T.pbClear(D, S.bar) : T.pbPreset(D, S.bar, d.pbp, toolSeed++)); return commit(false); }
  if (d.kpat) { T.setKickPat(D, d.kpat); D.kick.on = true; toast(`Kick: ${T.kickPatById(d.kpat).name}`, 900); return commit(); }
  if (d.rhythm) { setD(T.tool(D, 'rhythm', S.bar, d.rhythm)); toast(`Rhythmus „${T.rhythmById(d.rhythm).name}“`, 900); return commit(false); }
  if (d.idea != null) { const it = T.ideas(D, S.bar, ideaSeed)[+d.idea]; if (it) { setD(it.d); ideaSeed++; commit(false); } return; }
  if (d.copyfrom != null) { setD(T.copyBar(D, +d.copyfrom, S.bar, true)); toast(`Wie Takt ${+d.copyfrom + 1} – folgt den Akkorden`, 1200); return commit(false); }
  if (d.on) { const on = d.ov === '1'; D[d.on].on = on; return commit(); }
  if (d.spat) { D.stab.pat = d.spat; return commit(); }
  if (d.shape) { D.stab.shape = d.shape; return commit(); }
  if (d.sreg) { D.stab.reg = d.sreg; return commit(); }
  if (d.bpat) { D.bass.pat = d.bpat; return commit(); }
  if (d.apat) { D.arp.pat = d.apat; return commit(); }
  if (d.arate) { D.arp.rate = +d.arate; return commit(); }
  if (d.aspan) { D.arp.span = +d.aspan; return commit(); }
  if (d.areg) { D.arp.reg = d.areg; return commit(); }
  if (d.kick) { D.kick.on = d.kick !== 'off'; D.kick.own = d.kick === 'own'; return commit(); }
  if (d.hat != null) { D.kick.hat = d.hat === '1'; return commit(); }
  if (d.goinst) { S.tgt = d.goinst; S.icat = 'fit'; save(); return go(STEPS.findIndex((s) => s.id === 'klang')); }
  if (d.tgt) { S.tgt = d.tgt; save(); return view(); }
  if (d.icat) { S.icat = d.icat; save(); return view(); }
  if (d.inst) {
    const L = S.tgt === 'lead' ? D.lead : D[S.tgt];
    L.inst = d.inst;
    if (S.tgt === 'stab') previewChord(D.chords[0]); else previewNote(S.tgt === 'bass' ? 36 + ((D.root % 12) + 12) % 12 : S.tgt === 'arp' ? T.baseOf(D.root) + 12 : T.baseOf(D.root) + 7, S.tgt, 3);
    return commit();
  }
  if (d.oct != null) { (S.tgt === 'lead' ? D.lead : D[S.tgt]).tw.oct = +d.oct; return commit(); }
  if (d.all) return toAll([d.all]);
  if (d.wav) { if (R?.[d.wav]) saveWav(R[d.wav], outName(d.wav)); return; }
  if (d.load) {
    const k = keep.find((x) => x.id === d.load); if (!k) return;
    setD(k.d); toast(`„${k.name}“ geladen`, 1200); return commit();
  }
  if (d.del) {
    const k = keep.find((x) => x.id === d.del); if (!k) return;
    const ok = await modal({ title: 'Löschen?', html: `<p>„${esc(k.name)}“ aus „Meine Melos“ entfernen?</p>`, buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Löschen', value: true, cls: 'danger' }] });
    if (ok) { keep = keep.filter((x) => x !== k); saveKeep(); view(); }
    return;
  }
  switch (d.act) {
    case 'undo': return doUndo(true);
    case 'redo': return doUndo(false);
    case 'mplay': return playPart(S.part);
    case 'chromatic': D.chromatic = !D.chromatic; save(); toast(D.chromatic ? 'Alle 12 Töne – auch schräge' : 'Nur passende Töne', 1100); return view();
    case 'newideas': ideaSeed++; refreshMelody(); return;
    case 'startidea': setD(T.startIdea(D, startSeed++)); toast('Vorschlag für die ganze Melo – jetzt nach Geschmack umbauen', 1600); return commit(false);
    case 'answer': setD(T.answer(D, S.bar - 1, S.bar)); toast('Antwort gebaut', 900); return commit(false);
    case 'fillall': setD(T.fillFrom(D, S.bar, true)); toast('In alle Takte kopiert – folgt den Akkorden', 1200); return commit(false);
    case 'twreset': { const L = S.tgt === 'lead' ? D.lead : D[S.tgt]; L.tw = T.defaultTweaks(); return commit(); }
    case 'kit': return toAll(['lead', 'stab', 'bass', 'arp', 'kick'].filter((k) => k === 'lead' || (k === 'kick' ? D.kick.on && isFas() : D[k].on)));
    case 'midi': return midiExport();
    case 'tonplay': { stop(); const pcm = tonPcm(); play('ml:ton', pcm, { onStop: () => renderPlayer() }); return; }
    case 'tonwav': return saveWav(tonPcm(), sName(' TON'));
    case 'tonall': return toAllDialog([{ name: sName(' TON'), pcm: tonPcm(), loop: false }], switchTab, { cat: E.CAT.Phrase, what: 'Samples' });
    case 'keep': {
      const name = D.name || `Melo ${keep.length + 1}`;
      keep.unshift({ id: Math.random().toString(36).slice(2, 10), name, d: JSON.parse(JSON.stringify(D)), t: Date.now() });
      keep = keep.slice(0, 50); saveKeep(); toast(`„${name}“ gemerkt`, 1200); return view();
    }
    case 'reset': {
      const ok = await modal({ title: 'Leere Melo?', html: '<p>Alle Töne werden gelöscht. Tempo, Tonart, Akkorde und Klänge bleiben. „Zurück“ holt sie wieder.</p>', buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Leeren', value: true, cls: 'danger' }] });
      if (ok) { D.lead.notes = []; S.bar = 0; commit(); }
      return;
    }
    default:
  }
}
function onInput(e) {
  const t = e.target;
  if (t.dataset?.vol) {
    const k = t.dataset.vol;
    (k === 'lead' ? S.d.lead : S.d[k]).vol = +t.value;
    if (e.type === 'change') commit(false); else schedule(80);
    return;
  }
  if (t.dataset?.tw) {
    (S.tgt === 'lead' ? S.d.lead : S.d[S.tgt]).tw[t.dataset.tw] = +t.value;
    if (e.type === 'change') commit(false); else schedule(150);
    return;
  }
  if (t.id === 'mlBpm' && e.type === 'change') { setBpm(t.value); commit(); return; }
  if (t.id === 'mlName') { S.d.name = t.value.slice(0, 11); save(); const outs = $$('#mlPage .kb-oname'); outs.forEach((el, i) => { const o = OUT.filter(([k]) => outKeys().includes(k))[i]; el.textContent = sName(o ? o[3] : ' TON'); }); }
}

export function initMelo(opts = {}) {
  switchTab = opts.switchTab || switchTab;
  addKnobFormat('ml:pct', (v) => Math.round(v * 100) + ' %');
  const el = $('#tab-melo');
  el.innerHTML = `
    <div class="fx-lcds kb-head" id="mlHead"></div>
    <div class="fx-player kb-player ml-player">
      <button class="round-btn fx-bplay" id="mlPlay" aria-label="Abspielen"></button>
      <div class="fx-player-main">
        <div class="seg seg-full kb-parts" id="mlParts"></div>
        <canvas class="fx-mix kb-wave" id="mlWave" aria-label="Wellenform"></canvas>
        <small id="mlInfo">Wird berechnet …</small>
      </div>
    </div>
    <div class="kb-steps" id="mlSteps"></div>
    <div class="kb-page" id="mlPage"></div>
    <div class="kb-nav" id="mlNav"></div>`;
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onInput);
  el.addEventListener('pointerdown', (e) => { if (e.target.id === 'mlRoll') roll.down(e); else if (e.target.id === 'mlKick') klane.down(e); else if (e.target.id === 'mlPb') pblane.down(e); });
  el.addEventListener('pointermove', (e) => { if (e.target.id === 'mlRoll' && roll.drag) roll.move(e); else if (klane.drag) klane.move(e); else if (pblane.drag) pblane.move(e); });
  const end = (e) => { if (roll.drag) roll.up(e); if (klane.drag) klane.up(); if (pblane.drag) pblane.up(); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerdown', (e) => {
    if (e.target.id !== 'mlOver') return;
    const r = e.target.getBoundingClientRect(), b = Math.max(0, Math.min(S.d.bars - 1, Math.floor(((e.clientX - r.left) / r.width) * S.d.bars)));
    if (b !== S.bar) { S.bar = b; save(); view(); }
  });
  initKnobs(el);
  window.addEventListener('resize', () => { if (shown && STEPS[S.step].id === 'melodie') { roll.draw(); drawMini(); drawIdeaPreviews(); klane.draw(); pblane.draw(); } });
  view();
}
export function onMeloShown() {
  shown = true;
  view();
  if (!R) schedule(0);
}
export function onMeloHidden() { shown = false; if (playingKey()?.startsWith('ml:')) stop(); }
