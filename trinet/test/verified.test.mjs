import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadCore } from '../oracle.mjs';
import { encodeTokens, decodeTokens } from '../tokens.mjs';
import { loadG2P, pronounce } from '../backends.mjs';

const converter = process.env.CVNSS_CONVERTER, registry = process.env.B27_G2P_DIR;
test('licensed converter, all critical collisions and exact reconstruction', { skip: !converter }, async () => {
  const core = await loadCore(), audit = core.audit();
  assert.deepEqual([audit.baseRows, audit.totalPatchEntries, audit.ambiguityGroups, audit.criticalCollisionGroups],
    [758, 336, 56, 5]);
  const ir = core.analyze('ses hed mod mof vos', { source: 'cvss' });
  assert.equal(ir.cqn, 'sẽ hề mồ mộ võ');
  assert.ok(ir.spans.filter(s => s.kind === 'syllable').every(s => s.critical && s.candidates.length > 1));
  for (const s of ['Tôi yêu tiếng Việt.', 'mì mỳ; kỹ kĩ hoà hòa', 'ĐIỆN 5G\n👋',
    'Bến Tre'.normalize('NFD'), 'OpenAI hello foo bar ESP32-S3 https://ví.vn',
    '\ufeffĐH Bách khoa\r\n\0CVNSS4.0']) assert.equal(decodeTokens(core, encodeTokens(core, s)), s);
});

test('every CVSS registry entry decodes to B27-G2P spelling and every resulting CQN survives tokenization',
  { skip: !(converter && registry) }, async () => {
    const core = await loadCore();
    const lines = (await readFile(join(registry, 'data/registry-v1.tsv'), 'utf8')).trimEnd().split('\n').slice(1);
    assert.equal(lines.length, 19440);
    for (const line of lines) {
      const [code, cqn] = line.split('\t');
      const ir = core.analyze(code, { source: 'cvss' });
      assert.equal(ir.cqn, cqn, code);
      assert.equal(ir.spans[0].kind, 'syllable', code);
      assert.equal(decodeTokens(core, encodeTokens(core, cqn)), cqn, code);
    }
    const sdk = await loadG2P(registry);
    const phones = pronounce(core.analyze('Tôi yêu tiếng Việt. mỳ'), sdk);
    assert.deepEqual(phones.filter(s => s.kind === 'syllable').map(s => s.phone),
      ['t̪ˈoj', 'ˈiɛw', 't̪ˈiɛɜŋ', 'vˈiɛ6t̪', null]);
    assert.equal(phones.at(-1).reason, 'spelling_mismatch');
  });
