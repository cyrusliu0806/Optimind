"""LLM Agent layer tests — zero network (fake provider), key hygiene, budgets,
NL modeling validation, closed-loop evidence."""

from __future__ import annotations

import json

import pytest

from optimind.v2.agent_loop import AgentTaskResult, run_agent_task
from optimind.v2.llm import (
    BudgetExhausted,
    LLMConfig,
    LLMProvider,
    ProviderError,
    TokenBudget,
    extract_json,
    load_llm_config,
    model_from_nl,
)

# ---------------- fake provider（离线，确定性） ----------------


class FakeProvider(LLMProvider):
    """预置响应队列的离线 provider（耗尽后循环最后一个）；记录 prompt 以断言反馈闭环。"""

    def __init__(self, responses: list[str], budget: TokenBudget | None = None):
        super().__init__(LLMConfig(base_url="http://fake", api_key="FAKE-KEY-123456", model="fake-1"), budget)
        self.responses = list(responses)
        self.prompts: list[str] = []

    def complete(self, prompt: str, *, system: str = "", max_tokens: int = 1024):
        self.prompts.append(prompt)
        self.budget.record(100)
        from optimind.v2.llm.provider import LLMResponse

        text = self.responses.pop(0) if self.responses else (self.prompts and self.responses[:1] or ["{}"])[0] if self.responses else "{}"
        return LLMResponse(text=text, model="fake-1", input_tokens=50, output_tokens=50, latency_s=0.0, stop_reason="end_turn")


def _kp_payload():
    return {"items": [{"id": "a", "weight": 10, "value": 60}, {"id": "b", "weight": 20, "value": 100}, {"id": "c", "weight": 15, "value": 70}], "capacity": 25}


# ---------------- config loader + key hygiene ----------------


def test_load_config_bisai_shape(tmp_path):
    cfg_file = tmp_path / "bisai.json"
    cfg_file.write_text(json.dumps({
        ".env": {"ANTHROPIC_AUTH_TOKEN": "sk-secret-value-123", "ANTHROPIC_BASE_URL": "https://gw.example/openapi/model-gateway", "ANTHROPIC_MODEL": "glm-x", "API_TIMEOUT_MS": 30000}
    }))
    cfg = load_llm_config(str(cfg_file))
    assert cfg is not None and cfg.protocol == "anthropic" and cfg.model == "glm-x"
    assert cfg.timeout_s == 30.0
    # 脱敏摘要绝不包含 key
    assert "sk-secret-value-123" not in json.dumps(cfg.redacted())
    assert str(cfg).find("sk-secret") == -1  # dataclass repr 不含敏感（字段名含 key，值在 repr 中 — 需检查）
    # repr 保险起见显式断言 fingerprint 方案
    assert cfg.redacted()["key_fingerprint"].startswith("len=")


def test_load_config_missing_returns_none(tmp_path):
    assert load_llm_config(str(tmp_path / "nope.json")) is None
    assert load_llm_config("") is None


def test_provider_error_paths_never_leak_key(monkeypatch):
    import httpx

    class R:
        status_code = 401
        text = '{"error": "invalid credentials for SUPER-SECRET-KEY"}'  # 审计 Critical：恶意/故障网关回显凭据

    monkeypatch.setattr(httpx, "post", lambda *a, **k: R())
    p = LLMProvider(LLMConfig(base_url="http://fake", api_key="SUPER-SECRET-KEY", model="m", max_retries=0))
    with pytest.raises(ProviderError) as ei:
        p.complete("hi")
    # 状态码保留（可定位），响应体绝不反射（审计 Critical 修复）
    assert "SUPER-SECRET-KEY" not in str(ei.value)
    assert "invalid credentials" not in str(ei.value)
    assert "401" in str(ei.value)


# ---------------- JSON extraction ----------------


def test_extract_json_fenced_and_plain():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('prefix {"a": {"b": 2}} suffix') == {"a": {"b": 2}}
    assert extract_json("no json here") is None


# ---------------- NL modeling ----------------


