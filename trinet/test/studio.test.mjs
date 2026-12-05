import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dataDigests, examples, loadConverter, parseRegistry, sampleIndex } from '../../web/registry.mjs';
import { loadCore } from '../oracle.mjs';
import { encodeTokens, decodeTokens } from '../tokens.mjs';

const index = sampleIndex();
const rev = { source: 'cvss' };
const registryDir = process.env.B27_G2P_DIR;
const licensed = process.env.CVNSS_CONVERTER;

test('worked examples preserve ambiguity, literal boundaries and written tones offline', () => {
  assert.equal(index.analyze(examples[0]).cvss, 'Toiy iwy tizb Vidf.');
  assert.equal(index.analyze('Toiy iwy tizb Vidf.', rev).cqn, examples[0]);
  assert.equal(index.analyze('mỳ').cvss, 'mil');
  assert.deepEqual(index.analyze('mil', rev).spans[0].candidates, ['mì', 'mỳ']);
  assert.equal(index.analyze('mof', rev).spans[0].critical, true);
  assert.deepEqual(index.analyze(examples[1]).spans.filter(s => s.tone).map(s => s.tone),
    ['ngang', 'huyền', 'sắc', 'hỏi', 'ngã', 'nặng']);
  assert.throws(() => index.analyze('mil', { source: 'cvn' }));
  const text = examples.join('\n').normalize('NFD') + ' 👋 ESP32-S3 https://ví.vn';
  assert.equal(decodeTokens(index, encodeTokens(index, text)), text);
  for (const s of index.analyze(text).spans) assert.equal(text.slice(s.start, s.end), s.raw);
});

test('the browser loader refuses an untrusted JS file before execution', async () => {
  const file = new Blob(['globalThis.untrusted = true']);
  await assert.rejects(loadConverter(file), /SHA-256/);
  assert.equal(globalThis.untrusted, undefined);
});

async function readRegistry() {
  const [tsv, jsonl] = await Promise.all(Object.entries(dataDigests).map(async ([name, digest]) => {
    const bytes = await readFile(join(registryDir, 'data', name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
    return bytes.toString('utf8');
  }));
  const rows = tsv.trimEnd().split('\n').slice(1).map(line => line.split('\t'));
  return { registry: parseRegistry(tsv, jsonl), rows };
}

test('Studio decodes all 19,440 codes and reconstructs the resulting CQN via tokens',
  { skip: !registryDir }, async () => {
    const { registry, rows } = await readRegistry();
    let changed = 0;
    for (const [code, cqn, , status] of rows) {
      const item = registry.analyze(code, rev).spans[0];
      assert.equal(item.cqn, cqn, code);
      assert.ok(item.candidates.includes(cqn), code);
      const back = registry.analyze(cqn).cvss;
      if (status === 'exact') assert.equal(back, code);
      if (back !== code) changed++;
      assert.equal(decodeTokens(registry, encodeTokens(registry, cqn)), cqn, code);
    }
    assert.equal(changed, 153);
    assert.equal(registry.reading(registry.analyze('mỳ').spans[0]).evidence, 'spelling_mismatch');
    for (const text of examples) assert.equal(index.analyze(text).cvss, registry.analyze(text).cvss);
  });

test('compare every candidate list and critical flag against Audit-Safe, count forward differences',
  { skip: !(licensed && registryDir) }, async () => {
    const core = await loadCore();
    const { registry, rows } = await readRegistry();
    let differences = 0;
    for (const [code, cqn] of rows) {
      const actual = registry.analyze(code, rev).spans[0];
      const expected = core.analyze(code, rev).spans[0];
      assert.equal(actual.cqn, expected.cqn, code);
      assert.deepEqual(actual.candidates, expected.candidates, code);
      assert.equal(actual.critical, expected.critical, code);
      if (registry.analyze(cqn).cvss !== core.analyze(cqn).cvss) differences++;
    }
    assert.equal(differences, 65);
  });
