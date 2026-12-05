import test from 'node:test';
import assert from 'node:assert/strict';
import { createCtcDecoder, CTC_BLANK } from '../ctc.mjs';
const frame = () => new Float64Array(28).fill(-Infinity);
function certain(label) {
  const f = frame();
  f[label] = 0;
  return f;
}

test('streaming CTC collapses repeats, retains repeats across blank, emits spaces', () => {
  const decoder = createCtcDecoder();
  for (const l of [0, 0, CTC_BLANK]) decoder.push(certain(l));
  assert.equal(decoder.hypotheses()[0].cvss, 'a');
  for (const l of [0, 26, 26, 1]) decoder.push(certain(l));
  assert.deepEqual(decoder.hypotheses(), [{ cvss: 'aa b', logProbability: 0 }]);
});

test('prefix probabilities agree with exhaustive alignment enumeration', () => {
  const logits = [[0.3, 0.2, 0.5], [0.4, 0.4, 0.2], [0.6, 0.1, 0.3], [0.3, 0.6, 0.1]];
  const decoder = createCtcDecoder({ beamWidth: 128 });
  let paths = [{ prefix: '', last: 2, probability: 1 }];
  for (const p of logits) {
    const row = frame();
    [0, 1, CTC_BLANK].forEach((label, i) => { row[label] = 1000 + Math.log(p[i]); });
    decoder.push(row);
    paths = paths.flatMap(prev => p.map((value, i) => ({
      prefix: prev.prefix + (i < 2 && i !== prev.last ? 'ab'[i] : ''),
      last: i, probability: prev.probability * value
    })));
  }
  const expected = new Map();
  for (const p of paths) expected.set(p.prefix, (expected.get(p.prefix) ?? 0) + p.probability);
  assert.equal(decoder.hypotheses().length, expected.size);
  for (const h of decoder.hypotheses()) assert.ok(Math.abs(Math.exp(h.logProbability) - expected.get(h.cvss)) < 1e-12);
});

test('invalid CTC frames leave the decoder usable', () => {
  assert.throws(() => createCtcDecoder({ beamWidth: 0 }));
  const decoder = createCtcDecoder();
  for (const row of [[], frame(), Array(28).fill(null), Array(28).fill(NaN), Array(28).fill(Infinity)]) {
    assert.throws(() => decoder.push(row));
  }
  decoder.push(certain(0));
  assert.equal(decoder.hypotheses()[0].cvss, 'a');
});
