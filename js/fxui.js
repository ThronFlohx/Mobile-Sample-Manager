// fxui.js — Das Signalweg-Rack: dieselbe Bedienung für jeden Sound (Würfeln und jede Baukasten-Spur).
// Oben die Klangfarben, darunter der Signalweg als Leiste (QUELLE → FILTER → DRECK → AMP → MOD → RAUM → OUT),
// jede Station mit LED (leuchtet, wenn sie vom Standard abweicht). Darunter die Seite der gewählten Station:
// Auswahl-Chips, Drehregler, Würfel und Reset nur für diese Station.
import { SECTIONS, PRESETS, section, sectionActive, sectionDefaults, randomSection, applyPreset } from './fxvoice.js';
import { knob } from './knob.js';
import { esc, ic } from './ui.js';

/**
 * HTML des Racks. v: Klangweg · page: gewählte Station · srcExtra: zusätzliches HTML oben auf der Quelle-Seite
 * (Art-Auswahl, eigene Regler des Typs) · compact: ohne Klangfarben-Zeile
 */
export function voiceRackHtml(v, page = 'src', { srcExtra = '', compact = false, preset = '' } = {}) {
  const S = section(page) || SECTIONS[0];
  const st = v[S.id];
  return `<div class="fx-voice" style="--sec:${S.color}">
    ${compact ? '' : `<div class="fx-rack-row fx-presets"><span>Klang</span><div class="fx-chips fx-scroll">${PRESETS.map((p) => `<button class="fx-chip${preset === p.id ? ' on' : ''}" data-vpreset="${p.id}">${esc(p.label)}</button>`).join('')}</div></div>`}
    <div class="fx-path" role="tablist" aria-label="Signalweg">${SECTIONS.map((x) => `<button role="tab" class="fx-sta${x.id === S.id ? ' on' : ''}${sectionActive(v, x.id) ? ' lit' : ''}" data-vsec="${x.id}" style="--sc:${x.color}" aria-selected="${x.id === S.id}"><i></i><b>${x.short}</b><small>${esc(x.label)}</small></button>`).join('')}</div>
    <div class="fx-page">
      <div class="fx-page-h"><div><b>${esc(S.label)}</b><small>${esc(S.desc)}</small></div>
        <button class="lq" data-vdice="${S.id}" aria-label="${esc(S.label)} würfeln" title="Nur diese Station würfeln">${ic('sparkle')}</button>
        <button class="lq" data-vreset="${S.id}" aria-label="${esc(S.label)} zurücksetzen" title="Station zurücksetzen">${ic('revert')}</button></div>
      ${S.id === 'src' ? srcExtra : ''}
      ${(S.o || []).map(([k, label, opts]) => `<div class="fx-rack-row"><span>${esc(label)}</span><div class="fx-chips fx-scroll">${opts.map((o, i) => `<button class="fx-chip${st[k] === i ? ' on' : ''}" data-vopt="${S.id}.${k}" data-oi="${i}">${esc(o)}</button>`).join('')}</div></div>`).join('')}
      <div class="fx-knobs">${S.k.map(([k, label, lo, hi, def, fmt]) => knob({ attr: `data-vk="${S.id}.${k}"`, value: st[k], def, label, lo, hi, fmt: fmt || '', cls: 'vk' })).join('')}</div>
      ${hint(S.id, v)}
    </div>
  </div>`;
}
/** Kleiner Hinweis, wenn eine Einstellung allein nichts bewirkt */
function hint(id, v) {
  if (id === 'filter' && !v.filter.type) return '<p class="fx-hint">Typ „Aus“: nur „Folgen“ und der LFO aus „Mod“ wirken (als Tiefpass).</p>';
  if (id === 'amp' && !v.amp.gate && (v.amp.glen !== 0.6 || v.amp.depth !== 1 || v.amp.swing)) return '<p class="fx-hint">Gate-Länge, -Tiefe und Swing wirken, sobald ein Zerhacker gewählt ist.</p>';
  if (id === 'mod' && !(v.mod.pitch || v.mod.filt || v.mod.amp)) return '<p class="fx-hint">Der LFO wirkt erst, wenn „→ Ton“, „→ Filter“ oder „→ Laut“ aufgedreht ist. „Fahrt“ wirkt immer.</p>';
  if (id === 'raum' && !v.raum.dub) return '<p class="fx-hint">„Dub“ aufdrehen für das Band-Echo – „Rückk.“ über ¾ lässt es eskalieren.</p>';
  return '';
}

/**
 * Klick im Rack auswerten. Gibt null zurück (nicht fürs Rack) oder { v, page, msg } – v ist der neue Klangweg.
 */
export function voiceClick(b, v, page) {
  const d = b.dataset;
  if (d.vsec) return { v, page: d.vsec, nav: true };
  if (d.vopt) { const [s, k] = d.vopt.split('.'); return { v: { ...v, [s]: { ...v[s], [k]: +d.oi } }, page }; }
  if (d.vdice) return { v: { ...v, [d.vdice]: randomSection(d.vdice) }, page, msg: `${section(d.vdice).label} gewürfelt` };
  if (d.vreset) return { v: { ...v, [d.vreset]: sectionDefaults(d.vreset) }, page, msg: `${section(d.vreset).label} zurückgesetzt` };
  if (d.vpreset) { const P = PRESETS.find((x) => x.id === d.vpreset); return { v: applyPreset(v, d.vpreset), page, preset: d.vpreset, msg: `Klang „${P?.label}“` }; }
  return null;
}
/** Drehregler im Rack: Wert setzen (in place) und die LED der Station nachführen → true, wenn es einer war */
export function voiceInput(t, v) {
  if (!t.dataset.vk) return false;
  const [s, k] = t.dataset.vk.split('.');
  v[s][k] = +t.value;
  const led = t.closest('.fx-voice')?.querySelector(`.fx-sta[data-vsec="${s}"]`);
  if (led) led.classList.toggle('lit', sectionActive(v, s));
  return true;
}
/** Kurzbeschreibung der aktiven Stationen (für Karten/Spuren) */
export function voiceSummary(v) {
  return SECTIONS.filter((x) => x.id !== 'src' && sectionActive(v, x.id)).map((x) => x.label).join(' · ');
}
