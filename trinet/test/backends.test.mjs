import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createCore } from '../core.mjs';
import { chat, pronounce, synthesize, transcribe, checkWav } from '../backends.mjs';
import { fixture } from './fixture.mjs';

const wav = Buffer.from('524946462800000057415645666d74201000000001000100803e0000007d000002001000646174610400000000000100', 'hex');

test('G2P abstains for registry/spelling conflicts and literal text', () => {
  const core = createCore(fixture());
  const sdk = {
    inspect: () => ({ cqn: 'mì', reading_status: 'sea_dict' }),
    resolvePhone: () => ({ phone: 'mˈi2', reason: null })
  };
  const p = pronounce(core.analyze('mì mỳ OpenAI'), sdk);
  assert.equal(p[0].phone, 'mˈi2');
  assert.equal(p[2].reason, 'spelling_mismatch');
  assert.equal(p[2].phone, null);
  assert.equal(p[4].reason, 'protected');
  assert.throws(() => pronounce(core.analyze('a'), sdk, { profile: 'unknown' }));
});

test('BitNet, Orbiq and transcription protocols over loopback sockets', async () => {
  const core = createCore(fixture()), ir = core.analyze('toiy iwy', { source: 'cvss' });
  const requests = new Map();
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.set(req.url, { bytes: Buffer.concat(chunks), headers: req.headers });
    res.setHeader('Content-Type', 'application/json');
    switch (req.url) {
      case '/v1/models': return res.end(JSON.stringify({ data: [{ id: 'local-bitnet' }] }));
      case '/v1/chat/completions': return res.end(JSON.stringify({ choices: [{ message: { content: 'tiếng Việt' } }] }));
      case '/v1/audio/speech': res.setHeader('Content-Type', 'audio/wav'); return res.end(wav);
      case '/v1/audio/transcriptions': return res.end(JSON.stringify({ text: 'mỳ' }));
    }
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  try {
    assert.equal((await chat(core, ir, { port })).output.cvss, 'tizb Vidf');
    const body = JSON.parse(requests.get('/v1/chat/completions').bytes);
    assert.deepEqual(body.messages, [{ role: 'user', content: 'tôi yêu' }]);
    assert.equal(body.model, 'local-bitnet');
    assert.deepEqual(Buffer.from(await synthesize(ir, { port })), wav);
    assert.equal(JSON.parse(requests.get('/v1/audio/speech').bytes).input, ir.cqn);
    const transcript = await transcribe(core, wav, { port, model: 'asr-test' });
    assert.deepEqual([transcript.cqn, transcript.cvss], ['mỳ', 'mil']);
    const { bytes, headers } = requests.get('/v1/audio/transcriptions');
    const form = await new Response(bytes, { headers: { 'Content-Type': headers['content-type'] } }).formData();
    assert.equal(form.get('language'), 'vi');
    assert.equal(form.get('model'), 'asr-test');
    assert.deepEqual(Buffer.from(await form.get('file').arrayBuffer()), wav);
    await assert.rejects(chat(core, ir, { port: -1 }), /port/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('invalid responses cannot be saved as WAV', () => {
  for (const bytes of [Buffer.from('not audio'), wav.subarray(0, 46), Buffer.alloc(48)]) {
    assert.throws(() => checkWav(bytes));
  }
});
