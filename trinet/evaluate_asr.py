"""Micro-average WER and NFC CER on Vietnamese speech with both CPU decoders."""
import argparse
import io
from itertools import islice
import json
from pathlib import Path
import unicodedata
from offline_speech import load_asr, recognize_vosk, recognize_whisper, transcribe


def normalize(text):
    text = unicodedata.normalize("NFC", text.lower())
    return " ".join("".join(c if c.isalnum() else " " for c in text).split())


def distance(reference, hypothesis):
    previous = list(range(len(hypothesis) + 1))
    for i, left in enumerate(reference, 1):
        row = [i]
        for j, right in enumerate(hypothesis, 1):
            row.append(min(row[-1] + 1, previous[j] + 1, previous[j - 1] + (left != right)))
        previous = row
    return previous[-1]


def manifest_rows(path, model, engine, offset):
    with path.open(encoding="utf-8") as f:
        for line in islice(f, offset, None):
            row = json.loads(line)
            yield row["text"], transcribe(engine, model, path.parent / row["wav"])["text"]


def fleurs_rows(path, model, engine, offset):
    import numpy as np
    import pyarrow.parquet as pq
    from scipy.io import wavfile

    for batch in pq.ParquetFile(path).iter_batches(batch_size=4, columns=["transcription", "audio"]):
        if offset >= batch.num_rows:
            offset -= batch.num_rows
            continue
        if offset:
            batch = batch.slice(offset)
            offset = 0
        for row in batch.to_pylist():
            rate, signal = wavfile.read(io.BytesIO(row["audio"]["bytes"]))
            if signal.ndim != 1 or rate != 16000:
                raise ValueError("Expected FLEURS mono 16 kHz.")
            if signal.dtype.kind == "f":
                signal = np.rint(signal.clip(-1, 1) * 32768).clip(-32768, 32767).astype("<i2")
            if signal.dtype != np.dtype("<i2"):
                raise ValueError("Unsupported FLEURS WAV encoding.")
            if engine == "vosk":
                chunks = (signal[i:i + 4000].tobytes() for i in range(0, len(signal), 4000))
                result = recognize_vosk(model, rate, chunks)
            else:
                result = recognize_whisper(model, signal.astype(np.float32) / 32768)
            yield row["transcription"], result["text"]


def evaluate(rows):
    samples = word_edits = char_edits = ref_words = ref_chars = 0
    for reference, hypothesis in rows:
        ref, hyp = normalize(reference), normalize(hypothesis)
        words, chars = ref.split(), ref.replace(" ", "")
        ref_words += len(words)
        ref_chars += len(chars)
        word_edits += distance(words, hyp.split())
        char_edits += distance(chars, hyp.replace(" ", ""))
        samples += 1
    if not ref_chars:
        raise ValueError("The evaluation set has no reference text.")
    return dict(samples=samples, word_edits=word_edits, reference_words=ref_words,
                wer=word_edits / ref_words, char_edits=char_edits, reference_chars=ref_chars,
                cer=char_edits / ref_chars)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("model", type=Path)
    p.add_argument("--engine", choices=["vosk", "phowhisper"], default="vosk")
    p.add_argument("--threads", type=int, default=4)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--manifest", type=Path, help="JSONL with wav and text, paths relative to manifest")
    src.add_argument("--fleurs", type=Path, help="Vietnamese test parquet in published row order")
    p.add_argument("--limit", type=int)
    p.add_argument("--offset", type=int, default=0, help="skip rows before decoding")
    args = p.parse_args()
    if args.offset < 0 or (args.limit is not None and args.limit < 1):
        p.error("--offset must be nonnegative and --limit positive")
    model = load_asr(args.engine, args.model, args.threads)
    rows = (fleurs_rows(args.fleurs, model, args.engine, args.offset) if args.fleurs
            else manifest_rows(args.manifest, model, args.engine, args.offset))
    print(json.dumps(evaluate(islice(rows, args.limit)), indent=2))
