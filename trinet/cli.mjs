import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadCore } from './oracle.mjs';
import { loadContext, trainContext } from './context.mjs';
import { decodeTokens, encodeTokens } from './tokens.mjs';
import { createCtcDecoder } from './ctc.mjs';
import { chat, checkWav, loadG2P, pronounce, synthesize, transcribe } from './backends.mjs';

const usage = [
  'TriNet · Node 22+ · CVNSS_CONVERTER=/path/to/converter.js',
  'node trinet/cli.mjs <command> [text | --input file] [--out file]',
  '  audit | analyze | tokens | detokenize | fit-context | ctc | phones | llm | tts | stt',
  '  analyze, phones, llm, tts   --source cqn|cvn|cvss  --context counts.json  --protect term',
  '  fit-context                --input corpus.txt --out counts.json (one CQN sentence per line)',
  '  ctc                        --input frames.jsonl --beam 8 (28 logits per frame)',
  '  phones                     --g2p ../B27-G2P [--profile SEA|vi_N] [--allow-inferred]',
  '  llm                        [--port 8091] [--model id] [--max-tokens 128]',
  '  tts                        --out audio.wav [--engine espeak|piper|http] [--model onnx-file-or-id]',
  '  stt                        --input audio.wav --model directory-or-id [--engine vosk|phowhisper|http]',
  '  --threads selects PhoWhisper CPU threads. --port selects the local HTTP port.',
  '  --converter file overrides CVNSS_CONVERTER. --python selects the offline speech interpreter.'
].join('\n');

function localSpeech(python, args, input) {
  const script = fileURLToPath(new URL('./offline_speech.py', import.meta.url));
  const r = spawnSync(python ?? (process.platform === 'win32' ? 'python' : 'python3'),
    [script, ...args], { input, maxBuffer: 128 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(r.stderr.toString('utf8').trim() || 'Speech process failed.');
  return r.stdout;
}

async function main() {
  const options = Object.fromEntries(['converter', 'input', 'out', 'source', 'context', 'g2p', 'profile',
    'engine', 'port', 'model', 'python', 'threads', 'beam', 'max-tokens', 'temperature'].map(name => [name, { type: 'string' }]));
  const { positionals: [command, ...args], values: v } = parseArgs({
    allowPositionals: true, options: { ...options, help: { type: 'boolean', short: 'h' },
      protect: { type: 'string', multiple: true }, 'allow-inferred': { type: 'boolean' } }
  });
  if (!command || v.help) return console.log(usage);
  if (!['audit', 'analyze', 'tokens', 'detokenize', 'fit-context', 'ctc', 'phones', 'llm', 'tts', 'stt'].includes(command)) {
    throw new Error('Unknown command ' + command + '\n' + usage);
  }
  if (v.input && args.length) throw new Error('Choose positional text or --input.');
  if (['tokens', 'fit-context'].includes(command) && v.source && v.source !== 'cqn') throw new Error(command + ' expects CQN.');
  const core = await loadCore(v.converter, { protectedTerms: v.protect });
  const context = v.context ? loadContext(JSON.parse(await readFile(v.context, 'utf8'))) : undefined;
  const source = v.source ?? 'cqn';
  async function text() {
    if (args.length) return args.join(' ');
    if (v.input) return readFile(v.input, 'utf8');
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }
  function lines() {
    if (args.length) return [args.join(' ')];
    return createInterface({ input: v.input ? createReadStream(v.input, 'utf8') : process.stdin, crlfDelay: Infinity });
  }
  const port = v.port === undefined ? undefined : Number(v.port);
  let result;
  switch (command) {
    case 'audit': result = core.audit(); break;
    case 'tokens': result = encodeTokens(core, await text()); break;
    case 'detokenize': result = decodeTokens(core, JSON.parse(await text())); break;
    case 'fit-context': result = await trainContext(core, lines()); break;
    case 'ctc': {
      const decoder = createCtcDecoder({ beamWidth: Number(v.beam ?? 8) });
      for await (const line of lines()) if (line.trim()) decoder.push(JSON.parse(line));
      const hypotheses = decoder.hypotheses();
      result = { hypotheses, output: core.analyze(hypotheses[0].cvss, { source: 'cvss', context }) };
      break;
    }
    case 'stt': {
      if (!v.model || !v.input) throw new Error('stt requires --model and --input.');
      const engine = v.engine ?? 'vosk';
      if (engine === 'vosk' || engine === 'phowhisper') {
        const transcript = JSON.parse(localSpeech(v.python,
          ['stt', v.model, v.input, '--engine', engine, '--threads', v.threads ?? '4']));
        result = { backend: engine, words: transcript.words, output: core.analyze(transcript.text) };
      } else if (engine === 'http') {
        result = { backend: 'asr-http', output: await transcribe(core, await readFile(v.input), { model: v.model, port }) };
      } else throw new Error('Expected vosk, phowhisper or http for stt.');
      break;
    }
    default: {
      const ir = core.analyze(await text(), { source, context });
      if (command === 'analyze') result = ir;
      if (command === 'phones') result = pronounce(ir, await loadG2P(v.g2p),
        { profile: v.profile, allowInferred: v['allow-inferred'] });
      if (command === 'llm') result = await chat(core, ir, { port, model: v.model,
        maxTokens: Number(v['max-tokens'] ?? 128), temperature: Number(v.temperature ?? 0.2) });
      if (command === 'tts') {
        if (!v.out && process.stdout.isTTY) throw new Error('Use --out for WAV on an interactive terminal.');
        const engine = v.engine ?? 'espeak';
        if (engine === 'espeak') result = checkWav(localSpeech(v.python, ['tts'], ir.cqn));
        else if (engine === 'piper') {
          if (!v.model) throw new Error('Supply a local Piper ONNX voice with --model.');
          result = checkWav(localSpeech(v.python, ['tts', '--piper', v.model], ir.cqn));
        } else if (engine === 'http') result = await synthesize(ir, { port, model: v.model });
        else throw new Error('Expected espeak, piper or http for tts.');
      }
    }
  }
  const data = typeof result === 'string' || result instanceof Uint8Array ? result : JSON.stringify(result, null, 2) + '\n';
  if (v.out) await writeFile(v.out, data);
  else process.stdout.write(data);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
