from __future__ import annotations

import os
from typing import Any

from .evaluator import AgenticEvaluator
from .local_client import LocalChatClient


def _completion_text(completion: Any) -> str:
    if isinstance(completion, str):
        return completion
    if isinstance(completion, list) and completion:
        last = completion[-1]
        if isinstance(last, dict) and isinstance(last.get("content"), str):
            return last["content"]
    raise TypeError(f"Unsupported completion value: {type(completion)!r}")


def build_agentic_reward(evaluator: AgenticEvaluator | None = None):
    evaluator = evaluator or AgenticEvaluator(
        LocalChatClient(base_url=os.environ.get("CG_EVALUATOR_URL", "http://127.0.0.1:8080"))
    )

    def agentic_reward(
        completions: list[Any],
        source_prompt: list[str],
        sensitive_terms: list[list[str]],
        material_terms: list[list[str]] | None = None,
        expected_placeholders: list[list[str]] | None = None,
        **_: Any,
    ) -> list[float]:
        if not (len(completions) == len(source_prompt) == len(sensitive_terms)):
            raise ValueError("Reward inputs must have the same length.")
        material_terms = material_terms or [[] for _ in completions]
        expected_placeholders = expected_placeholders or [[] for _ in completions]
        return [
            evaluator.evaluate(source, _completion_text(completion), terms, material, placeholders).reward
            for completion, source, terms, material, placeholders in zip(
                completions,
                source_prompt,
                sensitive_terms,
                material_terms,
                expected_placeholders,
            )
        ]

    agentic_reward.__name__ = "agentic_output_equivalence_reward"
    return agentic_reward
