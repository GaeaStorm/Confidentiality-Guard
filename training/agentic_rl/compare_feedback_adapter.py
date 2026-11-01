from __future__ import annotations

import argparse
import gc
import json
from pathlib import Path
from typing import Any

import mlx.core as mx

from .evaluator import AgenticEvaluator
from .mlx_round import MlxChatClient, read_cases
from .train_grpo import SYSTEM_PROMPT


def generate(cases: list[dict[str, Any]], adapter: str | None) -> dict[str, str]:
    client = MlxChatClient(adapter)
    outputs = {
        case["id"]: client.complete(
            [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": f"<SOURCE_PROMPT>\n{case['source_prompt']}\n</SOURCE_PROMPT>"},
            ],
            temperature=0.0,
            max_tokens=384,
        )
        for case in cases
    }
    del client
    gc.collect()
    mx.clear_cache()
    return outputs


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare base and feedback-trained adapters on frozen regressions.")
    parser.add_argument("--cases", default="evals/held-out-regressions.jsonl")
    parser.add_argument("--adapter", default="artifacts/mlx-qwen3-4b-agentic-feedback-r1")
    parser.add_argument("--output", default="review/agentic-feedback-r1-heldout.json")
    args = parser.parse_args()

    cases = read_cases(Path(args.cases))
    generations = {
        "base": generate(cases, None),
        "adapter": generate(cases, args.adapter),
    }
    judge = AgenticEvaluator(MlxChatClient())
    rows: list[dict[str, Any]] = []
    for case in cases:
        comparisons: dict[str, Any] = {}
        for label in ("base", "adapter"):
            candidate = generations[label][case["id"]]
            result = judge.evaluate(
                case["source_prompt"],
                candidate,
                case["sensitive_terms"],
                case["material_terms"],
                case["expected_placeholders"],
            )
            comparisons[label] = {"candidate": candidate, **result.__dict__}
        rows.append({"id": case["id"], "comparisons": comparisons})

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(rows, indent=2))
    for row in rows:
        print(row["id"])
        for label, result in row["comparisons"].items():
            print(f"  {label}: reward={result['reward']:.3f} leaks={result['critical_leak_count']} unexpected_placeholders={result['unexpected_placeholder_count']}")
            print(f"    {result['candidate']}")
    print(f"Comparison file: {output}")


if __name__ == "__main__":
    main()
