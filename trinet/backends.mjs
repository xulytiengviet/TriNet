import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadG2P(directory) {
  if (!directory) throw new Error('Supply a local B27-G2P checkout.');
  const sdk = await import(pathToFileURL(resolve(directory, 'js/b27.mjs')).href);
  if (typeof sdk.inspect !== 'function' || typeof sdk.resolvePhone !== 'function') {
    throw new Error('B27-G2P registry API unavailable.');
  }
  return sdk;
}

export function pronounce(ir, sdk, { profile = 'SEA', allowInferred = false } = {}) {
  if (!['SEA', 'vi_N'].includes(profile)) throw new RangeError('Unknown pronunciation profile.');
  return ir.spans.map(span => {
    const { raw, kind, start, end } = span;
    if (kind !== 'syllable') return { kind, raw, start, end, phone: null, reason: span.reason ?? kind };
    const row = sdk.inspect(span.cvss);
    let reading;
    if (!row) reading = { phone: null, reason: 'unknown_code' };
    else if (row.cqn !== span.cqn.toLowerCase()) reading = { phone: null, reason: 'spelling_mismatch' };
    else reading = sdk.resolvePhone(span.cvss, { profile, allowInferred });
    return { kind, raw, start, end, cvss: span.cvss, cqn: span.cqn, tone: span.tone, profile,
      evidence: row?.reading_status ?? null, ...reading };
  });
}

async function local(port, path, options = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid port.');
  const response = await fetch('http://127.0.0.1:' + port + path, {
    signal: AbortSignal.timeout(120_000), redirect: 'error', ...options
  });
  if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status);
  return response;
}

function postJson(value) {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

export async function chat(core, ir, { model, port = 8091, maxTokens = 128, temperature = 0.2 } = {}) {
  if (!ir.cqn.trim()) throw new Error('Empty prompt.');
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || !Number.isFinite(temperature) || temperature < 0) {
    throw new RangeError('Invalid sampling parameters.');
  }
  if (!model) {
    const { data } = await (await local(port, '/v1/models')).json();
    if (data?.length !== 1 || !data[0]?.id) throw new Error('Supply a model ID from /v1/models.');
    model = data[0].id;
  }
  const body = { model, messages: [{ role: 'user', content: ir.cqn }], max_tokens: maxTokens, temperature, stream: false };
  const result = await (await local(port, '/v1/chat/completions', postJson(body))).json();
  const answer = result.choices?.[0]?.message?.content;
  if (typeof answer !== 'string') throw new Error('Missing chat response text.');
  return { backend: 'bitnet-http', model: result.model ?? model, usage: result.usage ?? null,
    finishReason: result.choices[0].finish_reason ?? null, output: core.analyze(answer) };
}

export function checkWav(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44) throw new Error('Truncated WAV.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || view.getUint32(4, true) !== bytes.length - 8) {
    throw new Error('Invalid RIFF/WAVE length or signature.');
  }
  let fmt = false, data = false, offset = 12;
  while (offset + 8 <= bytes.length) {
    const name = tag(offset), size = view.getUint32(offset + 4, true);
    offset += 8;
    if (offset + size > bytes.length) throw new Error('Truncated WAV chunk.');
    if (name === 'fmt ') fmt = size >= 16;
    if (name === 'data') data = size > 0;
    offset += size + (size % 2);
  }
  if (offset !== bytes.length || !fmt || !data) throw new Error('Missing or malformed WAV audio.');
  return bytes;
}

export async function synthesize(ir, { port = 8080, model = 'drama-3' } = {}) {
  if (!ir.cqn.trim()) throw new Error('Empty TTS input.');
  const request = postJson({ model, input: ir.cqn, response_format: 'wav' });
  const response = await local(port, '/v1/audio/speech', request);
  return checkWav(new Uint8Array(await response.arrayBuffer()));
}

export async function transcribe(core, bytes, { port = 8001, model } = {}) {
  if (!model) throw new Error('An ASR model identifier is required.');
  const form = new FormData();
  form.set('file', new Blob([checkWav(bytes)], { type: 'audio/wav' }), 'speech.wav');
  form.set('model', model);
  form.set('language', 'vi');
  form.set('response_format', 'json');
  const response = await local(port, '/v1/audio/transcriptions', { method: 'POST', body: form });
  const { text } = await response.json();
  if (typeof text !== 'string') throw new Error('Missing ASR transcript.');
  return core.analyze(text);
}
