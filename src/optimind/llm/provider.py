"""Unified LLM Provider Adapter (V2 Agent layer, directive P0-1).

安全边界 / Security boundaries:
- API key 只从配置文件（路径经环境变量 OPTIMIND_LLM_CONFIG 提供）读入内存，
  绝不进入日志、trace、前端响应或异常消息。
  API keys live only in memory, read from a config file whose path comes from
  the OPTIMIND_LLM_CONFIG env var — never in logs, traces, API responses,
  or exception messages.
- 预算（调用数/总 token）在每次请求前硬检查；超预算抛 BudgetExhausted。
  Call/token budgets are hard-checked before every request.
- 重试仅限瞬态错误（429/5xx/超时），默认最多 2 次、指数退避。
  Retries only on transient failures (429/5xx/timeouts), max 2, exponential backoff.

协议支持 / Protocols:
- anthropic: POST {base}/v1/messages（Bohrium 网关、Anthropic 兼容端点）
- openai:    POST {base}/chat/completions（OpenAI 兼容端点）
结构化输出用「提示词要求纯 JSON + 解析校验」实现（不假设端点支持原生 json_schema）。
Structured output is prompt-enforced pure JSON + parsed/validated locally;
no native json_schema support is assumed.
"""

from __future__ import annotations

import json
import math
import os
import re
import time
from dataclasses import dataclass, field
from typing import Any

import httpx


class BudgetExhausted(RuntimeError):
    """调用/token 预算耗尽 / Call or token budget exhausted."""


class ProviderError(RuntimeError):
    """Provider 调用失败（含状态码摘要；绝不含 key）。/ Provider call failed."""


@dataclass(frozen=True)
class LLMConfig:
    """api_key 必须隐藏 repr——dataclass 默认 repr 会泄漏凭据（测试钉住）。"""
    base_url: str
    api_key: str = field(repr=False)     # 凭据绝不进入 repr/日志 / credential never in repr/logs
    model: str = ""
    protocol: str = "anthropic"          # "anthropic" | "openai"
    timeout_s: float = 60.0
    max_retries: int = 2

    def redacted(self) -> dict[str, Any]:
        """可安全外发的配置摘要（key 只留长度指纹）。/ Safe config summary."""
        return {
            "base_url": self.base_url,
            "model": self.model,
            "protocol": self.protocol,
            "key_fingerprint": f"len={len(self.api_key)}",
        }


def load_llm_config(path: str | None) -> LLMConfig | None:
    """从 JSON 配置加载；支持 {env:{ANTHROPIC_*}}（个人配置文件形态，路径经 OPTIMIND_LLM_CONFIG 提供）与平铺两种形态。
    未配置环境变量或文件不存在/无 key 时返回 None（=> Deterministic Mode）。"""
    p = path or os.environ.get("OPTIMIND_LLM_CONFIG", "")
    if not p or not os.path.exists(p):
        return None
    try:
        raw = json.loads(open(p, encoding="utf-8").read())
    except (json.JSONDecodeError, OSError):
        return None
    env = raw.get("env", raw)  # 个人配置文件形态: {".env": {...}}；兼容 {"env": {...}} 与平铺
    if ".env" in raw and isinstance(raw[".env"], dict):
        env = raw[".env"]
    key = env.get("ANTHROPIC_AUTH_TOKEN") or env.get("OPENAI_API_KEY") or env.get("API_KEY")
    base = env.get("ANTHROPIC_BASE_URL") or env.get("OPENAI_BASE_URL") or env.get("BASE_URL")
    model = env.get("ANTHROPIC_MODEL") or env.get("OPENAI_MODEL") or env.get("MODEL")
    if not (key and base and model):
        return None
    protocol = "anthropic" if "ANTHROPIC_" in json.dumps({k: "x" for k in env}) or "anthropic" in base or "ANTHROPIC_AUTH_TOKEN" in env else "openai"
    try:
        timeout_s = float(env.get("API_TIMEOUT_MS", 60000)) / 1000.0
    except (TypeError, ValueError):
        timeout_s = 60.0
    timeout_s = min(timeout_s, 120.0)  # agent 循环内不允许长挂 / no long-hanging calls inside the loop
    return LLMConfig(base_url=base.rstrip("/"), api_key=str(key), model=str(model), protocol=protocol, timeout_s=timeout_s)


@dataclass
class TokenBudget:
    """共享调用/token 预算（Rule §10：硬帽、逐次扣减）。"""
    max_calls: int = 6
    max_total_tokens: int = 60_000
    calls_used: int = 0
    tokens_used: int = 0

    def can_spend(self, est: int = 1) -> bool:
        return self.calls_used < self.max_calls and self.tokens_used < self.max_total_tokens

    def record(self, tokens: int) -> None:
        self.calls_used += 1
        self.tokens_used += tokens


@dataclass(frozen=True)
class LLMResponse:
    text: str
    model: str
    input_tokens: int
    output_tokens: int
    latency_s: float
    stop_reason: str | None


