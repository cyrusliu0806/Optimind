import { useState } from "react";
import type { Lang } from "../lib/i18n";

const NODES = [
  {
    id: "nl",
    num: "01",
    enShort: "Plain Language",
    zhShort: "自然语言指令",
    enSub: "EN / ZH / Form",
    zhSub: "中英 / 表格",
    x: 16,
    color: "var(--brand)",
    enTitle: "No JSON Required — Multi-Modal Entry",
    zhTitle: "零门槛入口：一句话或电子表格",
    enDesc: "Users enter plain English or Chinese instructions, edit spreadsheet-like tables, or send REST JSON. Body size is strictly capped via streaming 128 KB inspection (413 rejection before parsing).",
    zhDesc: "支持直接输入一句话需求、在可视化表格中增删数值，或调用标准 REST 接口；请求体经 128 KB 流式硬校验，解析前即拦截超限负载（HTTP 413）。",
    enSpec: "Guard: 128 KB stream cap · Concurrency limit = 4 · 18s deadline",
    zhSpec: "防护：128 KB 流式上限 · 并发槽位 4 · 18s 超时预算",
  },
  {
    id: "ir",
    num: "02",
    enShort: "Typed Schema IR",
    zhShort: "强类型中间表示",
    enSub: "Zero code-gen",
    zhSub: "零代码执行风险",
    x: 170,
    color: "var(--brand)",
    enTitle: "Typed IR Instead of Free-Form Python Execution",
    zhTitle: "核心创新 1：强类型 IR 替代自由代码生成",
    enDesc: "Unlike code-gen OR agents that emit arbitrary Python/Pyomo scripts (syntax errors, sandbox risk), Optimind compiles text into strict Pydantic/TS schemas and stops to ask clarifying questions whenever numbers are missing.",
    zhDesc: "区别于直接生成 Python/Pyomo 脚本的代码型智能体（易报错且具沙箱风险），Optimind 将自然语言收敛为强类型模式；缺少关键参数时触发反问门禁，严禁虚构数值。",
    enSpec: "Innovation: Safe Edge execution · Zero eval() · Missing-data gate",
    zhSpec: "创新点：边缘安全运行 · 零代码执行 · 缺参必追问",
  },
  {
    id: "feat",
    num: "03",
    enShort: "Feature Extractor",
    zhShort: "实例特征提取",
    enSub: "n, C, n·C, density",
    zhSub: "规模/密度/负荷",
    x: 324,
    color: "var(--amber)",
    enTitle: "Deterministic Structural Profiling",
    zhTitle: "确定性实例结构画像",
    enDesc: "Computes exact features before solving: DP table cell count (n × (C+1)), capacity ratio, assignment allowed-pair density, agent capacity, and per-machine load spread.",
    zhDesc: "求解前提取可复现特征：背包 DP 状态表规模 n×(C+1)、容量比、指派矩阵允许率与成本跨度、车间各机器负荷极值。",
    enSpec: "Reproducible: Identical inputs always yield identical feature vectors",
    zhSpec: "可复现：相同输入必产生完全一致的特征向量与路由决策",
  },
  {
    id: "router",
    num: "04",
    enShort: "Exact Router",
    zhShort: "多项式优先路由",
    enSub: "DP / Hung / CP-SAT",
    zhSub: "DP/匈牙利/CP-SAT",
    x: 478,
    color: "var(--ok)",
    enTitle: "Polynomial-First Portfolio with Dual-Budget Ledger",
    zhTitle: "核心创新 3：多项式精确优先路由 + 双轨预算账本",
    enDesc: "Routes straight to exact O(n³) Hungarian or O(n·C) DP when polynomial structure applies; falls back to CP-SAT / BnB / dispatch under a shared monotonic wall-clock + deterministic-time ledger.",
    zhDesc: "存在多项式精确结构时直接调度 O(n³) 匈牙利或 O(n·C) 动态规划；否则在单调墙钟 + 确定性步数双轨账本下执行搜索与派工，并显式记录终止原因。",
    enSpec: "Result: 938× faster on n=60 blocked assignment (0.003s vs 2.816s)",
    zhSpec: "实测：n=60 禁配指派提速 938×（0.003s vs 2.816s，成本 114 vs 465）",
  },
  {
    id: "verify",
    num: "05",
    enShort: "Stateless Verifier",
    zhShort: "无状态独立验证",
    enSub: "Zero solver trust",
    zhSub: "零信任从零复算",
    x: 632,
    color: "var(--danger)",
    enTitle: "Independent Recompute + Brute-Force Oracle Tier",
    zhTitle: "核心创新 2：无状态独立复算 + 暴力 Oracle 交叉对账",
    enDesc: "Reads zero solver state: recomputes every capacity, uniqueness, blocked-pair, precedence, and no-overlap rule from raw data plus objective sum. Consistency Alarm flags any claimed OPTIMAL contradicted by a valid incumbent.",
    zhDesc: "完全不读求解器内部状态，从原始数据逐项重算容量、唯一性、禁配、工序顺序、互斥与目标和；小规模实例另设 2ⁿ / n! 穷举 Oracle 对账，冲突即刻报警。",
    enSpec: "Confirm Set: 0 violations across 108 runs · tamper claims rejected",
    zhSpec: "实证：确认集 108 次运行 0 违约 · 虚报/超载/撞车 100% 拦截",
  },
  {
    id: "cert",
    num: "06",
    enShort: "Proof Artifact",
    zhShort: "可审计证明产物",
    enSub: "SHA-256 + Trace",
    zhSub: "摘要 + 轨迹证书",
    x: 786,
    color: "var(--brand)",
    enTitle: "Downloadable Certificate & Visual Proof",
    zhTitle: "核心创新 4：SHA-256 摘要证书与可解释可视化",
    enDesc: "Outputs an honest status (OPTIMAL / FEASIBLE / UNKNOWN / PROVEN_INFEASIBLE), problem digest, visual packing bar / cost matrix / Gantt schedule, full decision trace, and exportable JSON/HTML briefs.",
    zhDesc: "输出诚实状态分级、问题实例 SHA-256 摘要、直观装载条/成本矩阵/甘特图、逐步路由轨迹，以及可导出审计的 JSON 验证证书与 HTML 决策简报。",
    enSpec: "Auditability: Negative benchmark results preserved append-only",
    zhSpec: "可审计：负面实验结果只增不删，全程留痕可复现",
  },
];

