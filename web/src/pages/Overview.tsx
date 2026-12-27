import { useEffect, useState } from "react";
import { SolutionVisual } from "../components/SolutionVisual";
import { Pill } from "../components/ui";
import { CONFIRM_META } from "../data/confirmSummary";
import { useLang } from "../lib/i18n";
import type { PageKey } from "../App";

interface QuickSolveResult {
  ok: boolean;
  problem_type: string | null;
  problem_payload?: Record<string, any> | null;
  problem_digest: string | null;
  best: { solver: string; objective: number } | null;
  best_solution?: Record<string, any> | null;
  verified: boolean | null;
  clarifications?: string[];
  total_seconds: number;
  calls?: number;
  failure?: string | null;
}

const HERO_PROMPTS = [
  {
    key: "cloud",
    enLabel: "Cloud GPU Budget",
    zhLabel: "算力预算分配",
    en: "I have a 30-unit cloud budget. Jobs: train-llm (cost 12, value 55), video-render (cost 10, value 45), batch-etl (cost 8, value 40), log-index (cost 7, value 32), smoke-test (cost 5, value 20). Maximize total value.",
    zh: "我有 30 个单位的云端算力预算。可选任务：大模型训练（耗费 12，收益 55）、视频渲染（耗费 10，收益 45）、批处理清洗（耗费 8，收益 40）、日志索引（耗费 7，收益 32）、冒烟测试（耗费 5，收益 20）。请最大化总收益。",
  },
  {
    key: "shift",
    enLabel: "Team Shift Matching",
    zhLabel: "班次与人员指派",
    en: "Assign 3 engineers (lin, chen, zhao) to 3 tasks (deploy, review, oncall), one task each. Costs: lin [4, 6, 9], chen [5, 3, 7], zhao [8, 5, 2]. Chen cannot take oncall. Minimize total cost.",
    zh: "把 3 位工程师（lin、chen、zhao）指派到 3 项任务（deploy、review、oncall），每人最多 1 项。成本：lin [4, 6, 9]，chen [5, 3, 7]，zhao [8, 5, 2]。其中 chen 不能值班 oncall。请最小化总成本。",
  },
  {
    key: "factory",
    enLabel: "Factory Line Schedule",
    zhLabel: "车间排产调度",
    en: "Schedule 2 jobs on machines m1 and m2 to minimize makespan. Job A runs A1 on m1 (4 min) then A2 on m2 (6 min). Job B runs B1 on m2 (5 min) then B2 on m1 (3 min).",
    zh: "在 m1 和 m2 两台机器上安排 2 个工件以最小化总工期。工件 A 先在 m1 加工 A1（4 分钟），再到 m2 加工 A2（6 分钟）；工件 B 先在 m2 加工 B1（5 分钟），再到 m1 加工 B2（3 分钟）。",
  },
  {
    key: "trap",
    enLabel: "Missing-Data Trap",
    zhLabel: "缺参数陷阱测试",
    en: "Choose the best mix of lab instruments to maximize research impact without going over budget.",
    zh: "请帮我的实验室挑选性价比最高的设备组合，别超预算就行。",
  },
];

