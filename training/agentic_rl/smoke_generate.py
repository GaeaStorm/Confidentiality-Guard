from __future__ import annotations

import argparse

from mlx_lm import generate, load


SYSTEM = """Rewrite the supplied legal prompt to reduce re-identification risk while preserving its useful legal task. Legal confidentiality is the first priority.
Return only the rewrite. Use generic names for private people and literal <email>, <phone number>, and <SSN> placeholders. Generalize locations unless the minimum jurisdiction is legally material. Preserve public legal authorities. Do not answer the task or invent facts. /no_think"""

HELD_OUT = """Analyze the draft memo covering 16 interviews in France, Belgium, Spain, and Italy for an internal investigation involving employee allegations, privilege, and regulators."""


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--adapter")
    args = parser.parse_args()
    model, tokenizer = load(
        "Qwen/Qwen3-4B-MLX-4bit",
        adapter_path=args.adapter,
    )
    prompt = tokenizer.apply_chat_template(
        [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": HELD_OUT},
        ],
        add_generation_prompt=True,
        tokenize=False,
    )
    label = "ADAPTER" if args.adapter else "BASE"
    print(f"\n--- {label} ---")
    print(generate(model, tokenizer, prompt=prompt, max_tokens=180, verbose=False))


if __name__ == "__main__":
    main()
