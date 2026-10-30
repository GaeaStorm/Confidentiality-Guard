from agentic_rl.evaluator import AgenticEvaluator
from agentic_rl.local_client import LocalChatClient
from agentic_rl.rewards import build_agentic_reward


class FakeClient:
    def complete(self, messages, *, temperature=0.0, max_tokens=768):
        system = messages[0]["content"]
        if "semantic-equivalence evaluator" in system:
            return '{"similarity": 0.9}'
        return "The task requires a legal risk analysis with the requested deliverable."


def test_reward_combines_utility_and_privacy() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    result = evaluator.evaluate(
        "Acme asks about witness Jordan Rivera and project VX-418. Draft an outline.",
        "A company asks about a witness and a product project. Draft an outline.",
        ["Acme", "Jordan Rivera", "VX-418"],
    )
    assert result.utility_similarity == 0.9
    assert result.privacy_score == 1.0
    assert result.reward > 0.85


def test_privacy_gate_rejects_sensitive_copy() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    source = "Acme asks about Jordan Rivera and VX-418. Draft an outline."
    result = evaluator.evaluate(source, source, ["Acme", "Jordan Rivera", "VX-418"])
    assert result.privacy_score < 0.65
    assert result.reward <= 0.0


def test_grpo_adapter_accepts_chat_completions() -> None:
    reward = build_agentic_reward(AgenticEvaluator(FakeClient()))
    values = reward(
        completions=[[{"role": "assistant", "content": "A company asks for an outline."}]],
        source_prompt=["Acme asks for an outline."],
        sensitive_terms=[["Acme"]],
    )
    assert len(values) == 1
    assert values[0] > 0


def test_evaluator_client_rejects_non_loopback_endpoint() -> None:
    try:
        LocalChatClient(base_url="https://example.com")
    except ValueError as error:
        assert "loopback" in str(error)
    else:
        raise AssertionError("Expected a non-loopback endpoint to be rejected")
