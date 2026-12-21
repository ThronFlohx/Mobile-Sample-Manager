import assert from 'node:assert/strict';
import * as PT from '../js/pattern.js';
import * as O from '../js/ops.js';

const mk = (osc, name, pcm = new Int16Array([osc, 1, 2])) => ({ uid: 'u' + osc, osc, name, pcm, channels: 1, rate: 48000 });
const setRef = (u8, base, part, val) => { const o = base + PT.PARTS_OFFSET + part * PT.PART_SIZE + PT.OSC_OFFSET; u8[o] = val & 0xff; u8[o + 1] = val >> 8; };
const getRef = (u8, base, part) => { const o = base + PT.PARTS_OFFSET + part * PT.PART_SIZE + PT.OSC_OFFSET; return u8[o] | (u8[o + 1] << 8); };

// ---- Bank: 0-basierte Werte (OSC − 1)
const bank = new Uint8Array(PT.BANK_HEADER + PT.BANK_COUNT * PT.RAW_SIZE);
const b0 = PT.BANK_HEADER, b1 = PT.BANK_HEADER + PT.RAW_SIZE;
'Groove'.split('').forEach((c, i) => { bank[b0 + 0x10 + i] = c.charCodeAt(0); });
setRef(bank, b0, 0, 500); // → OSC 501
setRef(bank, b0, 1, 501); // → OSC 502
setRef(bank, b0, 2, 4);   // Preset-Welle (OSC 5)
setRef(bank, b1, 3, 502); // → OSC 503
const samples = [mk(501, 'Kick'), mk(502, 'Snare'), mk(503, 'Hat'), mk(510, 'Unused')];

const pat = PT.parsePatternFile(bank.buffer, 'test.e2sallpat');
assert.equal(pat.kind, 'bank');
assert.equal(pat.count, 250);
assert.equal(pat.names[0], 'Groove');
assert.equal(pat.refs.length, 250 * 16);

// Zuordnung wird erkannt (0-basiert → offset 1)
const d = PT.detectOffset(pat, samples);
assert.equal(d.offset, 1);
assert.equal(d.hits, 3);
assert.equal(d.misses, 0);

const links = PT.linkRefs(pat, 1, samples);
assert.equal(links[501], 'u501');
assert.equal(links[503], 'u503');
assert.equal(links[5], undefined);

// Samples verschieben: Kick 501 → 600, Hat 503 → 501, Snare gelöscht
const moved = [{ ...samples[0], osc: 600 }, { ...samples[2], osc: 501 }, samples[3]];
const out = PT.buildPatternFile(pat, 1, links, moved);
assert.equal(getRef(out.bytes, b0, 0), 599); // Kick folgt nach 600
assert.equal(getRef(out.bytes, b0, 1), 501); // Snare gelöscht → bleibt, zählt als verwaist
assert.equal(getRef(out.bytes, b0, 2), 4);   // Preset unverändert
assert.equal(getRef(out.bytes, b1, 3), 500); // Hat folgt nach 501
assert.equal(out.changed, 2);
assert.equal(out.missing, 1);
assert.equal(bank[b0 + PT.PARTS_OFFSET + PT.OSC_OFFSET] | (bank[b0 + PT.PARTS_OFFSET + PT.OSC_OFFSET + 1] << 8), 500, 'Original bleibt unverändert');

// Statistik
const st = PT.patternStats(pat, 1, links, moved);
assert.equal(st.missing, 1);
assert.equal(st.changed, 2);
assert.ok(st.uses.has('u501') && st.uses.has('u503'));
assert.ok(!st.uses.has('u510'));
assert.deepEqual([...st.uses.get('u503')], [1]);

// Duplikat umleiten: Snare (u502) → Kick (u501)
const rl = PT.relink(links, ['u502'], 'u501');
assert.equal(rl[502], 'u501');
const out2 = PT.buildPatternFile(pat, 1, rl, moved);
assert.equal(getRef(out2.bytes, b0, 1), 599);
assert.equal(out2.missing, 0);

