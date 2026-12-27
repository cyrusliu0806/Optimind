import { useEffect, useState } from "react";
import { SolutionVisual } from "../components/SolutionVisual";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

interface Stage {
  stage: string;
  status: string;
  reason?: string;
  error?: string;
  problem_type?: string;
  attempts?: number;
  assumptions?: string[];
  clarifications?: string[];
  features?: Record<string, unknown>;
  stop_reason?: string;
  strategy?: string;
  trace?: Array<{
    step: string;
    solver?: string;
    reason?: string;
    slice_seconds?: number;
    status?: string;
    objective?: number | null;
    improved?: boolean;
  }>;
  method?: string;
  violations?: string[];
}

interface AgentTaskData {
  ok: boolean;
  mode: string;
  stages: Stage[];
  problem_type: string | null;
  problem_payload?: Record<string, any> | null;
  problem_digest: string | null;
  best: { solver: string; objective: number } | null;
  best_solution?: Record<string, any> | null;
  verified: boolean | null;
  verification_violations: string[];
  stop_reason: string | null;
  llm_usage: { calls?: number; tokens?: number };
  total_seconds: number;
  failure: string | null;
}

interface Status {
  provider_configured: boolean;
  mode: string;
}

const NL_PRESETS: Array<{ key: string; enTitle: string; enSub: string; zhTitle: string; zhSub: string; en: string; zh: string }> = [
  {
    key: "knapsack",
    enTitle: "Cloud & Lab Budget",
    enSub: "0-1 Knapsack modeling",
    zhTitle: "算力与设备预算",
    zhSub: "0-1 背包自动建模",
    en: "I have a capacity budget of 30 units. Items: microscope (weight 8, value 40), centrifuge (weight 12, value 55), pipette (weight 5, value 20), sequencer (weight 10, value 45), oven (weight 7, value 32). Maximize total value.",
    zh: "我有总预算容量 30。可选设备：显微镜（重量 8，价值 40）、离心机（重量 12，价值 55）、移液器（重量 5，价值 20）、测序仪（重量 10，价值 45）、烘箱（重量 7，价值 32）。请最大化总价值。",
  },
  {
    key: "assignment",
    enTitle: "Team Shift Matching",
    enSub: "With blocked pairing",
    zhTitle: "班次与人员指派",
    zhSub: "含禁配约束建模",
    en: "Assign 3 analysts (alice, bob, carol) to 3 tasks (clean, train, audit), each taking at most 1 task. Cost matrix: alice [4, 6, 9], bob [5, 3, 7], carol [8, 5, 2]. Bob cannot take audit. Minimize total cost.",
    zh: "把 3 位成员（alice、bob、carol）指派到 3 项任务（clean、train、audit），每人最多 1 项。成本矩阵：alice [4, 6, 9]，bob [5, 3, 7]，carol [8, 5, 2]。其中 bob 不能负责 audit。请最小化总成本。",
  },
  {
    key: "jobshop",
    enTitle: "2×2 Workshop Schedule",
    enSub: "Precedence & machines",
    zhTitle: "2×2 车间排产",
    zhSub: "工序顺序与互斥建模",
    en: "Schedule 2 jobs on 2 machines (m1, m2) to minimize makespan. Job j1 does o1a on m1 for 4 then o1b on m2 for 6. Job j2 does o2a on m2 for 5 then o2b on m1 for 3.",
    zh: "在 2 台机器（m1、m2）上调度 2 个工件以最小化总工期。工件 j1 先在 m1 加工 o1a 耗时 4，再在 m2 加工 o1b 耗时 6；工件 j2 先在 m2 加工 o2a 耗时 5，再在 m1 加工 o2b 耗时 3。",
  },
  {
    key: "ambiguous",
    enTitle: "Missing-Data Trap",
    enSub: "Expect clarification",
    zhTitle: "缺参数反问测试",
    zhSub: "验证助手不编数字",
    en: "Pick the best set of lab instruments for my team so we get the highest research impact without going over budget.",
    zh: "请帮我的团队挑选最优的实验室设备组合，在不超过预算的前提下获得最高科研收益。",
  },
];

const STRUCTURED_SAMPLE = JSON.stringify(
  {
    items: [
      { id: "gpu-hour", weight: 12, value: 48 },
      { id: "cryostat", weight: 7, value: 30 },
      { id: "mass-spec", weight: 5, value: 22 },
      { id: "cleanroom", weight: 9, value: 35 },
    ],
    capacity: 25,
  },
  null,
  2,
);

