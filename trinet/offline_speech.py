"""Optional CPU speech backends. Only CQN and audio cross the model boundary."""
import argparse
import ctypes as ct
import io
import json
import os
from pathlib import Path
import sys
import wave


def espeak_wav(text):
    import espeakng_loader

    lib = ct.CDLL(espeakng_loader.get_library_path())
    callback_type = ct.CFUNCTYPE(ct.c_int, ct.POINTER(ct.c_short), ct.c_int, ct.c_void_p)
    lib.espeak_Initialize.argtypes = [ct.c_int, ct.c_int, ct.c_char_p, ct.c_int]
    lib.espeak_SetSynthCallback.argtypes = [callback_type]
    lib.espeak_SetVoiceByName.argtypes = [ct.c_char_p]
    lib.espeak_Synth.argtypes = [ct.c_void_p, ct.c_size_t, ct.c_uint, ct.c_int,
                                 ct.c_uint, ct.c_uint, ct.POINTER(ct.c_uint), ct.c_void_p]
    # AUDIO_OUTPUT_SYNCHRONOUS delivers PCM on the calling thread.
    rate = lib.espeak_Initialize(2, 0, os.fsencode(espeakng_loader.get_data_path()), 0)
    if rate <= 0:
        raise RuntimeError("eSpeak NG initialization failed.")
    pcm = bytearray()

    @callback_type
    def receive(samples, count, events):
        if samples and count:
            pcm.extend(ct.string_at(samples, count * 2))
        return 0

    try:
        lib.espeak_SetSynthCallback(receive)
        if lib.espeak_SetVoiceByName(b"vi") != 0:
            raise RuntimeError("Vietnamese eSpeak voice is unavailable.")
        data = ct.create_string_buffer(text.encode("utf-8"))
        if lib.espeak_Synth(data, ct.sizeof(data), 0, 1, 0, 1, None, None) != 0 or not pcm:
            raise RuntimeError("Vietnamese synthesis produced no PCM.")
    finally:
        lib.espeak_Terminate()
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        if sys.byteorder == "big":
            pcm[0::2], pcm[1::2] = pcm[1::2], pcm[0::2]
        wav.writeframes(pcm)
    return out.getvalue()


def piper_wav(text, path):
    import onnxruntime
    onnxruntime.disable_telemetry_events()
    from piper import PiperVoice

    voice = PiperVoice.load(str(path), use_cuda=False)
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        voice.synthesize_wav(text, wav)
    return out.getvalue()


def load_asr(engine, model_dir, threads=4):
    if not model_dir.is_dir():
        raise ValueError("Supply a local model directory.")
    if engine == "vosk":
        import vosk
        vosk.SetLogLevel(-1)
        return vosk.Model(str(model_dir))
    import onnxruntime
    onnxruntime.disable_telemetry_events()
    from faster_whisper import BatchedInferencePipeline, WhisperModel
    if threads < 1 or not all((model_dir / f).is_file() for f in ("model.bin", "tokenizer.json")):
        raise ValueError("PhoWhisper needs local CTranslate2 weights, tokenizer.json and positive threads.")
    model = WhisperModel(str(model_dir), device="cpu", compute_type="int8",
                         cpu_threads=threads, local_files_only=True)
    return BatchedInferencePipeline(model=model)


def recognize_vosk(model, rate, chunks):
    import vosk
    recognizer = vosk.KaldiRecognizer(model, rate)
    recognizer.SetWords(True)
    segments = []
    for chunk in chunks:
        if recognizer.AcceptWaveform(chunk):
            segments.append(json.loads(recognizer.Result()))
    segments.append(json.loads(recognizer.FinalResult()))
    return {"text": " ".join(s["text"] for s in segments if s["text"]),
            "words": [w for s in segments for w in s.get("result", [])]}


def recognize_whisper(model, audio):
    # Decode each speech chunk once. On short clips repeated timestamp seeking
    # can decode the padded tail and append unrelated speech to a valid transcript.
    segments, _ = model.transcribe(audio, language="vi", task="transcribe", beam_size=3, batch_size=1,
                                   vad_filter=True, temperature=0.0, condition_on_previous_text=False,
                                   word_timestamps=True)
    text, words = [], []
    for segment in segments:
        if segment.text.strip():
            text.append(segment.text.strip())
        for word in segment.words or []:
            words.append(dict(word=word.word.strip(), start=word.start, end=word.end, conf=word.probability))
    return {"text": " ".join(text), "words": words}


def transcribe(engine, model, path):
    if engine == "phowhisper":
        return recognize_whisper(model, str(path))
    with wave.open(str(path), "rb") as wav:
        if wav.getparams()[:2] != (1, 2) or wav.getcomptype() != "NONE":
            raise ValueError("Vosk expects mono PCM16 WAV.")
        return recognize_vosk(model, wav.getframerate(), iter(lambda: wav.readframes(4000), b""))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    tts = sub.add_parser("tts")
    tts.add_argument("--piper", type=Path)
    stt = sub.add_parser("stt")
    stt.add_argument("model", type=Path)
    stt.add_argument("wav", type=Path)
    stt.add_argument("--engine", choices=["vosk", "phowhisper"], default="vosk")
    stt.add_argument("--threads", type=int, default=4)
    args = p.parse_args()
    # Native libraries can write diagnostics directly to fd 1.
    with os.fdopen(os.dup(sys.stdout.fileno()), "wb") as out:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        if args.command == "tts":
            text = sys.stdin.buffer.read().decode("utf-8")
            if not text.strip() or "\0" in text:
                raise ValueError("Supply nonempty CQN without NUL.")
            out.write(piper_wav(text, args.piper) if args.piper else espeak_wav(text))
        else:
            model = load_asr(args.engine, args.model, args.threads)
            result = transcribe(args.engine, model, args.wav)
            out.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    try:
        main()
    except (ImportError, OSError, EOFError, ValueError, RuntimeError, wave.Error) as error:
        sys.exit(str(error))
