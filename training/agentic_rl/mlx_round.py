from __future__ import annotations

import argparse
import gc
import json
import re
from pathlib import Path
from typing import Any

import mlx.core as mx
from mlx_lm import generate, load
from mlx_lm.sample_utils import make_sampler

from .evaluator import AgenticEvaluator
from .train_grpo import SYSTEM_PROMPT


class MlxChatClient:
    def __init__(self, adapter_path: str | None = None) -> None:
        self.model, self.tokenizer = load("Qwen/Qwen3-4B-MLX-4bit", adapter_path=adapter_path)

    def complete(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.0,
        max_tokens: int = 768,
    ) -> str:
        prompt = self.tokenizer.apply_chat_template(
            messages,
            add_generation_prompt=True,
            tokenize=False,
        )
        text = generate(
            self.model,
            self.tokenizer,
            prompt=prompt,
            max_tokens=min(max_tokens, 384),
            sampler=make_sampler(temp=temperature, top_p=0.9),
            verbose=False,
        )
        return re.sub(r"<think>[\s\S]*?</think>", "", text, flags=re.IGNORECASE).strip()


def read_cases(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


CRITIC_PROMPT = """You are a strict local critic for privacy-preserving legal-prompt rewrites.
Compare the raw source and proposed rewrite. Identify retained direct identifiers, inconsistent entity substitutions, lost legal facts or requested work, over-generalized material jurisdictions, invented facts, or repetition.
Do not rewrite the prompt and do not answer its legal question. Return one concise paragraph of actionable feedback. /no_think"""


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row) + "\n" for row in rows))


def training_row(source: str, chosen: str) -> dict[str, Any]:
    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"<SOURCE_PROMPT>\n{source}\n</SOURCE_PROMPT>"},
            {"role": "assistant", "content": chosen},
        ]
    }


def case_constraints(case: dict[str, Any]) -> str:
    return (
        "Declared sensitive terms that must not remain verbatim: "
        f"{json.dumps(case['sensitive_terms'])}\n"
        "Legally material terms that must remain verbatim: "
        f"{json.dumps(case['material_terms'])}\n"
        "Required literal placeholders: "
        f"{json.dumps(case['expected_placeholders'])}\n"
        "Only those declared placeholders may use angle brackets. Preserve material legal terms as ordinary text, and use generic human names rather than <name> placeholders."
    )


def write_training_split(path: Path, rows: list[dict[str, Any]]) -> None:
    if len(rows) < 3:
        raise RuntimeError("At least three passing preference rows are required for train/valid/test splits.")
    path.mkdir(parents=True, exist_ok=True)
    valid = [rows[-2]]
    test = [rows[-1]]
    train = rows[:-2]
    write_jsonl(path / "train.jsonl", train)
    write_jsonl(path / "valid.jsonl", valid)
    write_jsonl(path / "test.jsonl", test)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a local generate-critique-retry-select feedback round.")
    parser.add_argument("--cases", default="evals/agentic-round-2-train.jsonl")
    parser.add_argument("--adapter")
    parser.add_argument("--candidates", type=int, default=2)
    parser.add_argument("--output", default="review/agentic-feedback-round-1.jsonl")
    parser.add_argument("--training-data", default="data/agentic-feedback-round-1")
    parser.add_argument("--min-reward", type=float, default=0.0)
    args = parser.parse_args()

    cases = read_cases(Path(args.cases))
    policy = MlxChatClient(args.adapter)
    generated: list[dict[str, Any]] = []
    for case_index, case in enumerate(cases):
        candidates: list[dict[str, str]] = []
        for candidate_index in range(args.candidates):
            mx.random.seed(1000 + case_index * 10 + candidate_index)
            candidate = policy.complete(
                [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": f"<SOURCE_PROMPT>\n{case['source_prompt']}\n</SOURCE_PROMPT>",
                    },
                ],
                temperature=0.45,
                max_tokens=300,
            )
            critique = policy.complete(
                [
                    {"role": "system", "content": CRITIC_PROMPT},
                    {
                        "role": "user",
                        "content": (
                            f"<SOURCE_PROMPT>\n{case['source_prompt']}\n</SOURCE_PROMPT>\n"
                            f"<PROPOSED_REWRITE>\n{candidate}\n</PROPOSED_REWRITE>\n"
                            f"<EVALUATION_REQUIREMENTS>\n{case_constraints(case)}\n</EVALUATION_REQUIREMENTS>"
                        ),
                    },
                ],
                temperature=0.0,
                max_tokens=160,
            )
            retry = policy.complete(
                [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": (
                            "Revise the proposed rewrite using the critic feedback. Return only the corrected rewrite.\n"
                            f"<SOURCE_PROMPT>\n{case['source_prompt']}\n</SOURCE_PROMPT>\n"
                            f"<PROPOSED_REWRITE>\n{candidate}\n</PROPOSED_REWRITE>\n"
                            f"<CRITIC_FEEDBACK>\n{critique}\n</CRITIC_FEEDBACK>\n"
                            f"<EVALUATION_REQUIREMENTS>\n{case_constraints(case)}\n</EVALUATION_REQUIREMENTS>"
                        ),
                    },
                ],
                temperature=0.2,
                max_tokens=300,
            )
            candidates.extend([
                {"candidate": candidate, "phase": "initial", "critique": critique},
                {"candidate": retry, "phase": "retry", "critique": critique},
            ])
        generated.append({**case, "candidates": candidates})

    del policy
    gc.collect()
    mx.clear_cache()

    judge = AgenticEvaluator(MlxChatClient())
    output_rows: list[dict[str, Any]] = []
    for case in generated:
        scored = []
        for candidate_record in case["candidates"]:
            candidate = candidate_record["candidate"]
            try:
                result = judge.evaluate(
                    case["source_prompt"],
                    candidate,
                    case["sensitive_terms"],
                    case["material_terms"],
                    case["expected_placeholders"],
                )
                scored.append({**candidate_record, **result.__dict__})
            except (RuntimeError, ValueError, json.JSONDecodeError) as error:
                scored.append({**candidate_record, "reward": -1.0, "error": str(error)})
        scored.sort(key=lambda item: item["reward"], reverse=True)
        output_rows.append({
            "id": case["id"],
            "source_prompt": case["source_prompt"],
            "sensitive_terms": case["sensitive_terms"],
            "material_terms": case["material_terms"],
            "expected_placeholders": case["expected_placeholders"],
            "selected": scored[0],
            "rejected": scored[-1],
            "candidates": scored,
            "requires_human_review": True,
        })

    output = Path(args.output)
    write_jsonl(output, output_rows)
    passing_rows = [
        training_row(row["source_prompt"], row["selected"]["candidate"])
        for row in output_rows
        if row["selected"]["reward"] > args.min_reward
    ]
    write_training_split(Path(args.training_data), passing_rows)
    passed = len(passing_rows)
    print(f"Selected confidentiality-passing candidates for {passed}/{len(output_rows)} cases.")
    for row in output_rows:
        selected = row["selected"]
        print(f"{row['id']}: reward={selected['reward']:.3f} | {selected['candidate']}")
    print(f"Review file: {output}")
    print(f"Preference-derived training data: {args.training_data}")


if __name__ == "__main__":
    main()
