import test from 'node:test';
import assert from 'node:assert/strict';
import { createCore, writtenTone } from '../core.mjs';
import { trainContext, loadContext } from '../context.mjs';
import { toTrits, fromTrits, encodeTokens, decodeTokens, BOS, EOS, PAD } from '../tokens.mjs';
import { loadCore } from '../oracle.mjs';
import { fixture } from './fixture.mjs';

test('offsets refer to the original, including NFD, emoji and CRLF', () => {
  const core = createCore(fixture());
  const raw = '👋 Tiếng Việt,\r\nOpenAI ESP32-S3 a@b.vn https://ví.vn/Q';
  const ir = core.analyze(raw);
  assert.equal(ir.cqn, raw.normalize('NFC'));
  assert.equal(ir.cvss, '👋 Tizb Vidf,\r\nOpenAI ESP32-S3 a@b.vn https://ví.vn/Q');
  assert.equal(ir.spans.map(s => s.raw).join(''), raw);
  for (const s of ir.spans) assert.equal(raw.slice(s.start, s.end), s.raw);
  assert.deepEqual(ir.spans.filter(s => s.kind === 'literal').map(s => s.raw),
    ['OpenAI', 'ESP32-S3', 'a@b.vn', 'https://ví.vn/Q']);
});

test('critical, unknown, alternate and protected spellings stay distinguishable', () => {
  const core = createCore(fixture(), { protectedTerms: ['mil'] });
  const ir = core.analyze('mof mil abc', { source: 'cvss' });
  assert.equal(ir.cqn, 'mộ mil abc');
  assert.deepEqual(ir.spans[0].candidates, ['mộ', 'moap']);
  assert.equal(ir.spans[0].critical, true);
  assert.equal(ir.spans[2].reason, 'protected');
  assert.equal(ir.spans[4].reason, 'unresolved');
  assert.equal(core.analyze('foo').spans[0].kind, 'literal');
  assert.equal(core.analyze('foo', { source: 'cvss' }).cqn, 'phơ');
  assert.equal(core.analyze('mỳ').spans[0].canonicalCqn, 'mì');
  assert.equal(core.analyze('mil', { source: 'cvn' }).cvn, 'mil');
});

test('six written tones are independent of vowel quality', () => {
  assert.deepEqual('ma mà má mả mã mạ nghệ'.split(' ').map(writtenTone),
    ['ngang', 'huyền', 'sắc', 'hỏi', 'ngã', 'nặng', 'nặng']);
  assert.equal(writtenTone('a\u0301\u0303'), null);
});

test('bounded conversion cache includes source mode and runs the self-test once', () => {
  const converter = fixture(), core = createCore(converter, { cacheSize: 2 });
  core.analyze('tôi tôi'); core.analyze('tôi'); core.analyze('tôi', { source: 'cvss' });
  assert.deepEqual(converter.calls, { convert: 2, test: 1 });
  core.analyze('yêu'); core.analyze('tôi');
  assert.equal(converter.calls.convert, 4);
  assert.throws(() => core.analyze('a', { source: 'auto' }));
  assert.throws(() => core.analyze('\ud800'));
  assert.throws(() => createCore(converter, { cacheSize: -1 }));
});

test('converter loader rejects unrelated bytes before evaluation', async () => {
  await assert.rejects(loadCore(new URL('./fixture.mjs', import.meta.url)), /SHA-256/);
});

test('context uses both adjacent words, respecting punctuation and literals', async () => {
  const core = createCore(fixture());
  const context = loadContext(await trainContext(core, ['bát mì', 'gói mỳ', 'mì bát', 'mỳ gói']));
  const decode = text => core.analyze(text, { source: 'cvss', context });
  assert.equal(decode('bat mil, goij mil').cqn, 'bát mì, gói mỳ');
  assert.equal(decode('mil goij').cqn, 'mỳ gói');
  assert.equal(decode('goij. mil').cqn, 'gói. mì');
  assert.equal(decode('goij\nmil').cqn, 'gói\nmì');
  assert.equal(decode('goij OpenAI mil').cqn, 'gói OpenAI mì');
  assert.equal(decode('goij mil').spans.at(-1).canonicalCqn, 'mì');
  assert.equal(core.analyze('gói mì', { context }).cqn, 'gói mì');
  assert.equal(core.analyze('goij mil', { source: 'cvss' }).cqn, 'gói mì');
  assert.throws(() => loadContext({ schema: 'trinet.context/1', words: [['a', 1], ['a', 2]], pairs: [] }));
});

test('all 27 symbol IDs map bijectively to balanced trits', () => {
  for (let i = 0; i < 27; i++) assert.equal(fromTrits(toTrits(i)), i);
  assert.deepEqual(toTrits(26), [1, 1, 1]);
  assert.throws(() => toTrits(27)); assert.throws(() => fromTrits([0, 2, 0]));
});

test('tokens reconstruct raw case, aliases, BOM, NUL, NFD and multilingual UTF-8', () => {
  const core = createCore(fixture(), { protectedTerms: ['mil'] });
  for (const s of ['', 'tôi yêu tiếng Việt.', 'mì mỳ hoà', '\ufeffa   \0🛠️\r\nAI',
    'Tiếng Việt'.normalize('NFD'), 'https://example.vn?a=1 OpenAI', '我爱越南语']) {
    assert.equal(decodeTokens(core, [...encodeTokens(core, s), PAD]), s);
  }
  assert.deepEqual(encodeTokens(core, 'mì'), [BOS, 12, 8, 11, EOS]);
  assert.ok(encodeTokens(core, 'mỳ').slice(1, -1).every(id => id >= 27 && id < BOS));
  for (const ids of [[BOS], [BOS, 26, BOS, EOS], [BOS, EOS, 0], [BOS, 282, EOS], [BOS, 25, EOS]]) {
    assert.throws(() => decodeTokens(core, ids));
  }
});
