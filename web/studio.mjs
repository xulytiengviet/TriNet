import { ORACLE_SHA256, writtenTone } from '../trinet/core.mjs';
import { ALPHABET, encodeTokens, decodeTokens, toTrits } from '../trinet/tokens.mjs';
import { examples, fetchRegistry, loadConverter, sampleIndex } from './registry.mjs';
import { plot, sign } from './plot.mjs';
import { initSpeech } from './speech.mjs';

const $ = id => document.getElementById(id);
const input = $('input'), from = $('from'), to = $('to');
const result = $('result'), strip = $('syllables');
const sample = sampleIndex();
let registry, local, ir, outputForm, tokenInfo, active, tableView = false, loading, messageTimer;
const engine = () => local ?? registry ?? sample;

function button(label, selected) {
  const b = document.createElement('button');
  b.textContent = label;
  b.setAttribute('aria-pressed', selected);
  return b;
}
function toast(message) {
  clearTimeout(messageTimer);
  $('toast').textContent = message;
  messageTimer = setTimeout(() => { $('toast').textContent = ''; }, 3200);
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Đã sao chép.');
  } catch { toast('Chưa truy cập được bộ nhớ tạm. Hãy chọn và sao chép văn bản.'); }
}

function choose(span, cqn) {
  span.cqn = cqn;
  span.tone = writtenTone(cqn);
  span.manual = true;
}

function analyze(prefer = 0) {
  const before = ir;
  outputForm = to.value;
  ir = engine().analyze(input.value.toWellFormed(), { source: from.value });
  // Keep deliberate reverse choices if a background load or view change
  // re-analyzes the same text and the new engine still lists the spelling.
  if (before?.source === ir.source && before.original === ir.original) {
    for (const [i, s] of ir.spans.entries()) {
      const prev = before.spans[i];
      if (prev?.manual && s.candidates?.includes(prev.cqn)) choose(s, prev.cqn);
    }
    ir.cqn = ir.spans.map(s => s.cqn ?? s.raw).join('');
  }
  $('from-label').textContent = from.selectedOptions[0].text;
  $('to-label').textContent = to.selectedOptions[0].text;
  input.classList.toggle('mono', from.value !== 'cqn');
  result.classList.toggle('mono', to.value !== 'cqn');
  $('count').textContent = Array.from(input.value).length + ' ký tự';
  $('clear').disabled = !input.value;
  $('say').disabled = !ir.cqn.trim();
  $('copy').disabled = $('json').disabled = !ir.original;
  const syllables = ir.spans.filter(s => s.kind === 'syllable');
  const literals = ir.spans.filter(s => s.kind === 'literal').length;
  $('stats').textContent = syllables.length + ' âm tiết' + (literals ? ' · ' + literals + ' giữ nguyên' : '');
  active = syllables[prefer] ?? syllables[0];
  renderWords();
  renderDetail();
  renderTokens();
}

function renderWords() {
  const words = document.createDocumentFragment(), choices = document.createDocumentFragment();
  for (const [i, span] of ir.spans.entries()) {
    if (span.kind === 'separator') words.append(span.raw);
    else if (span.kind === 'literal') {
      const tag = document.createElement('span');
      tag.className = 'literal';
      tag.textContent = span.raw;
      tag.title = span.reason === 'protected' ? 'Giữ nguyên' : 'Chưa có trong bảng tra';
      words.append(tag);
    } else {
      const out = button(span[to.value], span === active);
      const chip = button(span.cqn, span === active);
      out.dataset.i = chip.dataset.i = i;
      out.title = 'Xem âm tiết ' + span.cqn;
      words.append(out);
      choices.append(chip);
    }
  }
  result.replaceChildren(words);
  strip.replaceChildren(choices);
  if (active) reveal(strip, strip.querySelector('[aria-pressed=true]'));
}

function reveal(box, item) {
  const edges = box.getBoundingClientRect(), rect = item.getBoundingClientRect();
  // Scroll only the inner pane, never the document under the user's cursor.
  if (box === strip) {
    if (rect.left < edges.left || rect.right > edges.right) box.scrollLeft += rect.left - edges.left - 6;
  } else if (rect.top < edges.top || rect.bottom > edges.bottom) box.scrollTop += rect.top - edges.top;
}

