"""CPU profile for the Microsoft BitNet-b1.58-2B-4T I2_S GGUF."""
import argparse
import hashlib
from pathlib import Path
import subprocess

GGUF_SHA256 = "4221b252fdd5fd25e15847adfeb5ee88886506ba50b8a34548374492884c2162"
CHAT = ("{% for m in messages %}{{ m.role|capitalize }}: {{ m.content|trim }}<|eot_id|>"
        "{% endfor %}{% if add_generation_prompt %}Assistant: {% endif %}")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--server", required=True, type=Path, help="llama-server built from this repository")
    p.add_argument("--model", required=True, type=Path)
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--ctx-size", type=int, default=2048)
    p.add_argument("--port", type=int, default=8091)
    args = p.parse_args()
    if args.threads < 1 or args.ctx_size < 1 or not 1 <= args.port <= 65535:
        p.error("Invalid threads, context size or port.")
    with args.model.open("rb") as f:
        digest = hashlib.sha256()
        for chunk in iter(lambda: f.read(4 * 1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != GGUF_SHA256:
        p.error("This tokenizer preset applies only to the pinned Microsoft GGUF.")
    args = [str(args.server.resolve()), "-m", str(args.model), "-a", "trinet-i2s", "-ngl", "0",
            "-t", str(args.threads), "-c", str(args.ctx_size), "--parallel", "1",
            "--host", "127.0.0.1", "--port", str(args.port), "--jinja", "--chat-template", CHAT,
            "--override-kv", "tokenizer.ggml.pre=str:llama-bpe,tokenizer.ggml.eos_token_id=int:128009"]
    return subprocess.run(args).returncode


if __name__ == "__main__":
    raise SystemExit(main())
