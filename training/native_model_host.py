from __future__ import annotations

import contextlib
import json
import os
import re
import struct
import sys
import traceback
from typing import Any, BinaryIO

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("MLX_MPI_LIBNAME", "/dev/null")

HOST_MODEL = os.environ.get("CG_MODEL", "Qwen/Qwen3-4B-MLX-4bit")
MAX_MESSAGE_BYTES = 8 * 1024 * 1024
PROTOCOL_OUT = sys.stdout.buffer


def read_exact(stream: BinaryIO, length: int) -> bytes | None:
    chunks: list[bytes] = []
    remaining = length
    while remaining:
        chunk = stream.read(remaining)
        if not chunk:
            return None
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def read_message(stream: BinaryIO = sys.stdin.buffer) -> dict[str, Any] | None:
    header = read_exact(stream, 4)
    if header is None:
        return None
    (length,) = struct.unpack("<I", header)
    if length <= 0 or length > MAX_MESSAGE_BYTES:
        raise ValueError("Native message size is invalid.")
    payload = read_exact(stream, length)
    if payload is None:
        raise EOFError("Native message ended before its declared length.")
    message = json.loads(payload.decode("utf-8"))
    if not isinstance(message, dict):
        raise ValueError("Native message must be a JSON object.")
    return message


def write_message(message: dict[str, Any], stream: BinaryIO = PROTOCOL_OUT) -> None:
    payload = json.dumps(message, separators=(",", ":")).encode("utf-8")
    stream.write(struct.pack("<I", len(payload)))
    stream.write(payload)
    stream.flush()


class ModelRuntime:
    def __init__(self) -> None:
        self.model: Any | None = None
        self.tokenizer: Any | None = None

    def load(self) -> None:
        if self.model is not None:
            return
        # Native Messaging reserves stdout for framed protocol messages.
        with contextlib.redirect_stdout(sys.stderr):
            from mlx_lm import load

            self.model, self.tokenizer = load(HOST_MODEL)

    def chat(self, request: dict[str, Any]) -> str:
        messages = request.get("messages")
        if not isinstance(messages, list) or not messages:
            raise ValueError("Chat requires a non-empty messages array.")
        clean_messages: list[dict[str, str]] = []
        for message in messages:
            if not isinstance(message, dict):
                raise ValueError("Every chat message must be an object.")
            role = message.get("role")
            content = message.get("content")
            if role not in {"system", "user", "assistant"} or not isinstance(content, str):
                raise ValueError("Every chat message needs a supported role and string content.")
            clean_messages.append({"role": role, "content": content})

        self.load()
        assert self.model is not None and self.tokenizer is not None
        temperature = max(0.0, min(1.5, float(request.get("temperature", 0.2))))
        max_tokens = max(1, min(512, int(request.get("max_tokens", 384))))
        repetition_penalty = max(0.0, min(2.0, float(request.get("repetition_penalty", 1.1))))
        with contextlib.redirect_stdout(sys.stderr):
            from mlx_lm import generate
            from mlx_lm.sample_utils import make_logits_processors, make_sampler

            prompt = self.tokenizer.apply_chat_template(
                clean_messages,
                add_generation_prompt=True,
                tokenize=False,
                enable_thinking=False,
            )
            text = generate(
                self.model,
                self.tokenizer,
                prompt=prompt,
                max_tokens=max_tokens,
                sampler=make_sampler(temp=temperature, top_p=0.9),
                logits_processors=make_logits_processors(repetition_penalty=repetition_penalty),
                verbose=False,
            )
        return re.sub(r"<think>[\s\S]*?</think>", "", text, flags=re.IGNORECASE).strip()


def run() -> None:
    runtime = ModelRuntime()
    while True:
        request = read_message()
        if request is None:
            return
        request_id = request.get("id")
        try:
            request_type = request.get("type")
            if request_type == "ping":
                response = {"id": request_id, "ok": True, "model": HOST_MODEL, "loaded": runtime.model is not None}
            elif request_type == "load":
                runtime.load()
                response = {"id": request_id, "ok": True, "loaded": True}
            elif request_type == "chat":
                response = {"id": request_id, "ok": True, "text": runtime.chat(request)}
            else:
                raise ValueError("Unsupported native model request.")
        except Exception as error:  # Native boundary: return a safe error and keep the host alive.
            traceback.print_exc(file=sys.stderr)
            message = str(error)
            if request_type == "load":
                message = "The local model could not load. Check that the helper and model files are installed."
            response = {"id": request_id, "ok": False, "error": message}
        write_message(response)


if __name__ == "__main__":
    run()