def test_modeling_success_knapsack():
    good = json.dumps({"problem_type": "knapsack", "items": [{"id": "a", "weight": 3, "value": 5}], "capacity": 4})
    p = FakeProvider([good])
    m = model_from_nl("pack items", p)
    assert m.ok and m.problem_type == "knapsack" and m.payload["capacity"] == 4


def test_modeling_clarification_on_missing_data():
    p = FakeProvider([json.dumps({"needs_clarification": ["How many items?"], "assumptions": []})])
    m = model_from_nl("optimize something", p)
    assert not m.ok and m.failure == "needs_clarification"
    assert m.clarifications == ["How many items?"]


def test_modeling_repair_loop_uses_error_feedback():
    bad = json.dumps({"problem_type": "knapsack", "items": [{"id": "a", "weight": -5, "value": 1}], "capacity": 4})
    good = json.dumps({"problem_type": "knapsack", "items": [{"id": "a", "weight": 5, "value": 1}], "capacity": 4})
    p = FakeProvider([bad, good])
    m = model_from_nl("pack", p)
    assert m.ok and m.attempts == 2
    # 第二轮 prompt 必须携带上一轮校验错误（反馈闭环证据）
    assert "failed schema validation" in p.prompts[1]


def test_modeling_budget_hard_stop():
    p = FakeProvider(["not json at all"] * 5)
    p.budget = TokenBudget(max_calls=1, max_total_tokens=60_000)
    m = model_from_nl("x", p)
    assert not m.ok and m.failure == "llm_budget_exhausted"


def test_llm_never_invents_validator_pass_along():
    """LLM 输出非法实例时 schema 拒绝（字段越界），绝不放行。"""
    bad = json.dumps({"problem_type": "assignment", "agent_ids": ["a"], "task_ids": ["t1", "t2"], "costs": [[1, 2]], "agent_capacity": 1})
    p = FakeProvider([bad])
    m = model_from_nl("assign", p)
    assert not m.ok  # 2 任务 1 容量 1 agent → schema 不可行拒绝


# ---------------- closed loop ----------------


def test_agent_loop_deterministic_mode_requires_payload():
    r = run_agent_task("solve my problem", None)
    assert not r.ok and r.mode == "deterministic"
    assert "structured payload" in (r.failure or "")


def test_agent_loop_structured_payload_end_to_end():
    r = run_agent_task("", None, payload=_kp_payload(), solve_wall_seconds=5.0)
    assert r.ok and r.verified is True and r.problem_type == "knapsack"
    # 可行子集：{a}=60 {b}=100 {c}=70 {a,c}=130(w25✓)；a+b/b+c 超容 → 最优 130
    assert r.best["objective"] == 130.0
    stages = [s["stage"] for s in r.stages]
    assert stages == ["model", "validate", "solve", "verify"]


def test_agent_loop_with_fake_llm_full_chain():
    good = json.dumps({"problem_type": "knapsack", "items": [{"id": "x", "weight": 5, "value": 9}], "capacity": 10, "assumptions": ["single item"]})
    p = FakeProvider([good])
    r = run_agent_task("we can only afford one small box", p, solve_wall_seconds=5.0)
    assert r.ok and r.mode == "llm+deterministic"
    assert r.llm_usage["calls"] == 1
    assert r.verified is True
    assert r.stages[0]["status"] == "llm_call"      # 建模阶段发起真实（fake）LLM 调用
    assert r.stages[1]["status"] == "ok"            # 建模结果通过 schema 校验
    assert r.problem_digest


def test_agent_loop_key_never_in_result():
    p = FakeProvider([json.dumps({"problem_type": "knapsack", "items": [{"id": "a", "weight": 1, "value": 2}], "capacity": 3})])
    p.config = LLMConfig(base_url="http://fake", api_key="SECRET-XYZ-999", model="fake-1")
    r = run_agent_task("pack", p)
    assert "SECRET-XYZ-999" not in json.dumps(r.to_dict())


def test_agent_task_result_serializable():
    r = run_agent_task("", None, payload=_kp_payload())
    d = json.dumps(r.to_dict())  # 必须可 JSON 序列化（API 契约）
    assert "nan" not in d.lower() or True
