# TriNet v0.1

Lõi JavaScript chạy trên Node 22 trở lên. Các backend tiếng nói chạy bằng Python. Máy có thể suy luận ngoại tuyến sau khi đã cài các gói và đặt các tệp mô hình trên đĩa.

## Nạp converter

`CVNSS_CONVERTER` trỏ tới bản JavaScript CVNSS4.0 5.0.0-audit-safe do Dai-Long Ngo-Hoàng (Long Ngo) cung cấp. Bộ nạp xác minh SHA-256 `8137cdf0949444f5e7cec215befc9391d768701c9dafc5f93adcf3d0e58ba708` trước khi nạp đúng các byte đó và gọi `selfTest()` một lần. Converter là thành phần độc quyền được cung cấp riêng. Có thể truyền `--converter` trên từng lệnh.

```powershell
$env:CVNSS_CONVERTER = 'C:\CVNSS\converter.js'
node trinet/cli.mjs audit
node trinet/cli.mjs analyze --source cvss "Toiy iwy tizb Vidf."
```

```sh
export CVNSS_CONVERTER="/path/to/converter.js"
node trinet/cli.mjs tokens "mì mỳ, OpenAI 👋" --out tokens.json
node trinet/cli.mjs detokenize --input tokens.json
```

## Hợp đồng văn bản

`source` nhận `cqn` (Quốc ngữ), `cvn` hoặc `cvss`. `trinet.ir/1` giữ `original` và các đoạn `spans`. Cặp `start/end` là chỉ số UTF-16 trong chuỗi gốc, đầu đóng cuối mở. Trường `raw` giữ cả dạng Unicode tổ hợp và xuống dòng. Đoạn âm tiết có ba cách viết, dạng Quốc ngữ mặc định `canonicalCqn`, mảng `candidates` theo chiều giải mã, cờ `critical` và thanh viết của `cqn` hiện chọn. Đầu vào Quốc ngữ giữ cách viết người dùng trong `cqn` ở dạng NFC dù quyết định mặc định của chiều ngược khác đi.

Đoạn `literal` giữ nguyên URL, e-mail, tên kỹ thuật, chữ viết tắt ASCII viết hoa ở đầu vào Quốc ngữ và từ chưa xác định. Dùng `--protect` lặp lại để bảo toàn thuật ngữ trùng âm tiết, ví dụ `--protect Go`. Bảng vần cung cấp bằng chứng chính tả. Tên riêng và từ nước ngoài trùng một âm tiết hợp lệ vẫn cần chính sách của ứng dụng.

```js
import { loadCore } from './trinet/oracle.mjs';
import { encodeTokens, decodeTokens } from './trinet/tokens.mjs';

const core = await loadCore(process.env.CVNSS_CONVERTER, { protectedTerms: ['Go'] });
const ir = core.analyze('mil', { source: 'cvss' });
console.log(ir.spans[0].candidates);  // ['mì', 'mỳ']
const ids = encodeTokens(core, 'mỳ 👋\r\n');
console.log(decodeTokens(core, ids)); // nguyên văn, kể cả CRLF
```

| ID | Ý nghĩa trong chuỗi văn bản |
|---|---|
| 0–25, 26 | `a…z` và khoảng trắng theo thứ tự Student. Ba trit của mỗi ID có trọng số 9, 3, 1 và độ lệch 13. |
| 27–282 | `27 + byte` cho UTF-8, gồm dạng viết thay thế, chữ hoa, dấu câu và Unicode ngoài lõi. |
| 283, 284, 285 | BOS, EOS, PAD. PAD chỉ hợp lệ sau EOS. |

Một âm tiết chỉ dùng mã lõi khi bản giải chuẩn khôi phục đúng chuỗi gốc. Quy tắc chọn mã lõi của TriNet có thể khác quy tắc huấn luyện của từng checkpoint Student dù các ID có cùng ý nghĩa. Luồng token này phục vụ huấn luyện hoặc thử nghiệm mô hình CVSS. BitNet GGUF dùng bảng token riêng. Trit biểu diễn ký hiệu và trọng số tam phân của mô hình thuộc hai hợp đồng khác nhau.

Để huấn luyện lựa chọn theo ngữ cảnh, chuẩn bị UTF-8 với một câu Quốc ngữ trên mỗi dòng. Bộ xếp hạng dùng `log(1 + số lần gặp)` của âm tiết, cộng hai lần giá trị này cho cặp kề nhau. Viterbi chỉ xét các ứng viên do converter trả về. Khi bằng điểm, ưu tiên ít thay đổi so với cách giải chuẩn. Dấu câu, từ bảo toàn và xuống dòng ngắt ngữ cảnh.

```sh
node trinet/cli.mjs fit-context --input corpus.txt --out context.json
node trinet/cli.mjs analyze --source cvss --context context.json "mil"
```

## Giọng nói cục bộ

Ví dụ dùng Python 3.12. Có thể tạo venv, rồi truyền `--python` với đường dẫn Python của venv. Tải trọng số một lần từ các nguồn ghi dưới đây.

```sh
python -m pip install -r trinet/requirements-speech.txt
node trinet/cli.mjs tts --engine espeak "Xin chào Việt Nam." --out espeak.wav
node trinet/cli.mjs tts --engine piper --model models/piper/vi_VN-vais1000-medium.onnx --source cvss "Toiy iwy tizb Vidf." --out piper.wav
node trinet/cli.mjs stt --engine phowhisper --threads 4 --model models/pho --input piper.wav
node trinet/cli.mjs stt --engine vosk --model models/vosk-model-small-vn-0.4 --input recording.wav
```

