import { useState } from "react";
import { ConfirmStudyChart } from "../components/Charts";
import { Pill } from "../components/ui";
import { CONFIRM_META, CONFIRM_SUMMARY, DEV_RUN_ROWS } from "../data/confirmSummary";
import { useLang } from "../lib/i18n";

const fmtSec = (sec: number) => (sec < 0.001 ? "<1ms" : `${sec.toFixed(3)}s`);
const CLI_SNIPPET = `# Run frozen strategy confirmation suite
PYTHONPATH=src python experiments/run_strategies.py

# Full backend verification suite (exact solvers, oracles, tamper checks, AI guards)
PYTHONPATH=src python -m pytest tests/ -q

# Launch Python CP-SAT engine & React workspace
PYTHONPATH=src python -m uvicorn optimind.webapi:app --port 8031
cd web && npm run dev`;

export function ResearchPage() {
  const { lang } = useLang();
  const isZh = lang === "zh";
  const [copied, setCopied] = useState(false);

  const copyCli = () => {
    navigator.clipboard?.writeText(CLI_SNIPPET).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <div className="om-stack">
      <div className="om-page-head">
        <div>
          <h1>{isZh ? "实证研究与诚实边界" : "Research & Honest Evidence"}</h1>
          <p>
            {isZh
              ? "全部数字均直接取自仓库冻结的实验 JSONL 记录。我们同时展示决定性获胜与明确失利的场景，不筛选、不粉饰。"
              : "Every figure below comes directly from append-only JSONL logs committed in this repository. Wins, ties, and losses are all retained."}
          </p>
        </div>
        <Pill text={`${CONFIRM_META.totalRows} ${isZh ? "条冻结记录" : "frozen runs"}`} tone="ok" dot />
      </div>

      <section className="om-kpi-row">
        <div className="om-kpi">
          <span>{isZh ? "独立确认实例" : "Confirm Instances"}</span>
          <strong>{CONFIRM_META.totalInstances}</strong>
          <small>{isZh ? "3 类 × 3 规模 × 4 种子" : "3 types × 3 tiers × 4 seeds"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "高难指派优势" : "Assignment (H)"}</span>
          <strong style={{ color: "var(--ok)" }}>938×</strong>
          <small>{isZh ? "114 vs 465 · 0.003s" : "114 vs 465 · 0.003s"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "高难调度负结果" : "Job-Shop (H)"}</span>
          <strong style={{ color: "var(--danger)" }}>4/4 {isZh ? "负" : "loss"}</strong>
          <small>{isZh ? "1385.25 vs 1358" : "1385.25 vs 1358"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "约束违约总数" : "Total Violations"}</span>
          <strong style={{ color: "var(--ok)" }}>{CONFIRM_META.totalViolations}</strong>
          <small>{isZh ? "全量独立验证通过" : "0 across 108 runs"}</small>
        </div>
        <div className="om-kpi">
          <span>{isZh ? "自适应获证最优" : "Adaptive Proven"}</span>
          <strong>{CONFIRM_META.provenByAdaptive}/36</strong>
          <small>{isZh ? "单次预算 3.0s" : "3.0s hard budget"}</small>
        </div>
      </section>

      <section className="om-card om-stack" style={{ gap: 16 }}>
        <div>
          <h2 className="om-section-h">{isZh ? "独立确认集结果（无事后调参）" : "Independent Confirmation Split (Frozen)"}</h2>
          <p className="om-section-sub" style={{ marginBottom: 0 }}>
            {isZh
              ? "随机种子与开发集完全隔离；A = 单一 CP-SAT，B = 固定组合，C = 自适应策略（每项单次预算 3.0s）。"
              : "Seeds strictly disjoint from dev split; A = fixed CP-SAT, B = fixed portfolio, C = adaptive policy (3.0s budget each)."}
          </p>
        </div>

        <ConfirmStudyChart lang={lang} />

        <div className="om-table-wrap">
          <table className="om-table">
            <thead>
              <tr>
                <th>{isZh ? "问题族 / 规模" : "Family / Tier"}</th>
                <th>{isZh ? "C 胜 / 平 / 负" : "C W / T / L"}</th>
                <th>{isZh ? "C 获证最优" : "C Proven"}</th>
                <th>{isZh ? "均值目标 A / B / C" : "Mean Obj A / B / C"}</th>
                <th>{isZh ? "均值耗时 A / B / C" : "Mean Wall A / B / C"}</th>
              </tr>
            </thead>
            <tbody>
              {CONFIRM_SUMMARY.map((r) => (
                <tr key={`${r.type}-${r.tier}`}>
                  <td className="om-mono"><strong>{r.type} · {r.tier}</strong></td>
                  <td>
                    <Pill
                      text={
                        r.win > 0
                          ? `${r.win} W / 0 T / 0 L`
                          : r.loss > 0
                            ? `0 W / 0 T / ${r.loss} L`
                            : `0 W / ${r.tie} T / 0 L`
                      }
                      tone={r.win > 0 ? "ok" : r.loss > 0 ? "danger" : "muted"}
                    />
                  </td>
                  <td className="om-mono">{r.provenC}/{r.n}</td>
                  <td className="om-mono">
                    {r.meanObjA} / {r.meanObjB} /{" "}
                    <strong style={r.loss > 0 ? { color: "var(--danger)" } : r.win > 0 ? { color: "var(--ok-text)" } : undefined}>
                      {r.meanObjC}
                    </strong>
                  </td>
                  <td className="om-mono">{fmtSec(r.meanWallA)} / {fmtSec(r.meanWallB)} / <strong>{fmtSec(r.meanWallC)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="om-callout warn">
          <strong>{isZh ? "诚实的适用条件结论：" : "Honest applicability takeaway:"}</strong>{" "}
          {isZh
            ? "当问题族存在快速精确多项式算法时（如指派 + 匈牙利算法），自适应策略取得压倒性优势（0.003s 达 114 并获证最优，基线 CP-SAT 耗时 2.816s 仅达 465，提速 938×）。但在仅靠长期搜索的高难车间调度（18×18）上，预算切片稀释了 CP-SAT 搜索深度，导致 4/4 落后（1385.25 vs 1358，0/4 获证）。样本量较小（每层 4 种子），不宣称统计显著性。原始记录："
            : "Adaptive routing wins decisively when a fast exact polynomial algorithm exists (hard assignment via Hungarian: 0.003s / cost 114 proven vs CP-SAT 2.816s / cost 465 — 938× faster). On search-only hard Job-Shop instances, slicing the budget dilutes CP-SAT depth, causing a 4/4 loss (1385.25 vs 1358, 0/4 proven). With 4 seeds per tier, no statistical significance is claimed. Raw log: "}
          <span className="om-mono" style={{ fontSize: 12 }}>{CONFIRM_META.file}</span>
        </div>
      </section>

      <section className="om-grid-even">
        <div className="om-card om-stack" style={{ gap: 12 }}>
          <h2 className="om-section-h" style={{ marginBottom: 0 }}>{isZh ? "开发集对照记录（3.0s 预算）" : "Development Split (3.0s budget)"}</h2>
          <div className="om-table-wrap">
            <table className="om-table">
              <thead>
                <tr>
                  <th>{isZh ? "实例" : "Instance"}</th>
                  <th>{isZh ? "目标值" : "Obj"}</th>
                  <th>A</th>
                  <th>B</th>
                  <th>C</th>
                </tr>
              </thead>
              <tbody>
                {DEV_RUN_ROWS.map((r) => (
                  <tr key={r.inst}>
                    <td>{r.inst}</td>
                    <td className="om-mono">{r.obj}</td>
                    <td className="om-mono">{fmtSec(r.tA)}</td>
                    <td className="om-mono">{fmtSec(r.tB)}</td>
                    <td className="om-mono"><strong>{fmtSec(r.tC)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>
            {isZh
              ? "开发集 6 个实例上三种策略目标值完全相同，优势仅体现在抵达最优解的耗时。"
              : "All 3 strategies matched objective quality on all 6 dev instances; measured differences are runtime only."}
          </p>
        </div>

        <div className="om-card om-stack" style={{ gap: 14 }}>
          <h2 className="om-section-h" style={{ marginBottom: 0 }}>{isZh ? "三大问题数学建模与预算语义" : "Formulations & Budget Semantics"}</h2>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.75, color: "var(--ink-soft)" }}>
            <li>
              <strong>0-1 Knapsack</strong> — <span className="om-mono">max Σ vᵢxᵢ, s.t. Σ wᵢxᵢ ≤ C, xᵢ ∈ {"{0,1}"}</span>.{" "}
              {isZh ? "求解：精确动态规划 / 性价比贪心 / 局部搜索 / CP-SAT。" : "Solvers: exact DP, greedy ratio, local search, CP-SAT."}
            </li>
            <li>
              <strong>Assignment</strong> — <span className="om-mono">min Σ c(a,t)xₐₜ</span>.{" "}
              {isZh ? "含代理容量与禁配约束，匈牙利算法 O(n³) 可给出精确解或不可行证明。" : "Per-agent capacity & blocked pairs; O(n³) Hungarian gives exact solution or infeasibility proof."}
            </li>
            <li>
              <strong>Job-Shop</strong> — <span className="om-mono">min Cmax</span>.{" "}
              {isZh ? "含工序前后继与机器互斥，支持分支定界、SPT/LPT 派工与交换邻域搜索。" : "Precedence chains and machine no-overlap; branch-and-bound, SPT/LPT, swap local search."}
            </li>
            <li>
              <strong>{isZh ? "双轨预算语义：" : "Dual budget semantics:"}</strong>{" "}
              {isZh
                ? "单调时钟硬墙钟预算 + CP-SAT 确定性步数账本，显式记录终止原因（solver_proved / wall_budget / det_budget / algorithm_completed）。"
                : "Shared monotonic wall-clock deadline plus CP-SAT deterministic ledger with explicit termination reasons."}
            </li>
          </ul>
        </div>
      </section>

      <section className="om-card om-stack" style={{ gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 className="om-section-h" style={{ marginBottom: 0 }}>{isZh ? "一键复现" : "Reproduce Locally"}</h2>
          <button type="button" className="om-btn" onClick={copyCli}>
            {copied ? (isZh ? "已复制" : "Copied") : (isZh ? "复制命令" : "Copy CLI")}
          </button>
        </div>
        <pre
          className="om-mono"
          style={{
            margin: 0,
            padding: "14px 16px",
            borderRadius: "var(--radius-md)",
            background: "var(--input)",
            border: "1px solid var(--line)",
            fontSize: 12.5,
            lineHeight: 1.65,
            overflowX: "auto",
            color: "var(--ink-soft)",
          }}
        >{CLI_SNIPPET}</pre>
      </section>
    </div>
  );
}
