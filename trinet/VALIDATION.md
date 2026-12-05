# Kiểm chứng TriNet v0.1

Các phép thử dưới đây chạy trên Linux x86-64, AMD EPYC 9V74, Node 24.22.3 và Python 3.12.16. Mã lõi JavaScript có thể kiểm thử bằng Node 22 trở lên. Bộ chuyển đổi và trọng số được nạp từ tệp cục bộ.

## Văn bản và ngữ âm

| Phép thử | Kết quả |
|---|---|
| Audit-Safe 5.0.0 | 758 hàng vần gốc, 324 + 12 mục vá, 56 nhóm mơ hồ và 5 nhóm va chạm trọng yếu. |
| Bảng `registry-v1.tsv` | 19.440/19.440 mã CVSS giải đúng cách viết Quốc ngữ mặc định của B27-G2P. Từng chuỗi Quốc ngữ đó được mã hóa thành token rồi khôi phục nguyên văn. Các ca có nhiều cách viết vẫn giữ danh sách ứng viên. |
| Phát âm | `Toiy iwy tizb Vidf` trả bốn cách đọc SEA. Với `mỳ`, từ điển phiên âm theo `mì` nên TriNet trả `spelling_mismatch` và để trống phiên âm. Phép đối chiếu 19.440 mã chỉ đo chính tả. |
| Base27 và CTC | Đối chiếu đủ 27 bộ ba trit. Xác suất của bộ giải mã CTC khớp phép liệt kê tất cả đường căn chỉnh trong bài thử ngắn, gồm nhãn lặp trước và sau blank. |
| Cache | 100 lượt trên ba câu có lặp âm tiết, kiểm tra toàn bộ IR bằng nhau. P50 của cả ba câu đạt 0,296 ms khi tắt cache và 0,039 ms khi cache đã nóng, nhanh hơn 7,57 lần trong phép đo này. |

Chạy từ thư mục gốc. Các ca tích hợp dùng `CVNSS_CONVERTER` và/hoặc `B27_G2P_DIR`. Khi thiếu các đường dẫn này, bộ kiểm thử công khai ghi rõ ca bị bỏ qua.

```sh
node --test trinet/test/*.test.mjs
python -m unittest discover -s trinet/test -p "test_*.py"
node trinet/benchmark.mjs
node trinet/benchmark.mjs corpus.txt 100
```

### Đối chiếu Studio

`studio.test.mjs` đọc 19.440 dòng của `registry-v1.tsv` và 1.303 dòng của `ambiguity.jsonl` ở bản B27-G2P `41c727e`. Ở chiều CVSS sang Quốc ngữ, bảng tra Studio và lõi chạy Audit-Safe 5.0 trùng cách viết mặc định, danh sách ứng viên theo thứ tự và cờ va chạm trên cả 19.440 dòng.

Hai phép đo chiều ngược dùng mỗi dòng một lần, kể cả cách viết lặp lại. Có 153 dòng đổi mã khi đi từ mã gốc qua cách viết mặc định rồi tra ngược bằng bảng Studio. Ở 65 dòng, khi nhập cùng cách viết mặc định, kết quả của bảng tra Studio khác kết quả của lõi chạy Audit-Safe. Ví dụ bảng tra đưa `ýc` về `ic`, còn lõi giữ nguyên `ýc`. Phép thử khôi phục **Quốc ngữ qua token** dùng đúng chế độ đã tạo token và khớp cả 19.440 dòng.

CI kiểm tra hai bảng, các câu mẫu, đồ thị, JSON, chọn cách viết và giao diện ở chiều rộng 320, 390, 820 và 1.440 px. Ca trình duyệt mô phỏng dịch vụ nhận dạng để kiểm tra thao tác bật mic và duyệt bản chép. Các phép đo STT bên dưới dùng backend Python riêng.

## Nhận dạng tiếng Việt trên FLEURS

Dùng tệp `vi_vn/test/0000.parquet` có 857 bản ghi. Hai nhóm dưới đây lấy theo đúng thứ tự hàng trong tệp. Mỗi clip là một lần nhận dạng độc lập. Cả hai backend nhận cùng dữ liệu mono 16 kHz đã lượng tử hóa PCM16. Điểm số cộng số phép sửa trên cả nhóm trước khi chia cho độ dài tham chiếu. Văn bản được đưa về NFC và chữ thường. Dấu câu trở thành ranh giới. WER dùng đơn vị cách nhau bởi khoảng trắng, CER bỏ khoảng trắng và giữ dấu tiếng Việt.

