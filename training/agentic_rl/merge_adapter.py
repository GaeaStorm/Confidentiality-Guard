from __future__ import annotations

import argparse


def main() -> None:
    parser = argparse.ArgumentParser(description="Merge a trained LoRA adapter into its base model.")
    parser.add_argument("--base-model", default="Qwen/Qwen3-4B")
    parser.add_argument("--adapter", required=True)
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()

    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    base = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        device_map="cpu",
        torch_dtype="auto",
        low_cpu_mem_usage=True,
    )
    merged = PeftModel.from_pretrained(base, args.adapter).merge_and_unload()
    merged.save_pretrained(args.output_dir, safe_serialization=True)
    AutoTokenizer.from_pretrained(args.base_model).save_pretrained(args.output_dir)


if __name__ == "__main__":
    main()