for (const parent of [strip, result]) {
  parent.onclick = event => {
    const id = event.target.dataset.i;
    if (id == null) return;
    active = ir.spans[id];
    for (const box of [strip, result]) {
      const next = box.querySelector('[data-i="' + id + '"]');
      box.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', false);
      next.setAttribute('aria-pressed', true);
      reveal(box, next);
    }
    renderDetail();
  };
}

const evidence = {
  sea_dict: 'Âm vị SEA', sea_rule: 'SEA suy ra', vi_N: 'IPA miền Bắc',
  spelling_mismatch: 'Khác mục từ gốc', review_tone: 'Cần xác minh thanh',
  review_word: 'Cần xác minh từ', missing: 'Chưa có dữ liệu'
};
function drawChart() {
  plot($('plot-body'), active?.cvss, tableView);
}
function renderDetail() {
  drawChart();
  $('detail').hidden = strip.hidden = !active;
  $('empty').hidden = !!active;
  if (!active) {
    $('empty').textContent = input.value.trim() ?
      'Chưa nhận diện được âm tiết. TriNet giữ nguyên văn bản. Hãy kiểm tra dạng đầu vào.' :
      'Nhập văn bản hoặc chọn một câu mẫu để phân tích.';
    return;
  }
  const reading = (registry ?? sample).reading(active);
  $('spelling').textContent = active.cqn;
  $('tone').textContent = active.tone ? 'Thanh ' + active.tone : 'Chưa rõ thanh';
  $('phone-title').textContent = reading.phone ? evidence[reading.evidence] : 'Âm vị';
  $('phone').classList.toggle('phonetic', Boolean(reading.phone));
  $('phone').textContent = reading.phone ?? evidence[reading.evidence];
  const selectable = ir.source !== 'cqn' && active.candidates.length > 1;
  const forms = $('forms');
  $('forms-title').textContent = selectable ? 'Chọn cách viết' : 'Cùng mã';
  forms.classList.toggle('forms', selectable);
  if (selectable) {
    forms.replaceChildren(...active.candidates.map(word => {
      const b = button(word, word === active.cqn);
      b.onclick = () => {
        choose(active, word);
        ir.cqn = ir.spans.map(s => s.cqn ?? s.raw).join('');
        renderWords();
        renderTokens();
        renderDetail();
        forms.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
      };
      return b;
    }));
  } else forms.textContent = active.candidates.join(' / ');
  const caution = active.critical ? 'Mã có va chạm. Kiểm tra ngữ cảnh trước khi dùng.' :
    active.codecStatus && active.codecStatus !== 'exact' ? 'Mã này có thể thay đổi khi chuyển ngược.' :
    active.cqn !== active.canonicalCqn ? 'Mặc định khi giải mã sẽ là “' + active.canonicalCqn + '”.' : '';
  $('caution').textContent = caution;
  $('caution').hidden = !caution;
}

function renderTokens() {
  const cqn = ir.source === 'cqn' ? ir.original : ir.cqn;
  const ids = encodeTokens(engine(), cqn);
  const exact = decodeTokens(engine(), ids) === cqn;
  tokenInfo = { cqn, ids, exact };
  $('check').textContent = exact ? '✓ Khôi phục nguyên văn' : 'Không khớp nguyên văn';
  $('check').classList.toggle('bad', !exact);
  $('ids').textContent = ids.join(' ');
}
for (const view of ['chart-view', 'table-view']) {
  $(view).onclick = () => {
    tableView = view === 'table-view';
    $('table-view').setAttribute('aria-pressed', tableView);
    $('chart-view').setAttribute('aria-pressed', !tableView);
    drawChart();
  };
}
let lastWidth;
new ResizeObserver(([entry]) => {
  const width = entry.contentRect.width;
  if (width && width !== lastWidth) drawChart();
  lastWidth = width;
}).observe($('plot-body'));

