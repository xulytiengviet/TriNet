export const ALPHABET = 'abcdefghijklmnopqrstuvwxyz ';
export const BOS = 283, EOS = 284, PAD = 285;
const BYTE_OFFSET = 27;
const utf8 = new TextEncoder();
const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function toTrits(id) {
  if (!Number.isInteger(id) || id < 0 || id >= 27) throw new RangeError('Expected a core symbol ID.');
  return [Math.floor(id / 9) - 1, Math.floor(id / 3) % 3 - 1, id % 3 - 1];
}

export function fromTrits(trits) {
  if (trits.length !== 3 || !Array.from(trits).every(t => t === -1 || t === 0 || t === 1)) {
    throw new RangeError('Expected three balanced trits.');
  }
  return 13 + 9 * trits[0] + 3 * trits[1] + trits[2];
}

export function encodeTokens(core, text) {
  const ids = [BOS];
  for (const span of core.analyze(text).spans) {
    if (span.kind === 'syllable' && /^[a-z]+$/.test(span.cvss) && span.raw === span.canonicalCqn) {
      for (const char of span.cvss) ids.push(ALPHABET.indexOf(char));
    } else {
      for (const byte of utf8.encode(span.raw)) ids.push(byte === 32 ? 26 : byte + BYTE_OFFSET);
    }
  }
  ids.push(EOS);
  return ids;
}

export function decodeTokens(core, ids) {
  if (ids[0] !== BOS) throw new Error('Missing BOS.');
  let code = '', bytes = [], ended = false;
  const parts = [];
  function flushCode() {
    if (!code) return;
    const word = core.decodeSyllable(code);
    if (word === null) throw new Error('Unknown generated CVSS syllable: ' + code);
    parts.push(word);
    code = '';
  }
  function flushBytes() {
    if (!bytes.length) return;
    parts.push(strictUtf8.decode(Uint8Array.from(bytes)));
    bytes = [];
  }
  for (let i = 1; i < ids.length; ++i) {
    const id = ids[i];
    if (!Number.isInteger(id) || id < 0 || id > PAD) throw new RangeError('Invalid token ID.');
    if (ended) {
      if (id !== PAD) throw new Error('Only PAD is valid after EOS.');
    } else if (id < 26) {
      flushBytes();
      code += ALPHABET[id];
    } else if (id >= BYTE_OFFSET && id < BOS) {
      flushCode();
      bytes.push(id - BYTE_OFFSET);
    } else {
      flushCode();
      flushBytes();
      if (id === 26) parts.push(' ');
      else if (id === EOS) ended = true;
      else throw new Error('Unexpected control token.');
    }
  }
  if (!ended) throw new Error('Missing EOS.');
  return parts.join('');
}
