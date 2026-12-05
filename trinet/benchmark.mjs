import { readFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { loadCore } from './oracle.mjs';

const path = process.argv[2];
const repeats = Number(process.argv[3] ?? 100);
if (!Number.isSafeInteger(repeats) || repeats < 1) throw new Error('Expected a positive repeat count.');
const docs = path ? (await readFile(path, 'utf8')).split(/\r?\n/u).filter(Boolean) : [
  'Tôi yêu tiếng Việt. Bến Tre, kỹ thuật và ngôn ngữ.',
  'Một bát mì, một gói mỳ. OpenAI và ESP32-S3.',
  'Sông Hàm Luông chảy qua Bến Tre. Anh ấy nói tiếng Việt.'
];
if (!docs.length) throw new Error('Empty workload.');
const cores = await Promise.all([loadCore(undefined, { cacheSize: 0 }), loadCore()]);
for (const doc of docs) assert.deepEqual(cores[0].analyze(doc), cores[1].analyze(doc));
const samples = [[], []];
for (let i = 0; i < repeats; i++) {
  for (const index of [i % 2, 1 - i % 2]) {
    const start = performance.now();
    for (const doc of docs) cores[index].analyze(doc);
    samples[index].push(performance.now() - start);
  }
}
function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
  return { p50_ms: percentile(0.5), p95_ms: percentile(0.95) };
}
const [uncached, cached] = samples.map(summarize);
console.log(JSON.stringify({ node: process.version, cpu: cpus()[0]?.model, documents_per_iteration: docs.length,
  repeats, uncached, cached, median_speedup: uncached.p50_ms / cached.p50_ms }, null, 2));