input.oninput = () => analyze();
$('clear').onclick = () => { input.value = ''; analyze(); input.focus(); };
$('copy').onclick = () => copy(ir[to.value]);
$('json').onclick = () => {
  const readings = ir.spans.filter(s => s.kind === 'syllable').map(s => ({
    start: s.start, end: s.end, ...(registry ?? sample).reading(s)
  }));
  const data = { schema: 'trinet.studio/1', analysis: ir, readings, tokens: tokenInfo };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'trinet.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
function selectedIndex() {
  return ir?.spans.filter(s => s.kind === 'syllable').indexOf(active) ?? 0;
}
$('swap').onclick = () => {
  input.value = ir[to.value];
  [from.value, to.value] = [to.value, from.value];
  analyze(selectedIndex());
};
from.onchange = () => {
  if (from.value === to.value) to.value = ir.source;
  analyze();
};
to.onchange = () => {
  if (to.value === from.value) {
    input.value = ir[outputForm];
    from.value = outputForm;
  }
  analyze(selectedIndex());
};
$('example').onchange = event => {
  const n = Number(event.target.value);
  input.value = engine().analyze(examples[n])[from.value];
  analyze(n === 0 ? 2 : 0);
  event.target.value = '';
};
initSpeech(() => ir.cqn, transcript => {
  from.value = 'cqn';
  if (to.value === 'cqn') to.value = 'cvss';
  input.value = transcript;
  analyze();
});

for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('.close').onclick = () => d.close();
}
$('sources').onclick = () => $('source-dialog').showModal();
$('hash').textContent = ORACLE_SHA256;
$('choose-file').onclick = () => $('file').click();
function showMode() {
  $('mode').textContent = local ? 'Audit-Safe 5.0' : registry ? 'B27-G2P' : loading ? 'Đang tải bảng…' : 'Bản mẫu';
  $('mode').classList.toggle('ready', Boolean(local || registry));
  $('fallback').hidden = Boolean(loading || local || registry);
  $('unload').hidden = !local;
  for (const picker of [from, to]) {
    const opt = picker.querySelector('[value=cvn]');
    opt.disabled = !local;
    opt.text = local ? 'CVN' : 'CVN (cần bộ chuyển đổi)';
  }
}
async function loadData() {
  if (loading || registry) return;
  loading = true;
  showMode();
  $('try-data').hidden = true;
  $('registry-state').textContent = 'Đang tải bảng…';
  try {
    registry = await fetchRegistry();
    $('registry-state').textContent = 'Đã kiểm tra cả hai bảng. Sẵn sàng tra cứu âm vị.';
    if (local) renderDetail();
    else analyze(selectedIndex());
  } catch (error) {
    $('registry-state').textContent = 'Không nạp được bảng. ' + error.message;
    $('try-data').hidden = false;
  } finally {
    loading = false;
    showMode();
  }
}
$('retry').onclick = $('try-data').onclick = loadData;
const fileStatus = $('file-state');
$('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  $('choose-file').disabled = $('unload').disabled = true;
  fileStatus.classList.remove('error');
  fileStatus.textContent = 'Đang kiểm tra…';
  try {
    local = await loadConverter(file);
    fileStatus.textContent = 'Đã xác minh SHA-256 và kiểm thử. Chế độ CVN đã sẵn sàng.';
    showMode();
    analyze(selectedIndex());
  } catch (error) {
    fileStatus.textContent = error.message;
    fileStatus.classList.add('error');
  } finally {
    $('file').value = '';
    $('choose-file').disabled = $('unload').disabled = false;
  }
};
$('unload').onclick = () => {
  if (from.value === 'cvn') {
    input.value = ir.cqn;
    from.value = 'cqn';
  }
  to.value = from.value === 'cqn' ? 'cvss' : 'cqn';
  local = null;
  showMode();
  analyze(selectedIndex());
  fileStatus.classList.remove('error');
  fileStatus.textContent = 'Đã ngừng dùng bộ chuyển đổi.';
};

const symbols = $('symbols');
for (const [id, ch] of [...ALPHABET].entries()) {
  const b = button(ch === ' ' ? '␣' : ch, false);
  if (ch === ' ') b.setAttribute('aria-label', 'Khoảng trắng');
  b.onclick = () => {
    symbols.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', false);
    b.setAttribute('aria-pressed', true);
    const trits = toTrits(id).map(sign);
    $('symbol').textContent = b.textContent + '  →  [' + trits.join(', ') + ']';
    $('formula').textContent = `ID ${id} = 13 + 9×(${trits[0]}) + 3×(${trits[1]}) + (${trits[2]})`;
  };
  symbols.append(b);
}
$('alphabet').onclick = () => {
  const char = active?.cvss?.[0]?.toLowerCase() ?? 'a';
  symbols.children[Math.max(ALPHABET.indexOf(char), 0)].click();
  $('alphabet-dialog').showModal();
};