| Hàng FLEURS (đếm từ 0) | Backend CPU | WER | CER |
|---|---|---:|---:|
| 0–19 | Vosk small-vn-0.4 | 316/582 (54,30%) | 947/2007 (47,18%) |
| 0–19 | PhoWhisper-small INT8 | 53/582 (9,11%) | 126/2007 (6,28%) |
| 20–39 | Vosk small-vn-0.4 | 380/591 (64,30%) | 1158/2076 (55,78%) |
| 20–39 | PhoWhisper-small INT8 | 77/591 (13,03%) | 165/2076 (7,95%) |
| **0–39** | **Vosk small-vn-0.4** | **696/1173 (59,34%)** | **2105/4083 (51,56%)** |
| **0–39** | **PhoWhisper-small INT8** | **130/1173 (11,08%)** | **291/4083 (7,13%)** |

Ở 20 bản ghi đầu, PhoWhisper INT8 với cách giải mã tuần tự ban đầu có 307 lỗi trên 582 đơn vị cách trắng, WER 52,75%. Khi xử lý một câu ngắn, mô hình đôi lúc đọc tiếp vùng đệm và sinh thêm lời. Bản hiện hành dùng Silero VAD đi kèm faster-whisper, xử lý từng đoạn tiếng nói một lần, batch 1, beam 3 và 4 luồng CPU. Cấu hình được giữ cố định cho các hàng 20–39. Hai nhóm liền kề trong một bộ dữ liệu chưa đủ để suy rộng ra hội thoại tự do, tiếng ồn hoặc từng phương ngữ.

```sh
python -m pip install -r trinet/requirements-speech.txt
python -m pip install pyarrow scipy huggingface_hub
hf download google/fleurs vi_vn/test/0000.parquet --repo-type dataset --revision 168de341b3db6859a9bac1c50a2ef5e3b47647e0 --local-dir datasets/fleurs
python trinet/evaluate_asr.py models/pho --engine phowhisper --fleurs datasets/fleurs/vi_vn/test/0000.parquet --offset 0 --limit 20
python trinet/evaluate_asr.py models/vosk-model-small-vn-0.4 --fleurs datasets/fleurs/vi_vn/test/0000.parquet --offset 0 --limit 20
```

Đổi `--offset 0` thành `--offset 20` để đo nhóm tiếp theo. Bỏ `--limit` để đo tới hết. Đối với ngữ liệu riêng, truyền `--manifest test.jsonl`, mỗi dòng có dạng `{"wav":"audio/001.wav","text":"Bến Tre"}`. Tệp WAV trong manifest dùng đường dẫn tương đối so với manifest.

| Tài nguyên đối chiếu | SHA-256 |
|---|---|
| Google FLEURS, Vietnamese test parquet | `65325be18bef84bb97b5bad1145958ae752919bb0b6696e7cfa8409ef5c46c77` |
| Vosk small-vn-0.4, ZIP | `efe5c8494212110471a79befc48c79da679e5b1fc52a4ffb500222ff86d622e5` |
| PhoWhisper-small CTranslate2 INT8, model.bin | `25c9e77010ce22372d6c12831d2f33fb1a86bdceb9fa9cd41f4596fd37b71db1` |
| Piper VAIS1000 medium, ONNX | `0567643f67b8329a46b3f0b549befc58e1e7e21ef558677768068d23a41d8471` |
| Piper VAIS1000 medium, ONNX JSON | `19240ab1eb13e5eb9c7dd00f9d1de5db08ff88d591c5008cbd24f1a25f51e13a` |

