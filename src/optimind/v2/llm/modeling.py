"""NL → structured math model (Problem Understanding + Modeling Agents, P0-2).

职责边界 / Responsibility boundary (directive P0-7):
- LLM 只做语义理解与结构化提案；pydantic schema 与独立验证器才是合法性裁决者。
- 缺信息 → 结构化澄清请求；绝不编造业务数据、绝不静默放宽约束。
  The LLM proposes; pydantic + the independent verifier decide. Missing info
  yields structured clarification requests — no invented data, no silent
  constraint relaxation.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from .provider import LLMProvider, TokenBudget, extract_json
from ..problems.assignment import AssignmentProblem
from ..problems.jobshop import JobShopProblem
from ..problems.knapsack import KnapsackProblem

MAX_MODELING_ATTEMPTS = 3  # 生成→校验→纠错 的有限轮次 / bounded generate→validate→repair rounds

SCHEMA_HINTS = {
    "knapsack": (
        '{"problem_type":"knapsack","items":[{"id":"str","weight":int>0,"value":int>0}],"capacity":int>=0}'
    ),
    "assignment": (
        '{"problem_type":"assignment","agent_ids":[str],"task_ids":[str],'
        '"costs":int_matrix[agents][tasks],"allowed":bool_matrix|null,"agent_capacity":int>=1}'
    ),
    "jobshop": (
        '{"problem_type":"jobshop","machines":[str],"jobs":[{"id":"str",'
        '"operations":[{"id":"str","machine":"str","duration":int>0}]}]}'
    ),
}

SCHEMA_CLASSES = {"knapsack": KnapsackProblem, "assignment": AssignmentProblem, "jobshop": JobShopProblem}


@dataclass
class ModelingResult:
    ok: bool
    problem_type: str | None = None
    payload: dict[str, Any] | None = None
    assumptions: list[str] = field(default_factory=list)
    clarifications: list[str] = field(default_factory=list)
    attempts: int = 0
    failure: str | None = None

    def trace(self) -> dict[str, Any]:
        """可审计摘要（不含模型原文全文，不含任何凭据）。/ Auditable summary."""
        return {
            "ok": self.ok, "problem_type": self.problem_type, "attempts": self.attempts,
            "assumptions": self.assumptions, "clarifications": self.clarifications,
            "failure": self.failure,
        }


def _system_prompt() -> str:
    return (
        "You convert natural-language optimization requests into strict JSON problem specs. "
        "Output ONLY a JSON object, no prose, no markdown fences. Never invent numeric data "
        "that the user did not provide. If required data is missing, output "
        '{"needs_clarification": ["question1", ...], "assumptions": [...]} instead. '
        "Supported schemas:\n"
        + "\n".join(f"- {k}: {v}" for k, v in SCHEMA_HINTS.items())
    )


def _user_prompt(text: str, hint: str | None, feedback: str | None) -> str:
    parts = [f"User request:\n{text}"]
    if hint:
        parts.append(f"Likely problem type (may be wrong — verify): {hint}")
    if feedback:
        parts.append(f"Your previous output failed schema validation:\n{feedback}\nFix and output valid JSON only.")
    return "\n\n".join(parts)


def model_from_nl(
    text: str,
    provider: LLMProvider,
    *,
    type_hint: str | None = None,
) -> ModelingResult:
    """有限轮次闭环：生成 → pydantic 校验 → 错误反馈 → 重试。
    预算统一记账在 provider.budget（单一事实来源，避免双账本漂移）。
    Bounded loop; budget accounting lives ONLY on provider.budget (single source
    of truth — no dual-ledger drift)."""
    budget = provider.budget
    feedback: str | None = None
    result = ModelingResult(ok=False)
    for attempt in range(1, MAX_MODELING_ATTEMPTS + 1):
        if not budget.can_spend():
            result.failure = "llm_budget_exhausted"
            result.attempts = attempt
            return result
        resp = provider.complete(_user_prompt(text, type_hint, feedback), system=_system_prompt(), max_tokens=1024)
        data = extract_json(resp.text)
        result.attempts = attempt
        if data is None:
            feedback = "output was not parseable JSON"
            continue
        if data.get("needs_clarification"):
            result.clarifications = [str(q) for q in data["needs_clarification"]][:6]
            result.assumptions = [str(a) for a in data.get("assumptions", [])][:6]
            result.failure = "needs_clarification"
            return result
        ptype = data.get("problem_type") or type_hint
        if ptype not in SCHEMA_CLASSES:
            feedback = f"unknown problem_type {ptype!r}; use one of {sorted(SCHEMA_CLASSES)}"
            continue
        try:
            SCHEMA_CLASSES[ptype](**{k: v for k, v in data.items() if k != "problem_type"})
        except Exception as e:  # pydantic 校验失败 → 结构化反馈进入下一轮 / schema errors feed the next round
            feedback = f"{type(e).__name__}: {str(e)[:400]}"
            continue
        result.ok = True
        result.problem_type = ptype
        result.payload = {k: v for k, v in data.items() if k != "problem_type"}
        result.assumptions = [str(a) for a in data.get("assumptions", [])][:6]
        return result
    result.failure = result.failure or "max_attempts_exceeded"
    return result
