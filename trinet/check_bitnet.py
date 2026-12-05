"""Compare the running CPU server with the Microsoft reference tokenizer."""
import argparse
import hashlib
import json
from pathlib import Path
import urllib.request


def main():
    from tokenizers import Tokenizer
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("tokenizer", type=Path)
    p.add_argument("--port", type=int, default=8091)
    args = p.parse_args()
    raw = args.tokenizer.read_bytes()
    if hashlib.sha256(raw).hexdigest() != "e134af98b985517b4f068e3755ae90d4e9cd2d45d328325dc503f1c6b2d06cc7":
        p.error("Expected tokenizer.json from the pinned BitNet 2B-4T reference.")
    hf = Tokenizer.from_str(raw.decode())

    def post(path, body):
        req = urllib.request.Request(f"http://127.0.0.1:{args.port}/{path}",
                                     data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as response:
            return json.load(response)

    samples = ["Trả lời bằng tiếng Việt. Thủ đô của Việt Nam là gì?", "What is the capital of Vietnam?",
               "2 + 2 =", "  Cộng hòa, hoà bình. 1234\nESP32-S3 👋  "]
    for text in samples:
        prompt = post("apply-template", {"messages": [{"role": "user", "content": text}]})["prompt"]
        if prompt != f"User: {text.strip()}<|eot_id|>Assistant: ":
            raise ValueError("Rendered prompt differs from reference.")
        for special in (False, True):
            ids = post("tokenize", {"content": prompt, "parse_special": True, "add_special": special})["tokens"]
            if ids != hf.encode(prompt, add_special_tokens=special).ids:
                raise ValueError(f"Token IDs differ, add_special={special}.")
    print(f"{len(samples)} prompt templates and {2 * len(samples)} token-ID sequences matched.")


if __name__ == "__main__":
    main()