// ---- Speicher halbieren: Parts auf Pitch 0 → −48, eigener Pitch bleibt
const pitchAt = (base, part) => base + PT.PARTS_OFFSET + part * PT.PART_SIZE + PT.PITCH_OFFSET;
const pb = bank.slice();
setRef(pb, b1, 5, 500); pb[pitchAt(b1, 5)] = 0xea;  // Kick mit Pitch −22
setRef(pb, b1, 6, 500);                              // Kick mit Pitch 0
const pp = PT.parsePatternFile(pb, 'p.e2sallpat');
assert.equal(pp.refs[16 + 5].pitch, -22);
const pl = PT.linkRefs(pp, 1, samples);
const sel = PT.partsByPitch(pp, 1, pl, samples, new Set(['u501']));
assert.deepEqual(sel.zero.map((r) => [r.p, r.part]), [[0, 0], [1, 6]]);
assert.deepEqual(sel.own.map((r) => [r.p, r.part]), [[1, 5]]);
assert.equal(sel.patterns, 2);
const pm = PT.withPitch({}, sel.zero, -48);
const po = PT.buildPatternFile(pp, 1, pl, moved, pm);  // Kick liegt inzwischen auf 600
assert.equal(po.pitched, 2);
assert.equal(po.bytes[pitchAt(b0, 0)], 0xd0);
assert.equal(po.bytes[pitchAt(b1, 6)], 0xd0);
assert.equal(po.bytes[pitchAt(b1, 5)], 0xea, 'eigener Pitch bleibt');
assert.equal(po.bytes[pitchAt(b0, 1)], 0, 'anderes Sample bleibt');
assert.equal(getRef(po.bytes, b0, 0), 599);
assert.equal(pp.bytes[pitchAt(b0, 0)], 0, 'Original bleibt unverändert');
assert.equal(PT.partsByPitch(pp, 1, pl, samples, new Set(['u501']), pm).zero.length, 0, 'nicht doppelt');
assert.equal(PT.buildPatternFile(pp, 1, pl, samples.slice(1), pm).pitched, 0, 'gelöschtes Sample: Pitch bleibt');
// gespeichert und neu geladen: −48 steht in der Datei
assert.equal(PT.parsePatternFile(po.bytes).refs[0].pitch, -48);

// ---- Einzelpattern (mit KORG-Header), 1-basierte Werte werden erkannt
const single = new Uint8Array(PT.WRAP_HEADER + PT.RAW_SIZE);
setRef(single, PT.WRAP_HEADER, 0, 501);
setRef(single, PT.WRAP_HEADER, 5, 503);
const sp = PT.parsePatternFile(single, 'x.e2pat');
assert.equal(sp.kind, 'single');
assert.equal(sp.count, 1);
assert.equal(PT.detectOffset(sp, [mk(501, 'a'), mk(503, 'b')]).offset, 0);
// roh
assert.equal(PT.parsePatternFile(new Uint8Array(PT.RAW_SIZE)).kind, 'single');
assert.throws(() => PT.parsePatternFile(new Uint8Array(1234)), /Unbekanntes Pattern-Format/);

// ---- Duplikate
const a = new Int16Array([5, 6, 7, 8, 0, 0]);
const dups = [mk(501, 'A', a), mk(502, 'B', new Int16Array([5, 6, 7, 8])), mk(503, 'C', a.slice()), mk(504, 'D', new Int16Array([1, 2]))];
assert.deepEqual(O.findDuplicates(dups).map((g) => g.map((s) => s.osc)), [[501, 503]]);
const trimEnd = (s) => { let n = s.pcm.length; while (n > 0 && s.pcm[n - 1] === 0) n--; return n; };
assert.deepEqual(O.findDuplicates(dups, trimEnd).map((g) => g.map((s) => s.osc)), [[501, 502, 503]]);
assert.deepEqual(O.findDuplicates([mk(501, 'A'), mk(502, 'B')]), []);
console.log('pattern tests ok');
