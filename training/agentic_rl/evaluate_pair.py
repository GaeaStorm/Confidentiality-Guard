from __future__ import annotations

import argparse
import json
import os

from .evaluator import AgenticEvaluator
from .local_client import LocalChatClient


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate one source/candidate prompt pair with local agents.")
    parser.add_argument("--source", required=True)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--sensitive-term", action="append", default=[])
    args = parser.parse_args()
    evaluator = AgenticEvaluator(
        LocalChatClient(base_url=os.environ.get("CG_EVALUATOR_URL", "http://127.0.0.1:8080"))
    )
    result = evaluator.evaluate(args.source, args.candidate, args.sensitive_term)
    print(json.dumps(result.__dict__, indent=2))


if __name__ == "__main__":
    main()
