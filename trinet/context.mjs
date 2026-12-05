function* runs(spans) {
  let run = [];
  for (const span of spans) {
    if (span.kind === 'syllable') run.push(span);
    else if (!/^[ \t\u00a0]+$/u.test(span.raw) && run.length) {
      yield run;
      run = [];
    }
  }
  if (run.length) yield run;
}

const pairKey = (left, right) => left + ' ' + right;
const increment = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

export async function trainContext(core, lines) {
  const words = new Map(), pairs = new Map();
  for await (const text of lines) {
    for (const run of runs(core.analyze(text).spans)) {
      let previous;
      for (const span of run) {
        const word = span.cqn.toLowerCase();
        increment(words, word);
        if (previous) increment(pairs, pairKey(previous, word));
        previous = word;
      }
    }
  }
  return { schema: 'trinet.context/1', words: [...words], pairs: [...pairs] };
}

export function loadContext(data) {
  if (data?.schema !== 'trinet.context/1') throw new Error('Unsupported context model.');
  function counts(entries, pattern) {
    if (!Array.isArray(entries)) throw new TypeError('Expected count table.');
    const map = new Map();
    for (const row of entries) {
      if (!Array.isArray(row) || row.length !== 2) throw new TypeError('Invalid count row.');
      const [key, count] = row;
      if (typeof key !== 'string' || !pattern.test(key) || !Number.isSafeInteger(count) ||
          count < 1 || map.has(key)) throw new Error('Invalid or duplicate count.');
      map.set(key, Math.log1p(count));
    }
    return map;
  }
  const words = counts(data.words, /^\p{L}+$/u);
  const pairs = counts(data.pairs, /^\p{L}+ \p{L}+$/u);
  return {
    emission: word => words.get(word) ?? 0,
    transition: (left, right) => 2 * (pairs.get(pairKey(left, right)) ?? 0)
  };
}

function better(candidate, current) {
  return !current || candidate.score > current.score ||
    (candidate.score === current.score && candidate.changes < current.changes);
}

// Viterbi over the converter's candidates. Ties favor canonical spellings.
export function applyContext(spans, model, toneOf) {
  for (const run of runs(spans)) {
    if (!run.some(span => span.candidates.length > 1)) continue;
    let states = [{ word: null, score: 0, changes: 0, back: null }];
    for (const span of run) {
      const choices = [span.canonicalCqn, ...span.candidates.filter(c => c !== span.canonicalCqn)];
      states = choices.map(spelling => {
        const word = spelling.toLowerCase();
        const emission = model.emission(word);
        let best;
        for (const back of states) {
          const score = back.score + emission + (back.word ? model.transition(back.word, word) : 0);
          const candidate = { spelling, word, score, changes: back.changes + Number(spelling !== span.canonicalCqn), back };
          if (better(candidate, best)) best = candidate;
        }
        return best;
      });
    }
    let path = states.reduce((best, s) => better(s, best) ? s : best);
    for (let i = run.length - 1; i >= 0; i--, path = path.back) {
      run[i].cqn = path.spelling;
      run[i].tone = toneOf(path.spelling);
    }
  }
}