export function InteractivePipelineDiagram({ lang }: { lang: Lang }) {
  const isZh = lang === "zh";
  const [activeId, setActiveId] = useState("router");
  const active = NODES.find((n) => n.id === activeId) || NODES[3];

  return (
    <div className="om-arch-card">
      <div className="om-arch-head">
        <strong>{isZh ? "点击任意模块，查看底层工程机制与创新点" : "Click any stage to inspect the mechanism and innovation"}</strong>
        <span className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
          {isZh ? "6 阶段可信闭环" : "6-stage verified pipeline"}
        </span>
      </div>

      <div className="om-svg-scroll">
        <svg viewBox="0 0 940 128" className="om-arch-svg" role="img" aria-label="Optimind 6-stage architecture">
          <defs>
            <marker id="om-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,1 L7,4 L0,7 Z" fill="var(--line-strong)" />
            </marker>
          </defs>
          {NODES.slice(0, -1).map((n, i) => (
            <line
              key={`edge-${n.id}`}
              x1={n.x + 136}
              y1={64}
              x2={NODES[i + 1].x - 2}
              y2={64}
              stroke="var(--line-strong)"
              strokeWidth="2"
              markerEnd="url(#om-arrow)"
            />
          ))}
          {NODES.map((n) => {
            const on = n.id === activeId;
            return (
              <g
                key={n.id}
                onClick={() => setActiveId(n.id)}
                style={{ cursor: "pointer" }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setActiveId(n.id); }}
              >
                <rect
                  x={n.x}
                  y={20}
                  width={136}
                  height={88}
                  rx={8}
                  fill={on ? "var(--brand-dim)" : "var(--surface)"}
                  stroke={on ? "var(--brand)" : "var(--line-strong)"}
                  strokeWidth={on ? 2.2 : 1.2}
                />
                <rect x={n.x} y={20} width={136} height={5} rx={2} fill={on ? "var(--brand)" : n.color} />
                <text x={n.x + 12} y={44} fill={on ? "var(--brand)" : "var(--muted)"} fontSize="11" fontWeight="700" fontFamily="var(--font-mono)">
                  {n.num}
                </text>
                <text x={n.x + 12} y={68} fill="var(--ink)" fontSize="13.5" fontWeight="600" fontFamily="var(--font-body)">
                  {isZh ? n.zhShort : n.enShort}
                </text>
                <text x={n.x + 12} y={89} fill="var(--muted)" fontSize="10.8" fontFamily="var(--font-mono)">
                  {isZh ? n.zhSub : n.enSub}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="om-arch-detail">
        <div>
          <span className="om-arch-badge om-mono">{active.num}</span>
          <h3>{isZh ? active.zhTitle : active.enTitle}</h3>
          <p>{isZh ? active.zhDesc : active.enDesc}</p>
        </div>
        <div className="om-arch-spec om-mono">
          {isZh ? active.zhSpec : active.enSpec}
        </div>
      </div>
    </div>
  );
}

export function DualProofChart({ lang }: { lang: Lang }) {
  const isZh = lang === "zh";
  const minL = Math.log10(0.001);
  const maxL = Math.log10(4.0);
  const w = (sec: number) => `${Math.max(4, ((Math.log10(Math.max(0.001, sec)) - minL) / (maxL - minL)) * 100)}%`;

  const winRows = [
    { name: isZh ? "单一 CP-SAT" : "Fixed CP-SAT", time: "2.816s", cost: 465, pct: w(2.816), color: "var(--muted-dim)" },
    { name: isZh ? "固定组合" : "Fixed Portfolio", time: "3.007s", cost: 114, pct: w(3.007), color: "var(--amber)" },
    { name: isZh ? "Optimind 路由" : "Optimind Adaptive", time: "0.003s", cost: 114, pct: w(0.003), color: "var(--ok)" },
  ];

  const lossRows = [
    { name: isZh ? "单一 CP-SAT" : "Fixed CP-SAT", time: "2.328s", obj: 1358, pct: (1358 / 1450) * 100 + "%", color: "var(--muted-dim)" },
    { name: isZh ? "固定组合" : "Fixed Portfolio", time: "2.926s", obj: 1358, pct: (1358 / 1450) * 100 + "%", color: "var(--amber)" },
    { name: isZh ? "Optimind 路由" : "Optimind Adaptive", time: "2.044s", obj: 1385.25, pct: (1385.25 / 1450) * 100 + "%", color: "var(--danger)" },
  ];

  return (
    <div className="om-grid-even">
      <div className="om-proof-card win">
        <div className="om-proof-head">
          <div>
            <span className="om-outcome win">{isZh ? "4/4 决定性胜出 · 对数时间轴" : "4/4 WIN · LOG RUNTIME"}</span>
            <h3>{isZh ? "高难指派（n=60，15% 禁配）" : "Hard Assignment (n=60, 15% blocked)"}</h3>
          </div>
          <strong className="om-proof-big">938×</strong>
        </div>
        <div className="om-proof-bars">
          {winRows.map((r) => (
            <div className="om-proof-row" key={r.name}>
              <span>{r.name}</span>
              <div className="om-proof-track"><i style={{ width: r.pct, background: r.color }} /></div>
              <em className="om-mono">{r.time} · c={r.cost}</em>
            </div>
          ))}
        </div>
        <p className="om-proof-foot">
          {isZh
            ? "路由识别指派结构后直接调度 O(n³) 匈牙利算法，3ms 获证最优成本 114，较单一 CP-SAT 降低 75.5% 成本。"
            : "Feature router dispatches exact O(n³) Hungarian: proves optimal cost 114 in 3 ms (-75.5% vs fixed CP-SAT 465)."}
        </p>
      </div>

      <div className="om-proof-card loss">
        <div className="om-proof-head">
          <div>
            <span className="om-outcome loss">{isZh ? "4/4 诚实负结果 · 工期越短越优" : "4/4 HONEST LOSS · LOWER IS BETTER"}</span>
            <h3>{isZh ? "高难车间调度（18×18，324 工序）" : "Hard Job-Shop (18×18, 324 ops)"}</h3>
          </div>
          <strong className="om-proof-big" style={{ color: "var(--danger)" }}>+2.0%</strong>
        </div>
        <div className="om-proof-bars">
          {lossRows.map((r) => (
            <div className="om-proof-row" key={r.name}>
              <span>{r.name}</span>
              <div className="om-proof-track"><i style={{ width: r.pct, background: r.color }} /></div>
              <em className="om-mono">{r.time} · {r.obj}</em>
            </div>
          ))}
        </div>
        <p className="om-proof-foot">
          {isZh
            ? "仅靠长期搜索且无快速精确多项式解时，预算切片会稀释 CP-SAT 搜索深度（0/4 获证）。下一版计划引入低收益切片裁剪与热启动。"
            : "When no polynomial exact solver exists, budget slicing dilutes CP-SAT depth (0/4 proved). Fix queued: adaptive slice pruning + warm start."}
        </p>
      </div>
    </div>
  );
}