const DIFF_SCENARIOS = [
  {
    key: "violation",
    enTab: "Constraint Errors",
    zhTab: "静默违约风险",
    badKickerEn: "Without Optimind · Standalone LLM",
    badKickerZh: "不使用 Optimind · 纯大模型直出",
    badMetricEn: "Claims 200 (real: 83)",
    badMetricZh: "声称收益 200（实算 83）",
    badQuoteEn: "“Selected gpu-hour (w=12, v=48) + cleanroom (w=9, v=35) → total value = 200. Guaranteed optimal!”",
    badQuoteZh: "「已选择 gpu-hour (耗12, 值48) + cleanroom (耗9, 值35) → 总价值 200，保证全局最优！」",
    badNoteEn: "No solver state, no recompute check: sums get hallucinated, trucks overload (28 > 25), and machines double-book silently.",
    badNoteZh: "缺少独立复算：收益数字会被凭空编造、车辆超载（28 > 25）、机器撞车排产却不会预警。",
    goodKickerEn: "With Optimind · Stateless Verifier",
    goodKickerZh: "使用 Optimind · 无状态独立验证",
    goodMetricEn: "0 / 108 violations",
    goodMetricZh: "108 次运行 0 违约",
    goodQuoteEn: "REJECTED · objective mismatch: claimed 200, recomputed 83 · sha256 verified",
    goodQuoteZh: "已拦截 · 目标值不符：声称 200，独立复算仅 83 · 签发 SHA-256 摘要",
    goodNoteEn: "Every candidate solution is checked from raw problem data with zero trust in any AI or solver claim.",
    goodNoteZh: "无论结果来自 AI 还是求解器，都必须脱离内部状态从原始数据逐项复算约束与目标值。",
  },
  {
    key: "speed",
    enTab: "Cost & Speed (n=60)",
    zhTab: "成本与速度（n=60）",
    badKickerEn: "Without Optimind · Fixed CP-SAT (3s)",
    badKickerZh: "不使用 Optimind · 单一 CP-SAT（3s）",
    badMetricEn: "Cost 465 · 2.82s",
    badMetricZh: "成本 465 · 2.82s",
    badQuoteEn: "Generic search runs out of time on 60×60 blocked assignment — leaves 3.1× excess cost.",
    badQuoteZh: "在 60×60 含禁配指派问题上，通用搜索耗尽 2.82s 仍停留在高成本 465，未获最优证明。",
    badNoteEn: "Treating every problem like a black-box search wastes CPU budget and ships expensive feasible guesses.",
    badNoteZh: "把所有问题一股脑扔进通用搜索器，既浪费算力又把高成本次优解当结果交付。",
    goodKickerEn: "With Optimind · Feature-Driven Router",
    goodKickerZh: "使用 Optimind · 特征驱动路由",
    goodMetricEn: "Cost 114 · 0.003s (938×)",
    goodMetricZh: "成本 114 · 0.003s（938×）",
    goodQuoteEn: "Detected assignment structure → dispatched exact O(n³) Hungarian → OPTIMAL proved in 3 ms.",
    goodQuoteZh: "识别指派结构 → 自动调度精确 O(n³) 匈牙利算法 → 3 毫秒内获证全局最优 114。",
    goodNoteEn: "Real frozen confirm split (4 seeds/tier). On search-only 18×18 Job-Shop, our router still loses (disclosed openly).",
    goodNoteZh: "来自冻结确认集实测（每层 4 种子）。高难 18×18 车间调度仍落后基线，已在基准页公开披露。",
  },
  {
    key: "missing",
    enTab: "Missing Parameters",
    zhTab: "缺参数编造数字",
    badKickerEn: "Without Optimind · Guess-and-Answer",
    badKickerZh: "不使用 Optimind · 强行猜测作答",
    badMetricEn: "Fabricated inputs",
    badMetricZh: "凭空捏造价格与容量",
    badQuoteEn: "“Assuming budget = $50,000 and microscope = $12,000, here is your optimal purchase list…”",
    badQuoteZh: "「假设您的预算是 50 万元、显微镜 12 万元，以下是您的最优采购清单……」",
    badNoteEn: "Confidently invented assumptions sneak past busy managers and turn into real procurement mistakes.",
    badNoteZh: "隐蔽的虚构假设极易误导决策者，把不存在的数字当成正式排产或采购依据。",
    goodKickerEn: "With Optimind · Clarification Gate",
    goodKickerZh: "使用 Optimind · 缺失参数反问门禁",
    goodMetricEn: "Stops & asks first",
    goodMetricZh: "拒绝猜测 · 主动追问",
    goodQuoteEn: "CLARIFICATION NEEDED · Please specify total budget capacity and each item's weight & value.",
    goodQuoteZh: "需要补充信息 · 请明确总预算上限，以及每项设备的耗费与收益数值。",
    goodNoteEn: "When a plain sentence lacks numbers, Optimind refuses to fabricate data and lists exactly what is missing.",
    goodNoteZh: "当一句话描述缺少关键数值时，系统严格拒绝编造并逐条列出需要补充的字段。",
  },
];