class LLMProvider:
    """双协议 provider。所有失败路径都不得携带 key。/ All failure paths are key-free."""

    def __init__(self, config: LLMConfig, budget: TokenBudget | None = None):
        self.config = config
        self.budget = budget or TokenBudget()

    def complete(self, prompt: str, *, system: str = "", max_tokens: int = 1024) -> LLMResponse:
        cfg = self.config
        if not self.budget.can_spend():
            raise BudgetExhausted(
                f"llm budget exhausted: calls {self.budget.calls_used}/{self.budget.max_calls}, "
                f"tokens {self.budget.tokens_used}/{self.budget.max_total_tokens}"
            )
        headers = {"content-type": "application/json"}
        if cfg.protocol == "anthropic":
            url = f"{cfg.base_url}/v1/messages"
            # 双认证头：官方 API 兼容 x-api-key 与 Bearer；Bohrium 等网关要求 Bearer
            # （AUTH_TOKEN 语义）。双头最大化兼容，均来自同一内存凭据。
            # Dual auth headers: official API accepts both; Bohrium-style gateways
            # require Bearer. Both derive from the same in-memory credential.
            headers["authorization"] = f"Bearer {cfg.api_key}"
            headers["x-api-key"] = cfg.api_key
            headers["anthropic-version"] = "2023-06-01"
            payload = {
                "model": cfg.model,
                "max_tokens": max_tokens,
                "messages": [{"role": "user", "content": prompt}],
            }
            if system:
                payload["system"] = system
        else:
            url = f"{cfg.base_url}/chat/completions"
            headers["authorization"] = f"Bearer {cfg.api_key}"
            payload = {
                "model": cfg.model,
                "max_tokens": max_tokens,
                "messages": ([{"role": "system", "content": system}] if system else [])
                + [{"role": "user", "content": prompt}],
            }

        attempt = 0
        t0 = time.monotonic()
        while True:
            attempt += 1
            try:
                resp = httpx.post(url, headers=headers, json=payload, timeout=cfg.timeout_s)
            except httpx.TimeoutException as e:
                if attempt > cfg.max_retries:
                    raise ProviderError(f"timeout after {attempt} attempts ({type(e).__name__})") from None
                time.sleep(min(2 ** attempt, 8))
                continue
            except httpx.HTTPError as e:
                # 网络层错误：摘要只含异常类型，绝不含请求体/头（key 安全）
                if attempt > cfg.max_retries:
                    raise ProviderError(f"http error after {attempt} attempts: {type(e).__name__}") from None
                time.sleep(min(2 ** attempt, 8))
                continue

            if resp.status_code in (429, 500, 502, 503, 504) and attempt <= cfg.max_retries:
                time.sleep(min(2 ** attempt, 8))
                continue
            if resp.status_code != 200:
                # 审计 Critical 修复：上游响应体可能回显凭据（已 PoC 复现泄漏路径），
                # 绝不反射进异常消息；状态码即可定位。正文仅服务端留档（不含 key 之外仍需脱敏，默认不留档）。
                # Audit Critical fix: upstream bodies can echo credentials (leak PoC'd);
                # reflect ONLY the status code into the exception.
                raise ProviderError(f"http {resp.status_code} from provider (body withheld)")

            data = resp.json()
            text, in_tok, out_tok, stop = self._extract(data)
            # Conservative local fallback when an upstream gateway omits or zeroes usage fields.
            if in_tok <= 0:
                in_tok = max(1, math.ceil((len(prompt) + len(system)) / 3))
            if out_tok <= 0:
                out_tok = max(1, math.ceil(len(text) / 3))
            self.budget.record(in_tok + out_tok)
            return LLMResponse(
                text=text, model=cfg.model, input_tokens=in_tok, output_tokens=out_tok,
                latency_s=round(time.monotonic() - t0, 3), stop_reason=stop,
            )

    def _extract(self, data: dict[str, Any]) -> tuple[str, int, int, str | None]:
        """按协议提取文本与用量；两协议字段不同。/ Protocol-specific extraction."""
        if self.config.protocol == "anthropic":
            blocks = data.get("content") or []
            text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text")
            usage = data.get("usage") or {}
            return text, int(usage.get("input_tokens", 0)), int(usage.get("output_tokens", 0)), data.get("stop_reason")
        choices = data.get("choices") or []
        text = choices[0].get("message", {}).get("content", "") if choices else ""
        usage = data.get("usage") or {}
        return text, int(usage.get("prompt_tokens", 0)), int(usage.get("completion_tokens", 0)), choices[0].get("finish_reason") if choices else None


def extract_json(text: str) -> dict[str, Any] | None:
    """从模型输出中提取第一个 JSON 对象（容忍 ```json 围栏）。/ Tolerates ```json fences."""
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fenced:
        try:
            return json.loads(fenced.group(1))
        except json.JSONDecodeError:
            pass
    brace = re.search(r"\{.*\}", text, re.DOTALL)
    if brace:
        try:
            return json.loads(brace.group(0))
        except json.JSONDecodeError:
            return None
    return None
