import { useEffect, useState } from "react";
import { DualProofChart, InteractivePipelineDiagram } from "../components/ArchitectureLab";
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
    zhTab: "静默违约",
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
    enTab: "Cost & Speed",
    zhTab: "成本与速度",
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
    enTab: "Missing Data",
    zhTab: "缺参追问",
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

  const peerMatrix = isZh
    ? [
        ["核心技术路线", "零样本对话", "SLM 权重微调 (RL)", "生成 Python/Pyomo", "原生商业/开源求解库", "强类型 IR + 零信任验证"],
        ["代码执行安全性", "无求解器", "模型生成脚本", "自由 Python 风险", "安全（原生库）", "强类型 IR（零 eval）"],
        ["缺参数拒编造", "弱（常自行假设）", "建模引导为主", "较弱", "不适用", "硬门禁主动追问"],
        ["多项式结构自动路由", "无", "单求解器为主", "多调单一固定求解器", "手动选型", "DP / 匈牙利优先（938×）"],
        ["脱离求解器独立验真", "无", "配方级检查", "极少", "信任内部状态", "无状态复算 + 穷举 Oracle"],
        ["可部署形态", "闭源云端", "需 GPU 微调 SLM", "重型 Python 沙箱", "本地/容器许可", "边缘 1ms + Docker 双轨"],
        ["诚实边界（同行更强处）", "开放对话灵活", "通用 LP/MILP 建模", "覆盖更广通用 MILP", "十万变量工业规模", "聚焦四类核心族，验证最严"],
      ]
    : [
        ["Core Paradigm", "Zero-shot prose", "SLM fine-tuning (RL)", "Python/Pyomo scripts", "Native solver library", "Typed IR + Zero-Trust Proof"],
        ["Execution Safety", "No solver", "Generated code", "Arbitrary Python exec", "Native library", "Typed IR (zero eval)"],
        ["Missing-Data Gate", "Often fabricates", "Formulation focus", "Limited", "N/A", "Hard clarification stop"],
        ["Polynomial Auto-Routing", "None", "Single solver", "Usually single solver", "Manual tuning", "DP / Hungarian first (938×)"],
        ["External Verification", "None", "Formulation checks", "Rare", "Trusts internal status", "Stateless + Oracle + SHA-256"],
        ["Runtime Footprint", "Cloud LLM API", "GPU fine-tuned SLM", "Python sandbox server", "Heavy desktop/server", "1 ms Edge + Docker tier"],
        ["Where Peers Lead (Honest)", "Open prose flexibility", "Broad LP/MILP modeling", "Broader ad-hoc MILP", "100k+ var enterprise LP", "3 visual + MCLP API, max proof"],
      ];

  const innovations = isZh
    ? [
        { num: "01", title: "强类型优化 IR（零代码生成）", desc: "不生成自由 Python/Pyomo 脚本，杜绝语法崩盘与沙箱越权，让精确求解与校验可安全运行在 1ms 边缘节点。", foot: "Typed Schema · 128 KB stream cap", to: "agentws" as PageKey, cta: "体验 AI 助手 →" },
        { num: "02", title: "认知分离与零信任验证链", desc: "AI 永远无权宣布“已最优”。每个解必须脱离求解器从零复算全部约束，小实例附 2ⁿ/n! 穷举 Oracle 与一致性报警。", foot: "LLM Proposes · Math Adjudicates", to: "verify" as PageKey, cta: "打开篡改实验室 →" },
        { num: "03", title: "多项式优先路由 + 双轨预算账本", desc: "提取 n·C、禁配率、负荷等特征，存在精确多项式解时直达 O(n³) 匈牙利 / O(n·C) DP；墙钟与确定性步数双轨硬封顶。", foot: "938× speedup on Assignment H", to: "agentiq" as PageKey, cta: "查看算法图谱 →" },
        { num: "04", title: "可证伪的负结果保留基准协议", desc: "冻结 JSONL 只增不删、种子严格隔离；既呈现指派 4/4 大胜，也保留 18×18 车间 4/4 落后与后续切片裁剪修复路线。", foot: "108 frozen runs · 0 violations", to: "researchlab" as PageKey, cta: "查看实证数据 →" },
      ]
    : [
        { num: "01", title: "Typed Optimization IR", desc: "Compiles plain language into strict schemas instead of arbitrary Python scripts — eliminating syntax/sandbox risks and enabling 1 ms Edge execution.", foot: "Zero eval() · 128 KB stream cap", to: "agentws" as PageKey, cta: "Try AI Assistant →" },
        { num: "02", title: "Zero-Trust Verification Chain", desc: "AI never certifies optimality. Every candidate is recomputed from raw data with zero solver state, paired with brute-force Oracles and Consistency Alarms.", foot: "LLM Proposes · Math Adjudicates", to: "verify" as PageKey, cta: "Open Tamper Lab →" },
        { num: "03", title: "Polynomial-First Router & Dual Ledger", desc: "Profiles DP cells, allowed ratios, and loads to dispatch exact O(n³) Hungarian or O(n·C) DP first under a shared wall + deterministic-time ledger.", foot: "938× speedup on Assignment H", to: "agentiq" as PageKey, cta: "Explore Algorithm Atlas →" },
        { num: "04", title: "Falsifiable Benchmark Protocol", desc: "Append-only frozen JSONL with disjoint dev/confirm seeds. Retains both the 4/4 Assignment win and the 4/4 hard Job-Shop loss openly.", foot: "108 frozen runs · 0 violations", to: "researchlab" as PageKey, cta: "Read Evidence →" },
      ];

  const domains = isZh
    ? [
        { key: "knapsack" as const, tag: "01 · 0-1 背包", title: "云算力与资本预算", desc: "可视化增删任务、耗费与收益，自动在 Exact DP / 贪心 / 局部搜索间抉择并渲染装载条。" },
        { key: "assignment" as const, tag: "02 · 指派匹配", title: "排班与设备调度", desc: "点击切换禁配单元，直达 O(n³) 匈牙利精确算法、不可行证明与祖母绿匹配热力图。" },
        { key: "jobshop" as const, tag: "03 · 车间排产", title: "多工序生产调度", desc: "调整任意工序时长，生成均匀刻度无冲突甘特图并严格校验机器互斥与总工期 Cmax。" },
      ]
    : [
        { key: "knapsack" as const, tag: "01 · KNAPSACK", title: "Cloud Compute & Capital", desc: "Edit items, costs, and values visually — routes Exact DP, greedy, and local search with live packing bars." },
        { key: "assignment" as const, tag: "02 · ASSIGNMENT", title: "Shifts & Fleet Matching", desc: "Click cells to block forbidden pairs, dispatch exact O(n³) Hungarian, and inspect proof heatmaps." },
        { key: "jobshop" as const, tag: "03 · JOB-SHOP", title: "Discrete Line Scheduling", desc: "Adjust durations visually to generate conflict-free Gantt schedules with Cmax verification." },
      ];

  return (
    <div className="om-stack">
      {/* 1. Centered Command Hero */}
      <section className="om-cmd-hero">
        <div className="om-idx-kicker">
          {isZh ? "强类型优化智能体 × 独立数学验证" : "Typed Optimization Engine × Independent Proof"}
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
            ? "融合强类型中间表示、多项式精确优先路由与无状态独立验证器——不用写 JSON，直接用自然语言或表格完成资源分配、排班与排产。"
            : "Combining typed optimization IR, polynomial-first exact routing, and stateless verification — solve budget, shift, and scheduling problems without JSON or solver code."}
        </p>

        <form className="om-cmd-box" onSubmit={(e) => { e.preventDefault(); runQuick(); }}>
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

        <div className="om-cmd-chips">
          {HERO_PROMPTS.map((p) => (
            <button key={p.key} type="button" className="om-cmd-chip" onClick={() => runQuick(isZh ? p.zh : p.en)} disabled={busy}>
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
            {isZh ? "打开可视化表格构建 →" : "Or open Visual Builder →"}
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
                <button type="button" className="om-btn" style={{ height: 32, fontSize: 12 }} onClick={() => onNavigate("agentws", undefined, prompt)}>
                  {isZh ? "在 AI 助手查看完整轨迹" : "Open full trace"}
                </button>
                <button type="button" className="om-btn" style={{ height: 32, fontSize: 12 }} onClick={() => setRes(null)}>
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
            {res.failure && !res.clarifications?.length && <div className="om-callout danger">{res.failure}</div>}
            {res.problem_type && res.problem_payload && res.best_solution && (
              <SolutionVisual problemType={res.problem_type} problem={res.problem_payload} solution={res.best_solution} lang={lang} />
            )}
          </div>
        )}
      </section>

      {/* 2. Interactive 6-Stage Architecture & Decision Flow */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "系统架构与算法决策流" : "System Architecture"}</div>
            <h2 className="om-section-h">{isZh ? "我们用了什么架构与算法？点开看清每一步" : "How Optimind Actually Decides & Proves"}</h2>
          </div>
          <button type="button" className="om-btn" onClick={() => onNavigate("agentiq")}>
            {isZh ? "进入完整算法图谱 →" : "Full Algorithm Atlas →"}
          </button>
        </div>
        <InteractivePipelineDiagram lang={lang} />
      </section>

      {/* 3. Visual Empirical Proof (938x Win + Honest 4/4 Loss Side-by-Side) */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "实测胜负双视图" : "Empirical Proof & Limits"}</div>
            <h2 className="om-section-h">{isZh ? "哪里决定性胜出？哪里仍落后？一张图讲清" : "Decisive Win vs. Disclosed Boundary"}</h2>
            <p className="om-section-sub">
              {isZh
                ? `冻结确认集 ${CONFIRM_META.totalRows} 条运行记录（36 个独立实例、种子隔离、0 违约），胜负同屏公开。`
                : `${CONFIRM_META.totalRows} frozen confirmation runs (36 disjoint instances, 0 violations) — win and loss side by side.`}
            </p>
          </div>
          <button type="button" className="om-btn" onClick={() => onNavigate("researchlab")}>
            {isZh ? "查看全部 9 组数据 →" : "All 9 benchmark tiers →"}
          </button>
        </div>
        <DualProofChart lang={lang} />
      </section>

      {/* 4. 4 Defensible Technical Innovations */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "四大核心技术创新" : "Core Technical Innovations"}</div>
            <h2 className="om-section-h">{isZh ? "区别于套壳 LLM 与脚本智能体的实质创新" : "What Is Genuinely Novel Here"}</h2>
          </div>
        </div>
        <div className="om-grid-even">
          {innovations.map((inv) => (
            <div className="om-innov-card" key={inv.num}>
              <b>INNOVATION {inv.num}</b>
              <h3>{inv.title}</h3>
              <p>{inv.desc}</p>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", paddingTop: 6, borderTop: "1px solid var(--line)" }}>
                <small>{inv.foot}</small>
                <button
                  type="button"
                  onClick={() => onNavigate(inv.to)}
                  style={{ border: 0, background: "transparent", color: "var(--brand)", fontWeight: 600, fontSize: 12.5, cursor: "pointer", padding: 0 }}
                >
                  {inv.cta}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Peer Landscape Comparison (Actual Named Peers!) */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "同类产品与学术方案横评" : "Peer Landscape"}</div>
            <h2 className="om-section-h">{isZh ? "与同类优化智能体及工业求解器的抉择对比" : "Optimind vs. Real Peers (Honest Trade-Offs)"}</h2>
            <p className="om-section-sub">
              {isZh
                ? "如实承认同行在通用 MILP 覆盖度与超大规模变量上的优势，清晰标出 Optimind 的安全与可信生态位。"
                : "Giving peers fair credit where they lead, while isolating Optimind's verifiable edge niche."}
            </p>
          </div>
        </div>
        <div className="om-table-wrap">
          <table className="om-table">
            <thead>
              <tr>
                <th>{isZh ? "关键维度" : "Dimension"}</th>
                <th>{isZh ? "通用对话 LLM" : "General LLMs"}</th>
                <th>{isZh ? "Microsoft OptiMind (arXiv:2509.22979)" : "Microsoft OptiMind (arXiv:2509.22979)"}</th>
                <th>{isZh ? "代码型智能体 (OptiMUS / CoE)" : "Code-Gen OR (OptiMUS / CoE)"}</th>
                <th>{isZh ? "纯求解器 (Gurobi / OR-Tools)" : "Pure Solvers (Gurobi / OR-Tools)"}</th>
                <th className="highlight-col">{isZh ? "Optimind · 筹枢" : "Optimind · Chóushū"}</th>
              </tr>
            </thead>
            <tbody>
              {peerMatrix.map((row) => (
                <tr key={row[0]}>
                  <td><strong>{row[0]}</strong></td>
                  <td>{row[1]}</td>
                  <td>{row[2]}</td>
                  <td>{row[3]}</td>
                  <td>{row[4]}</td>
                  <td className="highlight-col">{row[5]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--muted)" }}>
          {isZh
            ? "独立性声明：Optimind · 筹枢（Chóushū）为独立开源项目，与微软研究院 OptiMind（小模型强化学习微调）无隶属关系；二者分别处于「系统架构与验证层」和「模型权重微调层」两条正交路线。"
            : "Independence notice: Optimind · Chóushū is an independent open-source platform with no affiliation to Microsoft OptiMind (SLM fine-tuning); the two occupy orthogonal layers (architecture/verification vs. model weights)."}
        </p>
      </section>

      {/* 6. Without vs. With Optimind Interactive Diff */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "痛点直击" : "Without vs. With"}</div>
            <h2 className="om-section-h">{isZh ? "不用 Optimind 与用了它的直观区别" : "Concrete Failure vs. Guarantee"}</h2>
          </div>
          <div className="om-seg-bar om-seg-scroll" role="tablist">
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

      {/* 7. Three Production Families */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "产业落地工作台" : "Visual Workbenches"}</div>
            <h2 className="om-section-h">{isZh ? "三大高频工业与科研问题域" : "Three Production Families — Zero JSON"}</h2>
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
    </div>
  );
}
