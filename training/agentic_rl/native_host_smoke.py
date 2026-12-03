from __future__ import annotations

import json
import struct
import subprocess
from pathlib import Path
from typing import Any, BinaryIO


def send(stream: BinaryIO, message: dict[str, Any]) -> None:
    payload = json.dumps(message).encode("utf-8")
    stream.write(struct.pack("<I", len(payload)) + payload)
    stream.flush()


def receive(stream: BinaryIO) -> dict[str, Any]:
    header = stream.read(4)
    if len(header) != 4:
        raise RuntimeError("Native host returned no framed response.")
    (length,) = struct.unpack("<I", header)
    payload = stream.read(length)
    if len(payload) != length:
        raise RuntimeError("Native host returned a truncated response.")
    response = json.loads(payload)
    if not isinstance(response, dict):
        raise RuntimeError("Native host returned an invalid response.")
    return response


def main() -> None:
    training_dir = Path(__file__).resolve().parents[1]
    process = subprocess.Popen(
        [str(training_dir / "run_native_model_host.sh")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    )
    assert process.stdin is not None and process.stdout is not None
    try:
        send(process.stdin, {"id": 1, "type": "ping"})
        ping = receive(process.stdout)
        if ping.get("ok") is not True or ping.get("loaded") is not False:
            raise RuntimeError(str(ping))
        send(process.stdin, {"id": 2, "type": "load"})
        started = receive(process.stdout)
        if started != {"id": 2, "ok": True, "loaded": True}:
            raise RuntimeError(str(started))
        send(process.stdin, {"id": 3, "type": "ping"})
        ready = receive(process.stdout)
        if ready.get("id") != 3 or ready.get("loaded") is not True:
            raise RuntimeError(str(ready))
        print("Native model loaded and ready.", flush=True)
        send(process.stdin, {
            "id": 4,
            "type": "chat",
            "messages": [
                {"role": "system", "content": "Return only a concise privacy-preserving rewrite. /no_think"},
                {"role": "user", "content": "Alice Smith emailed alice@example.com. Draft a reply."},
            ],
            "temperature": 0.0,
            "max_tokens": 80,
            "repetition_penalty": 1.1,
        })
        response = receive(process.stdout)
        if response.get("ok") is not True or not response.get("text"):
            raise RuntimeError(str(response))
        print(response["text"])
    finally:
        process.stdin.close()
        process.wait(timeout=10)


if __name__ == "__main__":
    main()