FLEURS do Google công bố theo CC BY 4.0. PhoWhisper của Thanh-Thien Le, Linh The Nguyen và Dat Quoc Nguyen có bài báo tại ICLR 2024 Tiny Papers. Thử nghiệm dùng bản chuyển INT8 của cộng đồng. Dữ liệu và trọng số được tải riêng. [FLEURS](https://huggingface.co/datasets/google/fleurs) · [PhoWhisper](https://github.com/VinAIResearch/PhoWhisper) · [Danh mục Vosk](https://alphacephei.com/vosk/models)

## Tổng hợp tiếng nói

Piper VAIS1000 và eSpeak NG đều tạo WAV PCM16 mono 22.050 Hz trên CPU. Đã chạy cả lệnh `tts` và `stt` với socket bị khóa ở cấp tiến trình. Trong lần thử `Toiy iwy tizb Vidf.`, Piper đọc văn bản Quốc ngữ do TriNet cung cấp, PhoWhisper nhận lại bốn từ “tôi yêu tiếng việt.” kèm thời gian. Độ trùng của một câu chỉ xác nhận luồng xử lý. Chưa đo MOS hoặc chấm chất lượng thanh điệu bằng người nghe. Phần Orbiq đã kiểm hợp đồng HTTP bằng máy chủ kiểm thử, còn tổng hợp bằng trọng số Drama-3 trên CUDA chưa được đo.

## BitNet I2_S thực

Đã biên dịch `llama-server` từ nền tảng bitnet.cpp `0b341e582afbf9e1011f24744b554c96a3477eb5`, dùng submodule llama.cpp `390c307752ab78fd8189f359d6954c9ba1be74af`. Máy chủ đã nạp checkpoint Microsoft 1.187.801.280 byte, SHA-256 `4221b252fdd5fd25e15847adfeb5ee88886506ba50b8a34548374492884c2162`, chạy CPU với 4 luồng và context 1.024 trong phép thử.

GGUF này thiếu `tokenizer.ggml.pre` và lưu mẫu hội thoại khác với `tokenizer_config.json` của bản tham chiếu. Preset chỉ áp dụng cho đúng SHA-256 trên. Bốn mẫu hội thoại và tám chuỗi ID, gồm trường hợp có/không thêm token đặc biệt, khớp tokenizer Microsoft. Có thể chạy phép đối chiếu độc lập sau khi khởi động server theo README.

```sh
python -m pip install tokenizers huggingface_hub
hf download microsoft/bitnet-b1.58-2B-4T tokenizer.json --revision 04c3b9ad9361b824064a1f25ea60a8be9599b127 --local-dir models/reference
python trinet/check_bitnet.py models/reference/tokenizer.json
node trinet/cli.mjs llm --temperature 0 --max-tokens 40 "2 + 2 ="
node trinet/cli.mjs llm --source cvss --temperature 0 --max-tokens 40 "Traz loik bagk tizb Vidf. Thuz doy cuaz Vidf Nam lal jil?"
```

Phép tính trả về 4. Câu hỏi thứ hai giải mã chính xác thành “Trả lời bằng tiếng Việt. Thủ đô của Việt Nam là gì?”. Checkpoint lặp từ “Đôi” đến giới hạn 40 token. Log của lần này ghi 18,92 token sinh/giây. Đó là một lần chạy trên phần cứng nêu trên. Kết quả xác nhận khả năng gọi backend bằng đầu vào CVSS và cho thấy hạn chế trả lời tiếng Việt của checkpoint. Chưa đánh giá GPU hoặc huấn luyện mô hình ngôn ngữ và âm học mới trong bản này.

## Nền tảng đối chiếu

Các hợp đồng tham khảo đã được kiểm tra tại các bản mã sau. Phần mở rộng TriNet tuân giấy phép MIT của kho. Converter độc quyền, các bộ dữ liệu, công cụ và trọng số bên ngoài có điều kiện riêng.

- [Microsoft BitNet](https://github.com/microsoft/BitNet/tree/0b341e582afbf9e1011f24744b554c96a3477eb5) · [GGUF chính thức](https://huggingface.co/microsoft/bitnet-b1.58-2B-4T-gguf)
- [trit-engine, giao diện BitNet và giọng nói](https://github.com/xulytiengviet/trit-engine/tree/5585f1b91133a9aa51e2148608e7eda4fec56864/vnt)
- [Student, thứ tự ký hiệu Base27](https://github.com/xulytiengviet/Student/blob/837ef5341e7a2d3f28835ab7cd8d1edeceb518b6/base27.py)
- [B27-G2P, bảng đối chiếu âm tiết](https://github.com/xulytiengviet/B27-G2P/tree/41c727e6f26df0cf50de259ace1e0553fe2646f5)