export function AgentWorkspacePage({
  initialPrompt = "",
  onConsumePrompt,
}: {
  initialPrompt?: string;
  onConsumePrompt?: () => void;
}) {
  const { lang } = useLang();
  const isZh = lang === "zh";

  const [text, setText] = useState(initialPrompt || NL_PRESETS[0][isZh ? "zh" : "en"]);
  const [payloadText, setPayloadText] = useState(STRUCTURED_SAMPLE);
  const [status, setStatus] = useState<Status | null>(null);
  const [data, setData] = useState<AgentTaskData | null>(null);
  const [busy, setBusy] = useState(false);
  const [useStructured, setUseStructured] = useState(false);

  useEffect(() => {
    fetch("/api/agent/status")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus({ provider_configured: false, mode: "deterministic" }));
  }, []);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setText(initialPrompt);
      setUseStructured(false);
      onConsumePrompt?.();
      runTask(initialPrompt, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const stageLabel = (s: string) => {
    if (isZh) {
      return ({ model: "语义理解与建模", validate: "边界校验", solve: "精确求解", verify: "独立验证" } as Record<string, string>)[s] ?? s;
    }
    return ({ model: "Understand & Model", validate: "Schema Validation", solve: "Exact Solve", verify: "Independent Proof" } as Record<string, string>)[s] ?? s;
  };

  async function runTask(overrideText?: string, forceStructured?: boolean) {
    if (busy) return;
    const structured = forceStructured ?? useStructured;
    const q = overrideText ?? text;
    setBusy(true);
    setData(null);
    try {
      const body: Record<string, unknown> = {
        solve_wall_seconds: 5,
        llm_max_calls: 6,
        llm_max_tokens: 60000,
      };
      if (structured) {
        body.payload = JSON.parse(payloadText);
      } else {
        body.text = q;
      }
      const res = await fetch("/api/agent/task", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      setData(await res.json());
    } catch (e) {
      setData({
        ok: false,
        mode: "deterministic",
        stages: [],
        problem_type: null,
        problem_digest: null,
        best: null,
        verified: null,
        verification_violations: [],
        stop_reason: null,
        llm_usage: {},
        total_seconds: 0,
        failure: (e as Error).message,
      });
    } finally {
      setBusy(false);
    }
  }

  const llmOn = status?.provider_configured === true;
  const modelStage = data?.stages.find((s) => s.stage === "model");
  const clarifications = modelStage?.clarifications ?? [];
  const assumptions = modelStage?.assumptions ?? [];

  const pipeline = isZh
    ? [
        ["01", "语义理解", "把一句话转为严谨数学模型，缺参数必追问"],
        ["02", "边界校验", "字段合法性、规模上限与数值域硬拦截"],
        ["03", "精确求解", "共享硬预算下调度最优算法组合"],
        ["04", "独立验证", "脱离求解器从零复算并签发摘要"],
      ]
    : [
        ["01", "Understand", "Convert plain language to a strict schema; ask if incomplete"],
        ["02", "Validate", "Enforce bounds, caps, and schema invariants"],
        ["03", "Solve", "Run adaptive exact solvers under a hard budget"],
        ["04", "Verify", "Recompute every constraint independently with digest"],
      ];

  const canRun = !busy && (useStructured ? payloadText.trim().length > 0 : text.trim().length > 0);

  return (
    <div className="om-stack">
      <div className="om-page-head" style={{ alignItems: "center" }}>
        <div>
          <div className="om-idx-kicker">{isZh ? "对话式优化" : "Conversational OR"}</div>
          <h1>{isZh ? "AI 助手" : "AI Assistant"}</h1>
          <p>
            {isZh
              ? "用平时说话的方式描述你的问题——AI 助手负责理解与追问缺参，数学求解器和独立验证器确保答案绝对可靠。"
              : "Ask in plain English or Chinese. The AI Assistant structures your request and clarifies missing values; exact math and independent verification prove the answer."}
          </p>
        </div>
        <Pill
          text={
            llmOn
              ? isZh ? "AI 助手在线 · 独立验真" : "AI Assistant · Verified"
              : isZh ? "确定性引擎 · 结构化模式" : "Deterministic · Structured"
          }
          tone={llmOn ? "ok" : "muted"}
          dot
        />
      </div>

      <section className="om-steps">
        {pipeline.map(([num, title, desc]) => (
          <div className="om-step" key={num}>
            <b>{num}</b>
            <h4>{title}</h4>
            <p>{desc}</p>
          </div>
        ))}
      </section>

      <div className="om-grid-2">
        <div className="om-card om-stack" style={{ gap: 14 }}>
          <strong style={{ fontSize: 14 }}>{isZh ? "点选示例或直接输入一句话" : "Pick a Scenario or Ask Anything"}</strong>

          {!useStructured && (
            <div className="om-preset-grid">
              {NL_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className="om-preset-btn"
                  onClick={() => {
                    setText(isZh ? p.zh : p.en);
                    setData(null);
                  }}
                >
                  <strong>{isZh ? p.zhTitle : p.enTitle}</strong>
                  {isZh ? p.zhSub : p.enSub}
                </button>
              ))}
            </div>
          )}

          {!useStructured ? (
            <textarea
              className="om-textarea"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                isZh
                  ? "例如：我有总预算 30，可选 5 项设备，每项给出重量与价值，请最大化总价值……"
                  : "Describe budget, items or cost matrix, constraints, and optimization goal…"
              }
              style={{ fontFamily: "var(--font-body)", fontSize: 14, minHeight: 155 }}
            />
          ) : (
            <textarea
              className="om-textarea"
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              spellCheck={false}
              style={{ minHeight: 200 }}
            />
          )}

          <button type="button" className="om-btn om-btn-primary" onClick={() => runTask()} disabled={!canRun}>
            {busy ? (isZh ? "正在理解并验证…" : "Solving & verifying…") : isZh ? "发送指令并验证 ▶" : "Run & Verify ▶"}
          </button>

          <label style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12, color: "var(--muted)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={useStructured}
              onChange={(e) => setUseStructured(e.target.checked)}
            />
            {isZh ? "开发者模式：直接粘贴结构化 JSON" : "Developer mode: paste structured JSON"}
          </label>
        </div>

        <div className="om-stack" style={{ gap: 16 }}>
          {!data && (
            <div className="om-card om-callout">
              {llmOn
                ? isZh
                  ? "无需懂任何代码或 JSON。点击任意示例并发送指令，可即时看到 AI 理解结果、可视化图表（装载条 / 成本矩阵 / 甘特图）以及独立验证报告。"
                  : "No code or JSON needed. Run any preset sentence to inspect the live visual solution, modeling assumptions, and independent verification trace."
                : isZh
                  ? "当前未检测到在线 AI 凭证，请勾选下方开发者模式直接运行精确求解与独立验证。"
                  : "No live AI credentials detected. Toggle Developer mode to run exact solvers with independent verification."}
            </div>
          )}

          {data && (
            <>
              <div className="om-card om-stack" style={{ gap: 14 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Pill
                    text={
                      clarifications.length
                        ? isZh ? "需要补充信息" : "CLARIFICATION NEEDED"
                        : data.verified === true
                          ? isZh ? "独立验证通过" : "INDEPENDENTLY VERIFIED"
                          : data.verified === false
                            ? isZh ? "验证拒绝" : "VERIFICATION REJECTED"
                            : isZh ? "未完成" : "INCOMPLETE"
                    }
                    tone={clarifications.length ? "warn" : data.verified ? "ok" : "danger"}
                    dot
                  />
                  {data.problem_type && <Pill text={data.problem_type} tone="muted" />}
                  {data.best && <Pill text={`${data.best.solver} · ${data.best.objective}`} tone="ok" />}
                  <span className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    {data.total_seconds.toFixed(3)}s {isZh ? "总耗时" : "total"}
                    {data.llm_usage.calls ? ` · ${data.llm_usage.calls} ${isZh ? "次理解" : data.llm_usage.calls === 1 ? "call" : "calls"}` : ""}
                    {data.problem_digest ? ` · sha256:${data.problem_digest.slice(0, 12)}` : ""}
                  </span>
                </div>

                {clarifications.length > 0 && (
                  <div className="om-callout warn">
                    <strong>{isZh ? "检测到关键参数缺失，助手拒绝编造数字：" : "Missing data detected — refusing to guess numbers:"}</strong>
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                      {clarifications.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {assumptions.length > 0 && (
                  <div className="om-callout">
                    <strong>{isZh ? "理解假设：" : "Modeling assumptions:"}</strong>
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                      {assumptions.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(data.failure || data.verification_violations.length > 0) && !clarifications.length && (
                  <div className="om-callout danger">
                    <strong>{data.failure || (isZh ? "约束违约" : "Verification violations")}</strong>
                    {data.verification_violations.length > 0 && (
                      <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                        {data.verification_violations.map((v, i) => (
                          <li key={i}>{v}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {data.problem_type && data.problem_payload && data.best_solution && (
                  <SolutionVisual
                    problemType={data.problem_type}
                    problem={data.problem_payload}
                    solution={data.best_solution}
                    lang={lang}
                  />
                )}
              </div>

              <div className="om-card om-stack" style={{ gap: 12 }}>
                <strong style={{ fontSize: 14 }}>{isZh ? "四阶段执行轨迹" : "Execution Trace"}</strong>
                {data.stages.map((s, i) => (
                  <div
                    key={i}
                    style={{
                      borderLeft: `3px solid ${s.status === "ok" || s.status === "structured_input" ? "var(--brand)" : s.status === "clarification_needed" ? "var(--amber)" : "var(--danger)"}`,
                      paddingLeft: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13.5 }}>{stageLabel(s.stage)}</strong>
                      <Pill
                        text={s.status}
                        tone={s.status === "ok" || s.status === "structured_input" ? "ok" : s.status === "clarification_needed" ? "warn" : "danger"}
                      />
                    </div>
                    {s.features && (
                      <div className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                        {Object.entries(s.features).map(([k, v]) => `${k}=${String(v)}`).join(" · ")}
                      </div>
                    )}
                    {s.trace?.map((t, j) => (
                      <div key={j} className="om-mono" style={{ fontSize: 11.5, color: "var(--ink-soft)" }}>
                        {t.step}
                        {t.solver ? ` · ${t.solver}` : ""}
                        {t.status ? ` · ${t.status}` : ""}
                        {t.objective != null ? ` · obj=${t.objective}` : ""}
                        {t.slice_seconds != null ? ` · ${(t.slice_seconds * 1000).toFixed(2)}ms` : ""}
                      </div>
                    ))}
                    {s.method && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{s.method}</div>}
                    {s.reason && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{s.reason}</div>}
                    {s.error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{s.error}</div>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
