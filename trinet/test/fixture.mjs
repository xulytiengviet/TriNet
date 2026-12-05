// Public test double for the adapter contract. The integration suite uses the licensed file.
const words = new Map([
  ['toiy', ['tôi']], ['iwy', ['yêu']], ['tizb', ['tiếng', 'tyếng']], ['vidf', ['việt', 'vyệt']],
  ['mil', ['mì', 'mỳ']], ['bat', ['bát']], ['goij', ['gói']], ['mof', ['mộ', 'moap']],
  ['hoal', ['hòa', 'hoà']], ['foo', ['phơ']], ['a', ['a']], ['b', ['b']]
]);
const codes = new Map([...words].flatMap(([code, candidates]) => candidates.map(w => [w, code])));
function matchCase(input, output) {
  if (input === input.toUpperCase()) return output.toUpperCase();
  return input[0] === input[0].toUpperCase() ? output[0].toUpperCase() + output.slice(1) : output;
}
export function fixture() {
  const calls = { convert: 0, test: 0 };
  return {
    VERSION: '5.0.0-audit-safe', calls,
    selfTest() { ++calls.test; return { ok: true }; },
    audit() { return { fixture: true }; },
    convert(input, source) {
      ++calls.convert;
      const lower = input.toLowerCase();
      const code = source === 'cqn' ? codes.get(lower) ?? lower : lower;
      const cqn = source === 'cqn' ? input : matchCase(input, words.get(code)?.[0] ?? lower);
      return { cqn, cvn: matchCase(input, code), cvss: matchCase(input, code) };
    },
    inspectWord(input) {
      const list = words.get(input.toLowerCase());
      const candidates = (list ?? [input]).map(w => matchCase(input, w));
      return { selected: candidates[0], candidates, sources: list ? ['fixture'] : [],
        critical: input.toLowerCase() === 'mof' };
    }
  };
}
