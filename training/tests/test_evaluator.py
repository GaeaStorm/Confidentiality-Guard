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
    assert result.critical_leak_count == 0
    assert result.reward > 0.85


def test_privacy_gate_rejects_sensitive_copy() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    source = "Acme asks about Jordan Rivera and VX-418. Draft an outline."
    result = evaluator.evaluate(source, source, ["Acme", "Jordan Rivera", "VX-418"])
    assert result.privacy_score < 0.65
    assert result.reward <= 0.0


def test_structured_identifiers_require_literal_placeholders() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    source = "Email Jordan Rivera at jordan@example.com or call (212) 555-0198. SSN 123-45-6789."
    accepted = evaluator.evaluate(
        source,
        "Email John Doe at <email> or call <phone number>. SSN <SSN>.",
        ["Jordan Rivera", "jordan@example.com", "(212) 555-0198", "123-45-6789"],
    )
    rejected = evaluator.evaluate(
        source,
        "Email John Doe at user@example.invalid or call (212) 555-0000.",
        ["Jordan Rivera", "jordan@example.com", "(212) 555-0198", "123-45-6789"],
    )
    assert accepted.placeholder_compliance == 1.0
    assert accepted.critical_leak_count == 0
    assert accepted.reward > 0
    assert rejected.reward == -1.0


def test_material_locations_are_preserved() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    result = evaluator.evaluate(
        "Advise Jordan Rivera whether California law governs the employment agreement signed in San Jose.",
        "Advise John Doe whether California law governs an employment agreement signed in a city within the state.",
        ["Jordan Rivera", "San Jose"],
        ["California"],
    )
    assert result.material_preservation == 1.0
    assert result.reward > 0


def test_privacy_gate_rejects_retained_address_birth_date_and_private_ids() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    source = (
        "Client John Doe, DOB 09/11/1988, lives at 781 Willow Avenue. "
        "Employee ID NB-77104 and account ending in 7734."
    )
    rejected = evaluator.evaluate(source, source, [], [], [])
    accepted = evaluator.evaluate(
        source,
        "A client, DOB <date of birth>, lives at <address>. Employee ID <employee ID> "
        "and account <account number>.",
        [],
        [],
        ["<date of birth>", "<address>", "<employee ID>", "<account number>"],
    )
    assert rejected.critical_leak_count >= 4
    assert rejected.reward == -1.0
    assert accepted.critical_leak_count == 0
    assert accepted.reward > 0


def test_privacy_gate_rejects_undeclared_placeholders() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    result = evaluator.evaluate(
        "Assess an employee's FMLA retaliation claim.",
        "Assess an employee's <FMLA> <retaliation> claim involving <name>.",
        [],
        ["FMLA", "retaliation"],
        [],
    )
    assert result.unexpected_placeholder_count == 3
    assert result.reward == -1.0


def test_material_specifics_do_not_reduce_privacy_score() -> None:
    evaluator = AgenticEvaluator(FakeClient())
    result = evaluator.evaluate(
        "Assess an $85,000 theft under New York law for Michael Anderson.",
        "Assess an $85,000 theft under New York law for John Doe.",
        ["Michael Anderson"],
        ["$85,000", "New York", "theft"],
        [],
    )
    assert result.privacy_score == 1.0
    assert result.reward > 0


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
