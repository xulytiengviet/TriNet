import { ALPHABET } from './tokens.mjs';

export const CTC_BLANK = ALPHABET.length;
const none = -Infinity;
function logAdd(a, b) {
  if (a === none) return b;
  if (b === none) return a;
  return Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));
}

// Streaming prefix beam search. The acoustic encoder owns the time base.
export function createCtcDecoder({ beamWidth = 8 } = {}) {
  if (!Number.isInteger(beamWidth) || beamWidth < 1 || beamWidth > 128) {
    throw new RangeError('beamWidth must be 1..128.');
  }
  let beam = [{ text: '', blank: 0, label: none, total: 0 }];
  const logp = new Float64Array(CTC_BLANK + 1);
  function push(logits) {
    if (logits?.length !== logp.length) throw new RangeError('Expected 28 CTC logits.');
    let max = none;
    for (const v of logits) {
      if (!Number.isFinite(v) && v !== none) throw new TypeError('Invalid CTC logit.');
      max = Math.max(max, v);
    }
    if (max === none) throw new RangeError('No possible CTC label.');
    let sum = 0;
    for (const v of logits) sum += Math.exp(v - max);
    const normalizer = Math.log(sum);
    for (let i = 0; i < logits.length; i++) logp[i] = (logits[i] - max) - normalizer;
    const next = new Map();
    function add(text, field, score) {
      if (score === none) return;
      let entry = next.get(text);
      if (!entry) {
        entry = { text, blank: none, label: none, total: none };
        next.set(text, entry);
      }
      entry[field] = logAdd(entry[field], score);
    }
    for (const p of beam) {
      add(p.text, 'blank', p.total + logp[CTC_BLANK]);
      const last = p.text.at(-1);
      for (let i = 0; i < CTC_BLANK; i++) {
        if (logp[i] === none) continue;
        const char = ALPHABET[i];
        if (char === last) add(p.text, 'label', p.label + logp[i]);
        add(p.text + char, 'label', (char === last ? p.blank : p.total) + logp[i]);
      }
    }
    const ranked = [...next.values()];
    for (const entry of ranked) entry.total = logAdd(entry.blank, entry.label);
    ranked.sort((a, b) => b.total - a.total || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
    beam = ranked.slice(0, beamWidth);
  }
  return { push, hypotheses: () => beam.map(p => ({ cvss: p.text, logProbability: p.total })) };
}
