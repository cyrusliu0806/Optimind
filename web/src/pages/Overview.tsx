import { useEffect, useState } from "react";
import { MiniSpeedupCard } from "../components/Charts";
import { CONFIRM_META } from "../data/confirmSummary";
import { useLang } from "../lib/i18n";
import type { PageKey } from "../App";

export function HomePage({ onNavigate }: { onNavigate: (page: PageKey, preset?: "knapsack" | "assignment" | "jobshop") => void }) {
  const { lang } = useLang();
  const isZh = lang === "zh";
  const [liveOk, setLiveOk] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/health")
      .then((r) => r.json())
      .then((d) => setLiveOk(Boolean(d && d.status === "ok")))
      .catch(() => setLiveOk(false));
  }, []);

  const painPoints = isZh
    ? [
        ["AI 幻觉编造方案", "纯大模型直接吐出排程或数字，无法保证容量、互斥与前后继约束。", "AI 仅负责建模提议；每个候选解必须经过无状态独立验证器从零复算。"],
        ["求解器黑盒盲信", "工程系统常把“找到可行解”误标为“全局最优”。", "严格区分 OPTIMAL / FEASIBLE / UNKNOWN / PROVEN_INFEASIBLE / INVALID_SOLUTION，小规模提供穷举 Oracle 对账。"],
        ["单一算法通吃失灵", "同一套搜索策略面对指派、背包和调度时效率悬殊。", "基于实例特征路由至多项式精确算法或组合搜索；高难指派实测 938× 加速。"],
        ["只报喜不报忧的评测", "只挑有利基准掩盖弱点，落地即翻车。", "冻结 36 例确认集 108 条运行全保留：既展示指派 4/4 胜，也如实披露高难车间调度 4/4 负。"],
      ]
    : [
        ["AI hallucinations in planning", "Raw LLM outputs violate capacities, exclusions, and precedence silently.", "AI only proposes structured models; every solution passes a stateless independent recompute verifier."],
        ["Black-box optimality claims", "Systems confuse feasible incumbents with mathematically proven optima.", "Honest taxonomy separates OPTIMAL / FEASIBLE / UNKNOWN / PROVEN_INFEASIBLE / INVALID_SOLUTION, plus brute-force oracles."],
        ["One-size-fits-all search", "Running generic search blindly wastes compute where exact structure exists.", "Feature-driven routing dispatches exact polynomial solvers or portfolios — 938× faster on hard assignment."],
        ["Cherry-picked benchmarks", "Hiding negative cases breaks trust the moment real workloads arrive.", "All 108 frozen confirmation runs retained: Assignment 4/4 win AND hard Job-Shop 4/4 loss disclosed openly."],
      ];

  const domains = isZh
    ? [
        { key: "knapsack" as const, tag: "0-1 背包", title: "算力与预算配置", desc: "在有限预算或设备容量下最大化综合收益。内置 Exact DP、贪心与局部搜索及容量装载可视化。" },
        { key: "assignment" as const, tag: "指派匹配", title: "团队与设备调度", desc: "在禁配与容量限制下最小化总指派成本。内置 O(n³) 匈牙利精确算法、不可行证明与成本矩阵热图。" },
        { key: "jobshop" as const, tag: "车间调度", title: "多工序排产优化", desc: "在工序前后继与机器互斥约束下最小化总工期。内置分支定界、SPT/LPT 派工与交互甘特图。" },
      ]
    : [
        { key: "knapsack" as const, tag: "0-1 KNAPSACK", title: "Compute & Capital Allocation", desc: "Maximize total value under strict budget or capacity. Exact DP, greedy, local search, and live capacity packing bar." },
        { key: "assignment" as const, tag: "ASSIGNMENT", title: "Team & Instrument Matching", desc: "Minimize assignment cost under capacity and blocked-pair rules. Exact O(n³) Hungarian solver and cost-matrix heatmap." },
        { key: "jobshop" as const, tag: "JOB-SHOP", title: "Multi-Stage Scheduling", desc: "Minimize makespan with job precedence and machine mutual exclusion. Branch-and-bound, dispatching, and live Gantt chart." },
      ];

  const steps = isZh
    ? [
        ["01", "提议建模", "自然语言经 AI 转换为严格结构化数学模型，缺参数时主动反问澄清。"],
        ["02", "边界校验", "Schema 合法性、实例规模帽与系数界限硬拦截，杜绝异常输入进入求解器。"],
        ["03", "精确求解", "在共享单次预算下调度精确算法与启发式组合，留存完整轨迹与终止原因。"],
        ["04", "独立验证", "脱离求解器状态从零复算全部约束与目标值；小实例可选暴力 Oracle 对账。"],
      ]
    : [
        ["01", "Propose Model", "AI converts natural language into a strict math schema, requesting clarification when numbers are missing."],
        ["02", "Validate Bounds", "Schema validation, instance caps, and coefficient guards reject malformed inputs before solving."],
        ["03", "Exact Solve", "Runs exact algorithms or portfolios under a single strict budget with traceable termination reasons."],
        ["04", "Verify Independently", "Recomputes every constraint and objective from raw data with zero solver state — plus exact brute-force oracles."],
      ];

  return (
    <div className="om-stack">
      <section className="om-hero">
        <div>
          <h1>
            {isZh ? (
              <>让复杂决策，<br /><em>每一步皆可验证</em>。</>
            ) : (
              <>Turn hard decisions into <em>verified</em> solutions.</>
            )}
          </h1>
          <p className="om-hero-desc">
            {isZh
              ? "融合自然语言数学建模、特征驱动算法组合与无状态独立验证器——把“求解器声称的”与“数学证明的”彻底分开。"
              : "Unifying natural-language modeling, feature-driven algorithm portfolios, and stateless mathematical verification — separating what solvers claim from what math confirms."}
          </p>
          <div className="om-hero-cta">
            <button type="button" className="om-btn om-btn-primary" onClick={() => onNavigate("studio")}>
              {isZh ? "进入求解工作台" : "Open Studio"} →
            </button>
            <button type="button" className="om-btn" onClick={() => onNavigate("agentws")}>
              {isZh ? "体验 AI 建模" : "Try AI Agent"}
            </button>
            <button type="button" className="om-btn" onClick={() => onNavigate("researchlab")}>
              {isZh ? "查看实证研究" : "Read Evidence"}
            </button>
          </div>
          <div className="om-hero-meta">
            <span>
              <i className="om-live-dot" style={{ background: liveOk === false ? "var(--amber)" : "var(--ok)" }} />
              {liveOk === null
                ? isZh ? "连接边缘引擎…" : "Checking engine…"
                : liveOk
                  ? isZh ? "边缘引擎在线 · AI 建模已就绪" : "Edge engine live · AI modeling ready"
                  : isZh ? "离线模式" : "Offline"}
            </span>
            <span className="om-meta-sep">·</span>
            <span className="om-mono">Exact DP · Hungarian · BnB · CP-SAT</span>
          </div>
        </div>
        <MiniSpeedupCard lang={lang} />
      </section>

      <section className="om-kpi-row" aria-label={isZh ? "核心实证指标" : "Key evidence indicators"}>
        <div className="om-kpi">
          <span>{isZh ? "确认集运行次数" : "Confirm Runs"}</span>
          <strong>{CONFIRM_META.totalRows}</strong>
          <small>{isZh ? "36 个独立实例" : "36 frozen instances"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "约束违约数" : "Violations"}</span>
          <strong style={{ color: "var(--ok)" }}>{CONFIRM_META.totalViolations}</strong>
          <small>{isZh ? "全量独立复算通过" : "100% independently verified"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "高难指派提速" : "Hard Assignment"}</span>
          <strong style={{ color: "var(--brand)" }}>938×</strong>
          <small>{isZh ? "0.003s vs 2.82s" : "0.003s vs 2.82s"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "获证最优覆盖" : "Proven Optimal"}</span>
          <strong>{CONFIRM_META.provenByAdaptive}/36</strong>
          <small>{isZh ? "4/4 车间高难未获证" : "0/4 hard Job-Shop"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "请求体硬上限" : "Body Guard"}</span>
          <strong>128 KB</strong>
          <small>{isZh ? "流式校验防绕过" : "Streaming 413 cap"}</small>
        </div>
      </section>

      <section>
        <h2 className="om-section-h">{isZh ? "从第一性原理出发：为什么能赢？" : "First Principles: Why Optimind Wins"}</h2>
        <p className="om-section-sub">
          {isZh ? "直击运筹优化与智能体落地的四个真实痛点。" : "Addressing the four failure modes blocking trustworthy optimization AI."}
        </p>
        <div className="om-table-wrap">
          <table className="om-table">
            <thead>
              <tr>
                <th>{isZh ? "行业痛点" : "Industry Pain Point"}</th>
                <th>{isZh ? "常见做法风险" : "Typical Failure"}</th>
                <th>{isZh ? "Optimind 工程解法" : "Optimind Guarantee"}</th>
              </tr>
            </thead>
            <tbody>
              {painPoints.map(([p, f, s]) => (
                <tr key={p}>
                  <td><strong>{p}</strong></td>
                  <td>{f}</td>
                  <td style={{ color: "var(--ink)" }}>{s}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="om-section-h">{isZh ? "三大核心问题域（点击直达工作台）" : "Core Problem Families"}</h2>
        <p className="om-section-sub">
          {isZh ? "每类问题均配备精确求解器、启发式对照、独立验证器与交互可视化。" : "Each family ships exact solvers, heuristics, independent verifiers, and live visual output."}
        </p>
        <div className="om-grid-3">
          {domains.map((d) => (
            <button key={d.key} type="button" className="om-domain-card" onClick={() => onNavigate("studio", d.key)}>
              <span className="om-domain-tag">{d.tag}</span>
              <h3>{d.title}</h3>
              <p>{d.desc}</p>
              <strong style={{ color: "var(--brand)", fontSize: 13 }}>{isZh ? "加载示例并求解 →" : "Open preset →"}</strong>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="om-section-h">{isZh ? "四步可信验证闭环" : "Four-Stage Verification Chain"}</h2>
        <p className="om-section-sub">
          {isZh ? "AI 不得直接宣布成功；每个结果都要跨越完整数学门禁。" : "No AI output is trusted on faith — every candidate clears all four gates."}
        </p>
        <div className="om-steps">
          {steps.map(([num, title, desc]) => (
            <div className="om-step" key={num}>
              <b>{num}</b>
              <h4>{title}</h4>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