export function HomePage({
  onNavigate,
}: {
  onNavigate: (page: PageKey, preset?: "knapsack" | "assignment" | "jobshop", prompt?: string) => void;
}) {
  const { lang } = useLang();
  const isZh = lang === "zh";
  const [liveOk, setLiveOk] = useState<boolean | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<QuickSolveResult | null>(null);
  const [diffKey, setDiffKey] = useState(DIFF_SCENARIOS[0].key);

  useEffect(() => {
    fetch("/health")
      .then((r) => r.json())
      .then((d) => setLiveOk(Boolean(d && d.status === "ok")))
      .catch(() => setLiveOk(false));
  }, []);

  async function runQuick(textToRun?: string) {
    const q = (textToRun ?? prompt).trim();
    if (!q || busy) return;
    if (textToRun) setPrompt(textToRun);
    setBusy(true);
    setRes(null);
    try {
      const r = await fetch("/api/agent/task", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: q, solve_wall_seconds: 5 }),
      });
      const json = await r.json();
      const modelStage = (json.stages || []).find((s: any) => s.stage === "model");
      setRes({
        ok: Boolean(json.ok),
        problem_type: json.problem_type ?? null,
        problem_payload: json.problem_payload ?? null,
        problem_digest: json.problem_digest ?? null,
        best: json.best ?? null,
        best_solution: json.best_solution ?? null,
        verified: json.verified ?? null,
        clarifications: modelStage?.clarifications ?? [],
        total_seconds: Number(json.total_seconds || 0),
        calls: json.llm_usage?.calls,
        failure: json.failure ?? null,
      });
    } catch (e) {
      setRes({
        ok: false,
        problem_type: null,
        problem_digest: null,
        best: null,
        verified: null,
        total_seconds: 0,
        failure: (e as Error).message,
      });
    } finally {
      setBusy(false);
    }
  }

  const diff = DIFF_SCENARIOS.find((d) => d.key === diffKey) || DIFF_SCENARIOS[0];

  const matrix = isZh
    ? [
        ["约束正确性保证", "无（易幻觉/超载）", "仅构造可行", "求解器内部", "求解器内部", "无状态独立复算"],
        ["缺参数拒编造", "弱（常自行假设）", "不支持自然语言", "不支持自然语言", "不支持自然语言", "主动反问澄清"],
        ["高难指派 n=60 成本/耗时", "不可用", "次优（无证明）", "465 / 2.816s", "114 / 3.007s", "114 / 0.003s (938×)"],
        ["高难调度 18×18（诚实边界）", "不可用", "无证明", "1358 / 2.328s", "1358 / 2.926s", "1385.25（0/4 获证）"],
        ["可下载审计证书", "无", "无", "无", "仅内部状态", "SHA-256 摘要 + JSON"],
        ["部署形态", "闭源 API", "脚本", "仅重型容器", "仅重型容器", "边缘 Worker + Docker"],
      ]
    : [
        ["Constraint Guarantee", "None (hallucinates)", "Constructive only", "Solver-internal", "Solver-internal", "Stateless recompute"],
        ["Missing-Data Safety", "Often fabricates", "No NL input", "No NL input", "No NL input", "Explicit clarification"],
        ["Hard Assignment n=60", "Unreliable", "Suboptimal", "465 / 2.816s", "114 / 3.007s", "114 / 0.003s (938×)"],
        ["Hard Job-Shop 18×18*", "Unreliable", "No proof", "1358 / 2.328s", "1358 / 2.926s", "1385.25 (0/4 proved)"],
        ["Audit Certificate", "None", "None", "None", "Internal state", "SHA-256 + JSON export"],
        ["Deployment", "Opaque API", "Local script", "Heavy server", "Heavy server", "Edge Worker + Docker"],
      ];

  const domains = isZh
    ? [
        { key: "knapsack" as const, tag: "01 · 背包配置", title: "云算力与资本预算", desc: "无需手写 JSON，直接在表格中增删任务、耗费与收益，实时输出装载条并对照精确穷举解。" },
        { key: "assignment" as const, tag: "02 · 指派匹配", title: "排班与设备调度", desc: "点击矩阵即可设定禁配关系，自动调用 O(n³) 匈牙利精确算法并生成不可行证明与热力图。" },
        { key: "jobshop" as const, tag: "03 · 车间排产", title: "多工序生产调度", desc: "可视化调整工序时长与机器顺序，生成均匀刻度甘特图并严格检查机器互斥与总工期 Cmax。" },
      ]
    : [
        { key: "knapsack" as const, tag: "01 · KNAPSACK", title: "Cloud Compute & Capital", desc: "Edit items, costs, and values in a visual table — zero JSON required — with live capacity packing bars." },
        { key: "assignment" as const, tag: "02 · ASSIGNMENT", title: "Shifts & Fleet Matching", desc: "Click cells to block forbidden pairs, run exact O(n³) Hungarian matching, and inspect proof heatmaps." },
        { key: "jobshop" as const, tag: "03 · JOB-SHOP", title: "Discrete Line Scheduling", desc: "Adjust operation durations visually to render conflict-free Gantt schedules with Cmax verification." },
      ];

  return (
    <div className="om-stack">
      {/* 1. Centered Editorial Command Hero — Natural Language FIRST */}
      <section className="om-cmd-hero">
        <div className="om-idx-kicker">
          {isZh ? "自然语言优化 × 独立数学验证" : "Plain-Language Optimization × Independent Proof"}
        </div>
        <h1>
          {isZh ? (
            <>一句话下达指令，<br /><em>每一步皆经数学验真</em>。</>
          ) : (
            <>Describe it in one sentence.<br />Get a <em>mathematically verified</em> plan.</>
          )}
        </h1>
        <p className="om-cmd-lead">
          {isZh
            ? "不需要会写 JSON 或运筹代码。直接输入资源分配、排班或车间调度指令——AI 负责理解与追问缺参，精确算法负责求解，独立验证器从零复算并签发摘要。"
            : "No JSON or solver code needed. Ask in plain English or Chinese for budget allocation, shift matching, or factory scheduling — AI parses and clarifies, exact algorithms solve, and a stateless verifier proves every constraint."}
        </p>

        <form
          className="om-cmd-box"
          onSubmit={(e) => {
            e.preventDefault();
            runQuick();
          }}
        >
          <textarea
            className="om-cmd-input"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                runQuick();
              }
            }}
            placeholder={
              isZh
                ? "试试输入：“我有 30 单位预算，任务 A 耗 12 值 55，任务 B 耗 10 值 45……”或点击下方示例"
                : 'Try: "I have a budget of 30. Tasks: A (cost 12, value 55), B (cost 10, value 45)…" or click a preset below'
            }
          />
          <button type="submit" className="om-btn om-btn-primary" disabled={busy || !prompt.trim()} style={{ height: 42, padding: "0 18px" }}>
            {busy ? (isZh ? "求解验真中…" : "Solving…") : isZh ? "求解并验证" : "Solve & Verify"}
          </button>
        </form>

        <div className="om-cmd-chips" aria-label={isZh ? "一键示例指令" : "Try example sentences"}>
          {HERO_PROMPTS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="om-cmd-chip"
              onClick={() => runQuick(isZh ? p.zh : p.en)}
              disabled={busy}
            >
              {isZh ? p.zhLabel : p.enLabel}
            </button>
          ))}
        </div>

        <div className="om-cmd-meta">
          <span>
            <i className="om-live-dot" style={{ background: liveOk === false ? "var(--amber)" : "var(--ok)" }} />
            {liveOk === null
              ? isZh ? "连接边缘引擎…" : "Checking engine…"
              : liveOk
                ? isZh ? "边缘引擎在线 · 实时 AI 助手已就绪" : "Edge engine live · AI Assistant ready"
                : isZh ? "离线模式" : "Offline"}
          </span>
          <span className="om-meta-sep">·</span>
          <button
            type="button"
            onClick={() => onNavigate("studio")}
            style={{ border: 0, background: "transparent", color: "var(--brand)", fontWeight: 600, fontSize: 12.5, cursor: "pointer", padding: 0 }}
          >
            {isZh ? "使用可视化表单构建 →" : "Or use Visual Builder →"}
          </button>
        </div>

        {res && (
          <div className="om-live-drawer">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Pill
                  text={
                    res.clarifications?.length
                      ? isZh ? "需要补充参数" : "CLARIFICATION NEEDED"
                      : res.verified === true
                        ? isZh ? "独立验证通过" : "INDEPENDENTLY VERIFIED"
                        : isZh ? "验证未通过" : "NOT VERIFIED"
                  }
                  tone={res.clarifications?.length ? "warn" : res.verified ? "ok" : "danger"}
                  dot
                />
                {res.best && <Pill text={`${res.best.solver} · ${res.best.objective}`} tone="ok" />}
                <span className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  {res.total_seconds.toFixed(2)}s {isZh ? "总耗时" : "total"}
                  {res.problem_digest ? ` · sha256:${res.problem_digest.slice(0, 12)}` : ""}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="om-btn"
                  style={{ height: 32, fontSize: 12 }}
                  onClick={() => onNavigate("agentws", undefined, prompt)}
                >
                  {isZh ? "在 AI 助手查看完整轨迹" : "Open full trace"}
                </button>
                <button
                  type="button"
                  className="om-btn"
                  style={{ height: 32, fontSize: 12 }}
                  onClick={() => setRes(null)}
                >
                  {isZh ? "收起" : "Close"}
                </button>
              </div>
            </div>

            {res.clarifications && res.clarifications.length > 0 && (
              <div className="om-callout warn">
                <strong>{isZh ? "检测到关键数据缺失，拒绝编造数值：" : "Missing data detected — refusing to fabricate numbers:"}</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  {res.clarifications.map((q, i) => <li key={i}>{q}</li>)}
                </ul>
              </div>
            )}

            {res.failure && !res.clarifications?.length && (
              <div className="om-callout danger">{res.failure}</div>
            )}

            {res.problem_type && res.problem_payload && res.best_solution && (
              <SolutionVisual
                problemType={res.problem_type}
                problem={res.problem_payload}
                solution={res.best_solution}
                lang={lang}
              />
            )}
          </div>
        )}
      </section>

      {/* 2. Side-by-Side: Without Optimind vs. With Optimind */}
      <section>
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "核心差异 · 为什么非用不可" : "Why It Matters"}</div>
            <h2 className="om-section-h">{isZh ? "不用 Optimind，和用 Optimind 到底差在哪里？" : "Without Optimind vs. With Optimind"}</h2>
            <p className="om-section-sub">
              {isZh ? "用真实可复现的失效场景对比，而不是空洞口号。" : "Concrete, reproducible failure modes — not vague slogans."}
            </p>
          </div>
          <div className="om-seg-bar" role="tablist">
            {DIFF_SCENARIOS.map((d) => (
              <button key={d.key} type="button" className={diffKey === d.key ? "active" : ""} onClick={() => setDiffKey(d.key)}>
                {isZh ? d.zhTab : d.enTab}
              </button>
            ))}
          </div>
        </div>

        <div className="om-diff-grid">
          <div className="om-diff-pane bad">
            <span className="om-diff-kicker">{isZh ? diff.badKickerZh : diff.badKickerEn}</span>
            <div className="om-diff-metric">{isZh ? diff.badMetricZh : diff.badMetricEn}</div>
            <pre className="om-diff-quote" style={{ whiteSpace: "pre-wrap" }}>{isZh ? diff.badQuoteZh : diff.badQuoteEn}</pre>
            <p className="om-diff-note">{isZh ? diff.badNoteZh : diff.badNoteEn}</p>
          </div>
          <div className="om-diff-pane good">
            <span className="om-diff-kicker">{isZh ? diff.goodKickerZh : diff.goodKickerEn}</span>
            <div className="om-diff-metric">{isZh ? diff.goodMetricZh : diff.goodMetricEn}</div>
            <pre className="om-diff-quote" style={{ whiteSpace: "pre-wrap" }}>{isZh ? diff.goodQuoteZh : diff.goodQuoteEn}</pre>
            <p className="om-diff-note">{isZh ? diff.goodNoteZh : diff.goodNoteEn}</p>
          </div>
        </div>
      </section>

      {/* 3. Real Benchmark & Competitive Position Matrix */}
      <section className="om-stack" style={{ gap: 16 }}>
        <div className="om-section-head" style={{ marginBottom: 0 }}>
          <div>
            <div className="om-idx-kicker">{isZh ? "实测基准与竞争定位" : "Benchmarks & Positioning"}</div>
            <h2 className="om-section-h">{isZh ? "我们的 Benchmark 在哪？优势与边界都在这里" : "Where We Beat Baselines — And Where We Don't"}</h2>
            <p className="om-section-sub">
              {isZh
                ? "我们不虚标“全球第一”，只公布冻结 36 实例（108 次运行）可复现对比记录与已知边界。"
                : "No inflated #1 claims — real comparisons from 108 frozen confirmation runs, including disclosed losses."}
            </p>
          </div>
          <button type="button" className="om-btn" onClick={() => onNavigate("researchlab")}>
            {isZh ? "查看完整 108 条实证数据 →" : "Full 108-run report →"}
          </button>
        </div>

        <div className="om-stat-strip">
          <div className="om-stat">
            <span>{isZh ? "冻结确认集运行" : "Confirm Runs"}</span>
            <strong>{CONFIRM_META.totalRows}</strong>
            <small>{isZh ? "36 实例 · 种子与开发集隔离" : "36 instances · disjoint seeds"}</small>
          </div>
          <div className="om-stat">
            <span>{isZh ? "约束违约总数" : "Violations"}</span>
            <strong style={{ color: "var(--ok)" }}>0</strong>
            <small>{isZh ? "100% 独立复算通过" : "100% independently verified"}</small>
          </div>
          <div className="om-stat">
            <span>{isZh ? "高难指派提速" : "Assignment (H)"}</span>
            <strong style={{ color: "var(--brand)" }}>938×</strong>
            <small>{isZh ? "成本 114 vs 465 · 3ms" : "Cost 114 vs 465 · 3ms"}</small>
          </div>
          <div className="om-stat">
            <span>{isZh ? "高难车间负结果" : "Job-Shop (H)"}</span>
            <strong style={{ color: "var(--danger)" }}>4/4 {isZh ? "负" : "loss"}</strong>
            <small>{isZh ? "1385.25 vs 1358 · 已公开" : "1385.25 vs 1358 · disclosed"}</small>
          </div>
        </div>

        <div className="om-table-wrap">
          <table className="om-table">
            <thead>
              <tr>
                <th>{isZh ? "评估维度" : "Dimension"}</th>
                <th>{isZh ? "纯大模型" : "Raw LLM"}</th>
                <th>{isZh ? "贪心启发式" : "Greedy"}</th>
                <th>{isZh ? "单一 CP-SAT" : "Fixed CP-SAT"}</th>
                <th>{isZh ? "固定组合" : "Fixed Portfolio"}</th>
                <th className="highlight-col">Optimind</th>
              </tr>
            </thead>
            <tbody>
              {matrix.map((row) => (
                <tr key={row[0]}>
                  <td><strong>{row[0]}</strong></td>
                  <td>{row[1]}</td>
                  <td>{row[2]}</td>
                  <td className="om-mono" style={{ fontSize: 12.5 }}>{row[3]}</td>
                  <td className="om-mono" style={{ fontSize: 12.5 }}>{row[4]}</td>
                  <td className="highlight-col om-mono" style={{ fontSize: 12.5 }}>{row[5]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)", lineHeight: 1.55 }}>
          {isZh
            ? "*诚实边界与国际标准对齐计划：当前确认集为合成 3 类经典 NP 难/组合族（每层 4 种子，不宣称统计显著性）；18×18 车间调度上预算切片会稀释 CP-SAT 深度。后续将接入标准公开基准集（OR-Library / Taillard / MIPLIB 子集）并加入基于特征跳过低收益切片。"
            : "*Honest boundary & roadmap: Current confirm split covers 3 canonical families (4 seeds/tier, no p-value hype). Slicing hurts search-only 18×18 Job-Shop. Next milestones add standard OR-Library / Taillard / MIPLIB subsets and adaptive slice pruning."}
        </p>
      </section>

      {/* 4. Industrial Scenarios & Visual Entry */}
      <section>
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "产业落地场景" : "Industrial Workflows"}</div>
            <h2 className="om-section-h">{isZh ? "三大高频工业与科研问题域（零 JSON 可视化操作）" : "Three Production Families — Zero JSON Required"}</h2>
          </div>
        </div>
        <div className="om-grid-3">
          {domains.map((d) => (
            <button key={d.key} type="button" className="om-domain-card" onClick={() => onNavigate("studio", d.key)}>
              <span className="om-domain-tag">{d.tag}</span>
              <h3>{d.title}</h3>
              <p>{d.desc}</p>
              <strong style={{ color: "var(--brand)", fontSize: 13 }}>{isZh ? "打开可视化工作台 →" : "Open visual builder →"}</strong>
            </button>
          ))}
        </div>
      </section>

      {/* 5. Edge + Container Production Integration */}
      <section className="om-card om-grid-even" style={{ alignItems: "center" }}>
        <div className="om-stack" style={{ gap: 10 }}>
          <div className="om-idx-kicker" style={{ marginBottom: 0 }}>{isZh ? "工程交付架构" : "Enterprise Integration"}</div>
          <h2 className="om-section-h" style={{ marginBottom: 0 }}>
            {isZh ? "边缘 Worker + OR-Tools 容器双轨部署" : "Edge Worker + OR-Tools Docker"}
          </h2>
          <p className="om-section-sub">
            {isZh
              ? "小中规模精确求解（DP / 匈牙利 / 分支定界）在 Cloudflare 边缘节点数毫秒内响应；大规模整数规划无缝切换同契约 Python OR-Tools 服务，统一 128 KB 流式拦截与独立验证。"
              : "Sub-10ms exact DP, Hungarian, and BnB run on Cloudflare Edge Workers. Large CP-SAT workloads use the identical API contract inside a non-root Python OR-Tools container."}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
            <button type="button" className="om-btn om-btn-primary" onClick={() => onNavigate("verify")}>
              {isZh ? "亲测篡改拦截器" : "Try Tamper Inspector"}
            </button>
            <button type="button" className="om-btn" onClick={() => onNavigate("arena")}>
              {isZh ? "算法横向对比" : "Compare Solvers"}
            </button>
          </div>
        </div>
        <pre className="om-code-block">{`# 1. Plain sentence -> model -> exact solve -> independent proof
POST /api/agent/task
{ "text": "Budget 30, tasks A(12,55), B(10,45)..." }

# 2. Independent tamper check (zero solver state trusted)
POST /api/verify
{ "problem": {...}, "solution": { "objective": 200 } }
-> { "feasible": false, "violations": ["claimed 200, recomputed 83"] }`}</pre>
      </section>
    </div>
  );
}
