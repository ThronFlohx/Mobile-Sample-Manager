// pitch.js — Speicher sparen durch Hochpitchen + Speicher-Prüfung.
//
// Idee: Ein Sample wird um n Halbtöne höher (und damit schneller/kürzer) gespeichert.
// Auf der Electribe stellt man den Pitch des Parts anschließend um n·4 Schritte nach
// unten (48 Schritte = 12 Halbtöne = 1 Oktave) und hört wieder das Original –
// das Sample belegt aber nur 1/2^(n/12) des Speichers.
import * as E from './e2s.js';
import { int16ToFloatChannels, floatChannelsToInt16, resample } from './dsp.js';

/** Angebotene Stufen: Halbtöne hoch → Pitch-Wert am Electribe */
export const PITCH_STEPS = [
  { semis: 12, e2: -48, label: '1 Oktave' },
  { semis: 7, e2: -28, label: 'Quinte' },
  { semis: 5, e2: -20, label: 'Quarte' },
];
export const STEPS_PER_SEMI = 4;
export const e2PitchFor = (semis) => -Math.round(semis * STEPS_PER_SEMI);
export const factorFor = (semis) => Math.pow(2, semis / 12);

/** Erwartete Größe nach dem Hochpitchen */
export function pitchedBytes(bytes, semis, channels = 1) {
  const frames = Math.round(bytes / (2 * channels) / factorFor(semis));
  return Math.max(1, frames) * 2 * channels;
}

/** Name mit Hinweis-Suffix „ -48“ versehen (passend auf 16 Zeichen gekürzt). */
export function suffixName(name, semis) {
  const suf = String(e2PitchFor(semis));
  const base = E.sanitizeName(name || 'Sample').replace(/\s*-(\d{1,2})$/, '').trim();
  const room = E.NAME_MAX - suf.length - 1;
  return E.sanitizeName(base.slice(0, Math.max(1, room)).trimEnd() + ' ' + suf);
}

/** Bereits hochgepitcht? (aus der Sitzung oder anhand des Namens-Suffixes) */
export function pitchSemisOf(s) {
  if (s.pitchSemis) return s.pitchSemis;
  const m = /\s-(\d{1,2})$/.exec(s.name || '');
  if (m) { const steps = +m[1]; if (steps > 0 && steps <= 63 && steps % 4 === 0) return steps / STEPS_PER_SEMI; }
  return 0;
}

/** Rohes Int16-PCM um `semis` Halbtöne hochpitchen (= schneller abspielen, mit Anti-Aliasing). */
export function pitchPcm(pcm, channels, rate, semis) {
  const f = factorFor(semis);
  const chs = int16ToFloatChannels(pcm, channels);
  // Wir tun so, als wäre die Aufnahme mit rate·f entstanden, und resamplen auf rate:
  // Länge wird 1/f, Tonhöhe beim Abspielen mit `rate` steigt um f. Tiefpass gegen Aliasing inklusive.
  return floatChannelsToInt16(resample(chs, rate * f, rate));
}

/** Sample hochpitchen; Marker/Slices werden mitskaliert. */
export function pitchUpSample(s, semis, { suffix = true } = {}) {
  const pcm = pitchPcm(s.pcm, s.channels, s.rate, semis);
  const n = E.withScaledPcm(s, pcm);
  n.pitchSemis = (s.pitchSemis || 0) + semis;
  if (suffix) n.name = suffixName(s.name, n.pitchSemis);
  return n;
}

// ---------------------------------------------------------------- Speicher-Prüfung
/** Freie Bytes, wenn die Slots `replacedOscs` vorher geleert werden. */
export function freeBytes(samples, replacedOscs = []) {
  const rep = new Set(replacedOscs);
  const used = E.totalBytes(samples.filter((s) => !rep.has(s.osc)));
  return E.MAX_DATA_SIZE - used;
}

/** Passt die Menge neuer Samples (auf ihre Slots, die ggf. ersetzt werden) in den Speicher? */
export function fitCheck(samples, newSamples) {
  const need = E.totalBytes(newSamples);
  const free = freeBytes(samples, newSamples.map((s) => s.osc));
  return { ok: need <= free, need, free };
}

export const fmtSec1 = (s) => (Math.max(0, s)).toFixed(1).replace('.', ',') + ' s';

/** HTML für die Fehlermeldung „Sample ist zu groß für den Speicher“ */
export function tooBigHtml({ need, free, names = [], esc = (x) => x, hintPitch = true }) {
  const list = names.length ? `<div class="preview-list" style="margin:10px 0">${names.slice(0, 20).map((n) => `<div><span>${esc(n.name)}</span><span class="dim">${fmtSec1(E.bytesToSec(n.bytes))}</span></div>`).join('')}${names.length > 20 ? '<div class="dim">…</div>' : ''}</div>` : '';
  const half = E.bytesToSec(need) / 2;
  return `<p>Benötigt <b>${fmtSec1(E.bytesToSec(need))}</b>, frei sind nur noch <b>${fmtSec1(E.bytesToSec(free))}</b> (max. ${Math.floor(E.MAX_SECONDS)} s).</p>${list}
    <p class="muted small">Tipps: ${hintPitch ? `„Speicher sparen“ (1 Oktave höher, am Electribe Pitch −48) halbiert die Länge – ${fmtSec1(half)} statt ${fmtSec1(E.bytesToSec(need))}. ` : ''}${hintPitch ? 'Oder a' : 'A'}ndere Samples löschen bzw. mit „Optimieren“ / „Stille kürzen“ verkleinern.</p>`;
}

/** <select>-Optionen für „Speicher sparen“ */
export function pitchSelectHtml(id, selected = 0) {
  const opt = (v, t) => `<option value="${v}"${v === selected ? ' selected' : ''}>${t}</option>`;
  return `<select id="${id}">${opt(0, 'Aus – Originaltonhöhe')}${PITCH_STEPS.map((p) => opt(p.semis, `+${p.semis} HT · am Electribe Pitch ${p.e2} · spart ${Math.round((1 - 1 / factorFor(p.semis)) * 100)} %`)).join('')}</select>`;
}
