import { createCore, ORACLE_SHA256, segment, writtenTone } from '../trinet/core.mjs';

const revision = '41c727e6f26df0cf50de259ace1e0553fe2646f5';
const base = 'https://raw.githubusercontent.com/xulytiengviet/B27-G2P/' + revision + '/data/';
export const dataDigests = {
  'registry-v1.tsv': 'ef9b4539bcb4a669a5a7c530757f45d6adc064b15ac659761e99aa4f737f1ae4',
  'ambiguity.jsonl': '26cfdb313b7405086035a84944ea005463ae5dbbde526d0fc581ef9132ec5ed8'
};

async function verify(bytes, expected) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== expected) throw new Error('SHA-256 không khớp. Tệp chưa được nạp.');
}

export async function loadConverter(file) {
  if (file.size > 100_000) throw new Error('Tệp quá lớn. Hãy chọn bản Audit-Safe 5.0 gốc.');
  const bytes = await file.arrayBuffer();
  await verify(bytes, ORACLE_SHA256);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try {
    await import(url);
    return createCore(globalThis.CVNSSConverter);
  } finally {
    delete globalThis.CVNSSConverter;
    URL.revokeObjectURL(url);
  }
}

export async function fetchRegistry() {
  async function download(name) {
    const res = await fetch(base + name, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(16_000)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const bytes = await res.arrayBuffer();
    await verify(bytes, dataDigests[name]);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  return parseRegistry(...await Promise.all(Object.keys(dataDigests).map(download)));
}

export function parseRegistry(tsv, jsonl) {
  const choices = new Map();
  for (const line of jsonl.trim().split('\n')) {
    const [code, , critical, forms] = JSON.parse(line);
    choices.set(code, { critical, candidates: Object.keys(forms) });
  }
  const rows = tsv.trimEnd().split('\n').slice(1).map(line => {
    const [code, cqn, , status, evidence, phone] = line.split('\t');
    return { code, cqn, status, evidence, phone, ...choices.get(code) };
  });
  if (rows.length !== 19440 || choices.size !== 1303) throw new Error('Bảng B27-G2P thiếu dòng.');
  return makeIndex(rows, revision);
}

function copyCase(word, target) {
  if (word === word.toLowerCase()) return target;
  if (word.length > 1 && word === word.toUpperCase()) return target.toUpperCase();
  return target[0].toUpperCase() + target.slice(1);
}

// Match B27-G2P encodeDefault: prefer the exact code, then ASCII order.
// Only fall back to a non-default spelling when it identifies a unique code.
function makeIndex(rows, version) {
  const byCode = new Map(), byWord = new Map(), alternatives = new Map();
  for (const row of rows) {
    row.candidates ??= [row.cqn];
    byCode.set(row.code, row);
    if (!byWord.has(row.cqn) || row.status === 'exact') byWord.set(row.cqn, row);
    for (const word of row.candidates) {
      if (word !== row.cqn) alternatives.set(word, alternatives.has(word) ? null : row);
    }
  }

  function lookup(word, source) {
    const key = word.toLowerCase();
    const row = source === 'cvss' ? byCode.get(key) : byWord.get(key) ?? alternatives.get(key);
    if (!row) return null;
    const canonicalCqn = copyCase(word, row.cqn);
    const cqn = source === 'cqn' ? word : canonicalCqn;
    return {
      cqn, cvss: copyCase(word, row.code), canonicalCqn,
      candidates: row.candidates.map(w => copyCase(word, w)),
      critical: row.critical ?? false, tone: writtenTone(cqn), codecStatus: row.status
    };
  }

  return {
    analyze(original, { source = 'cqn' } = {}) {
      if (source === 'cvn') throw new Error('Cần bộ chuyển đổi để xử lý CVN.');
      const spans = segment(original, source, lookup);
      const render = field => spans.map(s => s[field] ?? s.raw).join('');
      return {
        schema: 'trinet.registry/1', registry: version, source, original,
        cqn: render('cqn'), cvss: render('cvss'), spans
      };
    },
    decodeSyllable: code => byCode.get(code)?.cqn ?? null,
    reading(span) {
      const row = byCode.get(span.cvss.toLowerCase());
      if (!row || !row.evidence) return { phone: null, evidence: 'missing' };
      if (row.cqn !== span.cqn.toLowerCase()) return { phone: null, evidence: 'spelling_mismatch' };
      return { evidence: row.evidence, phone: row.phone || null };
    }
  };
}

export const examples = [
  'Tôi yêu tiếng Việt.',
  'ma mà má mả mã mạ',
  'mì mỳ, hề mộ võ',
  'Bến Tre · OpenAI 2026 👋'
];

// Small set of worked examples for first paint and unavailable networks.
export function sampleIndex() {
  const pairs = [
    ['toiy', 'tôi'], ['iwy', 'yêu'], ['tizb', 'tiếng', 'tyếng'], ['vidf', 'việt', 'vyệt'],
    ['ma', 'ma'], ['mal', 'mà'], ['maj', 'má'], ['maz', 'mả'], ['mas', 'mã'], ['mar', 'mạ'],
    ['mil', 'mì', 'mỳ'], ['hed', 'hề', 'hoet'], ['mof', 'mộ', 'moap'], ['vos', 'võ', 'voac'],
    ['benb', 'bến'], ['tre', 'tre']
  ];
  return makeIndex(pairs.map(([code, ...candidates]) => ({
    code, cqn: candidates[0], candidates, critical: ['hed', 'mof', 'vos'].includes(code)
  })), 'samples');
}
