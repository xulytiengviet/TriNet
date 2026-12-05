import { applyContext } from './context.mjs';

export const ORACLE_SHA256 = '8137cdf0949444f5e7cec215befc9391d768701c9dafc5f93adcf3d0e58ba708';

const lexical = /https?:\/\/[^\s<>"“”]+|www\.[^\s<>"“”]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+|[A-Za-z0-9_]*[0-9_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*|[\p{L}\p{M}\p{N}_]+/giu;
const tones = new Map([['\u0300', 'huyền'], ['\u0301', 'sắc'], ['\u0309', 'hỏi'],
  ['\u0303', 'ngã'], ['\u0323', 'nặng']]);

export function writtenTone(word) {
  const marks = Array.from(word.normalize('NFD')).filter(ch => tones.has(ch));
  if (marks.length > 1) return null;
  return marks.length ? tones.get(marks[0]) : 'ngang';
}

// Both the full converter and the read-only B27 index use these UTF-16 boundaries.
export function segment(original, source, lookup, protectedWords = new Set()) {
  if (typeof original !== 'string' || !original.isWellFormed()) throw new TypeError('Expected Unicode text.');
  if (!['cqn', 'cvn', 'cvss'].includes(source)) throw new RangeError('Expected cqn, cvn or cvss.');
  const spans = [];
  let offset = 0;
  function append(kind, raw, detail) {
    spans.push({ kind, start: offset, end: offset + raw.length, raw, ...detail });
    offset += raw.length;
  }
  for (const { 0: raw, index } of original.matchAll(lexical)) {
    if (offset < index) append('separator', original.slice(offset, index));
    const word = raw.normalize('NFC');
    const lower = word.toLowerCase();
    const mixed = word !== lower && word !== word.toUpperCase() &&
      word !== lower[0].toUpperCase() + lower.slice(1);
    const protectedWord = protectedWords.has(word) || !/^\p{L}+$/u.test(word) || mixed ||
      (source === 'cqn' && /^[A-Z]{2,}$/.test(word));
    const entry = !protectedWord && word.length <= 64 ? lookup(word, source) : null;
    if (entry) append('syllable', raw, entry);
    else append('literal', raw, { reason: protectedWord ? 'protected' : 'unresolved' });
  }
  if (offset < original.length) append('separator', original.slice(offset));
  return spans;
}

export function createCore(converter, { cacheSize = 4096, protectedTerms = [] } = {}) {
  if (converter?.VERSION !== '5.0.0-audit-safe' || !converter.selfTest().ok) {
    throw new Error('A self-tested CVNSS4.0 5.0.0-audit-safe converter is required.');
  }
  if (!Number.isSafeInteger(cacheSize) || cacheSize < 0) throw new RangeError('Invalid cacheSize.');
  const protectedWords = new Set(Array.from(protectedTerms, w => w.normalize('NFC')));
  const cache = new Map();

  function lookup(word, source) {
    const key = source + ':' + word;
    if (cache.has(key)) {
      const result = cache.get(key);
      cache.delete(key);
      cache.set(key, result);
      return result;
    }
    const converted = converter.convert(word, source);
    const fromCqn = source === 'cqn';
    const code = fromCqn ? converted.cvss : word;
    let result = null;
    if (/^[a-z]+$/i.test(code)) {
      const info = converter.inspectWord(code, fromCqn ? 'cvss' : source);
      // Unknown rimes can also yield a fallback spelling in the converter.
      const known = info.sources.length && (!fromCqn || /[^\x00-\x7f]/.test(word)
        || info.candidates.includes(word));
      if (known) {
        result = Object.freeze({
          ...converted, canonicalCqn: info.selected,
          candidates: Object.freeze([...info.candidates]), critical: info.critical,
          tone: writtenTone(converted.cqn)
        });
      }
    }
    if (cacheSize > 0) {
      if (cache.size >= cacheSize) cache.delete(cache.keys().next().value);
      cache.set(key, result);
    }
    return result;
  }

  function analyze(original, { source = 'cqn', context } = {}) {
    const spans = segment(original, source, lookup, protectedWords);
    if (context && source !== 'cqn') applyContext(spans, context, writtenTone);
    const render = field => spans.map(span => span[field] ?? span.raw).join('');
    return {
      schema: 'trinet.ir/1', converter: converter.VERSION, source, original,
      cqn: render('cqn'), cvn: render('cvn'), cvss: render('cvss'), spans
    };
  }

  function decodeSyllable(code) {
    return /^[a-z]+$/.test(code) && code.length <= 64 ? lookup(code, 'cvss')?.cqn ?? null : null;
  }
  return Object.freeze({ analyze, decodeSyllable, audit: () => converter.audit() });
}
