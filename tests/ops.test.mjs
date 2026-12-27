import assert from 'node:assert/strict';
import * as O from '../js/ops.js';
const mk = (osc, name) => ({ uid: 'u' + osc, osc, name, category: 17, pcm: new Int16Array(osc), channels: 1, rate: 44100 });
const lib = [mk(501, 'A'), mk(502, 'B'), mk(503, 'C'), mk(505, 'D'), mk(510, 'E')];
const view = (s) => s.map((x) => x.name + x.osc).join(' ');
// Ripple: A nach 503 → B bleibt 502, A 503, C→504 (Lücke) , D 505
assert.equal(view(O.rippleMove(lib, new Set(['u501']), 503)), 'B502 A503 C504 D505 E510');
// Ripple mehrere: D,E nach 501
assert.equal(view(O.rippleMove(lib, new Set(['u505', 'u510']), 501)), 'D501 E502 A503 B504 C505');
// Swap
assert.equal(view(O.swapMove(lib, new Set(['u501']), 505)), 'D501 B502 C503 A505 E510');
// Reorder: E vor B
assert.equal(view(O.reorderTo(lib, new Set(['u510']), 'u502')), 'A501 E502 B503 C505 D510');
// Reorder: A hinter D
assert.equal(view(O.reorderTo(lib, new Set(['u501']), 'u505', true)), 'B501 C502 D503 A505 E510');
// shift
assert.equal(view(O.shiftSelection(lib, new Set(['u503']), -1)), 'A501 C502 B503 D505 E510');
assert.equal(view(O.shiftSelection(lib, new Set(['u501', 'u502']), 1)), 'C501 A502 B503 D505 E510');
// sort desc + compact
assert.equal(view(O.sortSamples(lib, new Set(lib.map((s) => s.uid)), 'nameDesc', true)), 'E501 D502 C503 B504 A505');
// rename
const r = O.renameMany(lib, new Set(['u502', 'u501', 'u510']), 'Snare');
assert.equal(r.map((s) => s.name).join(','), 'Snare 1,Snare 2,C,D,Snare 3');
assert.deepEqual(O.batchNames('VeryLongSnareNameXYZ', 12, 1), Array.from({ length: 12 }, (_, i) => (i < 9 ? 'VeryLongSnareN ' : 'VeryLongSnare ') + (i + 1)));
// free slots
assert.deepEqual(O.freeSlots(lib, 501, 3), [504, 506, 507]);
assert.deepEqual(O.freeSlots([], 420, 3), [420, 421, 501]);
assert.equal(O.rippleMove([mk(421, 'X'), mk(501, 'Y')], new Set(['u501']), 421).map((s) => s.osc).join(), '421,501');
// Intelligent einfügen: Platz nach vorn UND hinten, möglichst wenig Bewegung
const lib2 = [mk(597, 'P'), mk(600, 'Q'), mk(601, 'R'), mk(602, 'S'), mk(603, 'T'), mk(610, 'U'), mk(700, 'X'), mk(701, 'Y'), mk(702, 'Z')];
const sm = O.smartMove(lib2, new Set(['u700', 'u701', 'u702']), 600);
assert.equal(view(sm), 'P597 Q598 R599 X600 Y601 Z602 S603 T604 U610');
assert.equal(O.slotChanges(lib2, sm).length, 7);
// Hinten kein Platz (Ende 999) → weicht nach vorn aus
const lib3 = [mk(990, 'X'), mk(997, 'A'), mk(998, 'B'), mk(999, 'C')];
assert.equal(view(O.smartMove(lib3, new Set(['u990']), 998)), 'A996 B997 X998 C999');
// Ziel frei → nichts anderes bewegt sich
assert.equal(view(O.smartMove(lib, new Set(['u501']), 520)), 'B502 C503 D505 E510 A520');
// Über die Bereichsgrenze 421 | 501
const lib4 = [mk(420, 'K'), mk(421, 'L'), mk(501, 'M'), mk(600, 'N')];
assert.equal(view(O.smartMove(lib4, new Set(['u600']), 421)), 'K420 N421 L501 M502');
assert.equal(O.prevUserSlot(501), 421);
// Freier Block am Stück
const fb = [mk(501, 'A'), mk(503, 'B'), mk(506, 'C')];
assert.equal(O.freeBlock(fb, 501, 1), 502);
assert.equal(O.freeBlock(fb, 501, 2), 504);
assert.equal(O.freeBlock(fb, 501, 3), 507);
assert.equal(O.freeBlock(fb, 505, 1), 505);
assert.equal(O.freeBlock([], 420, 3), 501, 'nicht über die Bereichsgrenze 421 | 501');
assert.equal(O.freeBlock([], 998, 3), null);
console.log('ops tests OK');