const pip = 'python -m pip install -r trinet/requirements-speech.txt\n';
const tasks = {
  'van-ban': [
    'Chữ viết và token',
    'Tạo bản phân tích từ CVNSS4.0 và thử khôi phục nguyên văn từ các ID.',
    'node trinet/cli.mjs analyze --source cvss "Toiy iwy tizb Vidf."\nnode trinet/cli.mjs tokens "mì mỳ, OpenAI" --out tokens.json\nnode trinet/cli.mjs detokenize --input tokens.json',
    'Dùng --protect để giữ nguyên thuật ngữ. Có thể học cách chọn giữa các cách viết cùng mã bằng fit-context.',
    'hợp-đồng-văn-bản'
  ],
  llm: [
    'BitNet b1.58 trên CPU',
    'Biên dịch llama-server, tải GGUF I2_S chính thức và chạy serve_bitnet.py theo hướng dẫn. Mở cửa sổ lệnh khác có CVNSS_CONVERTER rồi gọi cổng 8091.',
    'node trinet/cli.mjs llm --port 8091 --source cvss --temperature 0 --max-tokens 40 "Traz loik bagk tizb Vidf. Thuz doy cuaz Vidf Nam lal jil?"',
    'BitNet nhận đầu vào Quốc ngữ. TriNet phân tích lại câu trả lời. Bản này chưa có LLM huấn luyện trực tiếp trên CVNSS4.0. Mẫu trên đã làm mô hình lặp từ.',
    'suy-luận-bitnet-trên-cpu'
  ],
  tts: [
    'Đọc tiếng Việt bằng Piper',
    'Đặt giọng VAIS1000 (.onnx và .onnx.json) vào models/piper. Piper đọc bản Quốc ngữ và ghi tệp voice.wav.',
    pip + 'node trinet/cli.mjs tts --engine piper --model models/piper/vi_VN-vais1000-medium.onnx --source cvss "Toiy iwy tizb Vidf." --out voice.wav',
    'TriNet cũng hỗ trợ eSpeak NG và máy chủ Orbiq. Âm vị B27-G2P được tra độc lập qua lệnh phones.',
    'giọng-nói-cục-bộ'
  ],
  stt: [
    'Nhận dạng WAV bằng PhoWhisper',
    'Đặt PhoWhisper-small CTranslate2 INT8 vào models/pho. Dùng voice.wav từ bước TTS hoặc thay bằng bản ghi của bạn.',
    pip + 'node trinet/cli.mjs stt --engine phowhisper --threads 4 --model models/pho --input voice.wav',
    'Kết quả có bản chép Quốc ngữ, CVNSS4.0 và mốc thời gian. Có thể dùng Vosk với WAV PCM16 mono. Bộ giải mã CTC riêng cần đầu ra 28 lớp từ mô hình âm học tương thích.',
    'giọng-nói-cục-bộ'
  ]
};
$('os').onchange = () => {
  const path = $('os').value === 'win' ? "$env:CVNSS_CONVERTER = 'C:\\CVNSS\\converter.js'" :
    'export CVNSS_CONVERTER="/path/to/converter.js"';
  $('os-name').textContent = $('os').selectedOptions[0].text;
  $('setup').textContent = 'git clone https://github.com/xulytiengviet/TriNet.git\ncd TriNet\n' +
    path + '\nnode trinet/cli.mjs audit';
};
for (const b of document.querySelectorAll('[data-copy]')) {
  b.onclick = () => copy($(b.dataset.copy).textContent);
}
function navigate() {
  const hash = location.hash.slice(1);
  if (hash === 'main') return;
  const task = Object.hasOwn(tasks, hash) ? hash : 'van-ban';
  const page = Object.hasOwn(tasks, hash) ? 'tich-hop' :
    ['tich-hop', 'kiem-chung'].includes(hash) ? hash : 'studio';
  const samePage = !$(page).hidden;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  for (const section of document.querySelectorAll('.page')) section.hidden = section.id !== page;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + page || link.hash === '#' + task) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const [title, desc, command, note, guide] = tasks[task];
  $('task-title').textContent = title;
  $('task-desc').textContent = desc;
  $('command').textContent = command;
  $('task-note').textContent = note;
  $('task-guide').hash = guide;
  if (!samePage) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', navigate);
$('os').onchange();
navigate();
analyze(2);
loadData();
