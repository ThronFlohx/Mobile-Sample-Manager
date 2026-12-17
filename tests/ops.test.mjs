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
console.log('ops tests OK');
