from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from typing import Any
from urllib.request import Request, urlopen


@dataclass(frozen=True)
class LocalChatClient:
    """Small OpenAI-compatible client that is deliberately restricted to loopback."""

    base_url: str = "http://127.0.0.1:8080"
    timeout_seconds: float = 120.0

    def __post_init__(self) -> None:
        normalized = self.base_url.rstrip("/")
        if normalized not in {"http://127.0.0.1:8080", "http://localhost:8080"} and not (
            normalized.startswith("http://127.0.0.1:")
            or normalized.startswith("http://localhost:")
        ):
            raise ValueError("The evaluator endpoint must be a loopback HTTP address.")
        object.__setattr__(self, "base_url", normalized)

    def _json_request(self, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = Request(
            f"{self.base_url}{path}",
            data=data,
            method="GET" if payload is None else "POST",
            headers={"Content-Type": "application/json"},
        )
        with urlopen(request, timeout=self.timeout_seconds) as response:  # noqa: S310 - loopback is validated above
            return json.loads(response.read().decode("utf-8"))

    @lru_cache(maxsize=1)
    def model_id(self) -> str:
        models = self._json_request("/v1/models").get("data", [])
        for model in models:
            if isinstance(model, dict) and isinstance(model.get("id"), str):
                return model["id"]
        raise RuntimeError("The local server did not report a loaded model.")

    def complete(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.0,
        max_tokens: int = 768,
    ) -> str:
        body = self._json_request(
            "/v1/chat/completions",
            {
                "model": self.model_id(),
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "stream": False,
            },
        )
        try:
            text = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as error:
            raise RuntimeError("The local server returned an invalid chat completion.") from error
        if not isinstance(text, str) or not text.strip():
            raise RuntimeError("The local server returned an empty chat completion.")
        return text.strip()