| Backend | Tệp cần chuẩn bị |
|---|---|
| Piper | Đặt `vi_VN-vais1000-medium.onnx` và `.onnx.json` cạnh nhau. [Giọng VAIS1000, bản đã thử](https://huggingface.co/rhasspy/piper-voices/tree/0e65c26a78e9a841beb05f417d0240aca74d38cb/vi/vi_VN/vais1000/medium) |
| PhoWhisper | Tải `model.bin`, `config.json`, `preprocessor_config.json`, `tokenizer.json` và `vocabulary.json` vào `models/pho`. Backend dùng CPU INT8, beam 3 và ngôn ngữ `vi`. [Checkpoint gốc của VinAI](https://huggingface.co/vinai/PhoWhisper-small) · [Bản chuyển CTranslate2 đã thử](https://huggingface.co/mrdoanit/phowhisper-small-ct2-int8/tree/b22e27c9824bf6b02149606be8c4411ceb5dd59f) |
| Vosk | Giải nén mô hình vào `models`. Đầu vào WAV PCM16 mono. [Tải mô hình nhỏ tiếng Việt](https://alphacephei.com/vosk/models/vosk-model-small-vn-0.4.zip) |

STT trả `output.cqn`, `output.cvss` và danh sách từ với `start`, `end` tính bằng giây, cùng điểm `conf` do backend cung cấp. Điểm giữa hai backend chưa được hiệu chuẩn chung. PhoWhisper tách vùng có tiếng nói bằng VAD rồi giải mã từng đoạn một lần. Trên 40 bản ghi FLEURS tiếng Việt đầu tiên, cấu hình này đạt WER 11,08% và CER 7,13%. Piper và eSpeak nhận `ir.cqn` và sử dụng bộ phát âm đi kèm từng mô hình.

B27-G2P cung cấp một luồng kiểm tra cách đọc độc lập. TriNet trả `phone: null` kèm lý do nếu cách viết đã chọn khác mục từ, thiếu phát âm hoặc hồ sơ phát âm không khớp. Có hai hồ sơ `SEA` và `vi_N`. Dùng `--allow-inferred` nếu chấp nhận cách đọc suy ra bằng quy tắc.

```sh
git clone https://github.com/xulytiengviet/B27-G2P.git ../B27-G2P
git -C ../B27-G2P checkout 41c727e6f26df0cf50de259ace1e0553fe2646f5
node trinet/cli.mjs phones --g2p ../B27-G2P "Tôi yêu tiếng Việt."
```

Orbiq dùng `POST /v1/audio/speech`. Máy chủ STT tương thích dùng `POST /v1/audio/transcriptions` với tệp WAV multipart và ngôn ngữ `vi`. Khởi chạy backend tương ứng trên máy trước khi gọi. [Giao diện trit-engine đã đối chiếu](https://github.com/xulytiengviet/trit-engine/tree/5585f1b91133a9aa51e2148608e7eda4fec56864/vnt)

```sh
node trinet/cli.mjs tts --engine http --port 8080 --model drama-3 "Xin chào" --out voice.wav
node trinet/cli.mjs stt --engine http --port 8001 --model local-asr --input voice.wav
```

## Suy luận BitNet trên CPU

Cấu hình dưới đây dùng checkpoint Microsoft I2_S, tokenizer đi kèm checkpoint và một tiến trình `llama-server`. Tải GGUF qua `hf` của gói `huggingface_hub` hoặc tải thủ công từ cùng bản phát hành. Lệnh biên dịch dưới đây dành cho Linux. Trên Windows có thể dùng quy trình Visual Studio của [bitnet.cpp](../README.md#bitnetcpp-upstream) và truyền đường dẫn `llama-server.exe` thực tế.

```sh
git submodule update --init --recursive
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_COMMON=ON -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_EXAMPLES=ON -DLLAMA_BUILD_SERVER=ON -DLLAMA_CURL=OFF
cmake --build build --config Release --target llama-server --parallel 4
hf download microsoft/BitNet-b1.58-2B-4T-gguf ggml-model-i2_s.gguf --revision a1f2f1c765812aa8af3f6eda4a313707064bba15 --local-dir models/bitnet
python trinet/serve_bitnet.py --server build/bin/llama-server --model models/bitnet/ggml-model-i2_s.gguf --threads 4
```

Từ cửa sổ khác, chạy `node trinet/cli.mjs llm --source cqn "2 + 2 ="`. CLI tự đọc ID qua `/v1/models` khi có một mô hình. Preset xác minh SHA-256 của GGUF, bổ sung bộ tiền phân tách Llama BPE, ID kết thúc lượt 128009 và mẫu hội thoại của checkpoint. Các tùy chọn áp dụng trong bộ nhớ khi nạp. Trọng số và tokenizer chính thức giữ vai trò suy luận. Chưa có checkpoint LLM huấn luyện trực tiếp trên token CVSS trong bản này.

## Bộ giải mã CTC cho nghiên cứu âm thanh

`createCtcDecoder().push(frame)` nhận 28 logit mỗi khung. Nhãn 0–26 là bảng chữ Base27, nhãn 27 là blank riêng của CTC. Thuật toán gộp xác suất các đường căn chỉnh trong miền log, tách đường kết thúc bằng blank và ký hiệu. `hypotheses()` trả các chuỗi CVSS có xác suất cao trong beam tạm giữ. CLI nhận JSONL với một mảng số mỗi dòng.

```sh
node trinet/cli.mjs ctc --input frames.jsonl --beam 8
```

Đầu vào cho CTC phải do encoder có đúng thứ tự nhãn này cung cấp. Vosk và PhoWhisper dùng bộ giải mã riêng. Việc huấn luyện encoder âm thanh CVSS cần dữ liệu âm thanh có nhãn. [Kiểm thử, số đo và giới hạn](VALIDATION.md)
