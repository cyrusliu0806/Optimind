import { createContext, useContext, useState, type ReactNode } from 'react'

// 轻量双语体系：英文为国际默认语言，中文完整可切换。
// Lightweight bilingual system: English is the international default; Chinese fully switchable.
// 仅自然语言文案入典；算法名/状态码/字段名等技术专名保持原样（proper nouns stay as-is）。

export type Lang = 'en' | 'zh'

const DICT = {
  // ---- shell ----
  'brand.name': { en: 'Optimind', zh: 'Optimind' },
  'brand.tagline': {
    en: 'Complex Problems. Intelligent Decisions. Verified Solutions.',
    zh: '复杂问题，智能决策，可信解答。',
  },
  'brand.sub': {
    en: 'Autonomous Optimization & Decision Intelligence Platform',
    zh: '自主优化与智能决策平台',
  },
  'nav.workspace': { en: 'Workspace', zh: '工作区' },
  'nav.home': { en: 'Overview', zh: '总览' },
  'nav.studio': { en: 'Optimization Studio', zh: '优化工作台' },
  'nav.arena': { en: 'Algorithm Arena', zh: '算法竞技场' },
  'nav.agentiq': { en: 'Agent Intelligence', zh: '决策透视' },
  'nav.agentws': { en: 'Agent Workspace', zh: '智能体工作台' },
  'nav.verify': { en: 'Verification Center', zh: '验证中心' },
  'nav.research': { en: 'Research & Evidence', zh: '研究与证据' },
  'nav.veriflow.group': { en: 'VeriFlow Research Workbench', zh: 'VeriFlow 科研工作台' },
  'nav.veriflow.hint': {
    en: 'Legacy research module — requires its own backend service.',
    zh: '既有科研模块——需启动其独立后端服务。',
  },
  'shell.backendDown': {
    en: 'Optimind runs standalone. The legacy VeriFlow workbench needs its backend on port 8000.',
    zh: 'Optimind 可独立运行。既有 VeriFlow 工作台需在 8000 端口启动其后端。',
  },
  'shell.logout': { en: 'End session', zh: '结束会话' },
  'shell.lang': { en: '中文', zh: 'English' },

  // ---- overview ----
  'home.kicker': { en: 'Autonomous Optimization & Decision Intelligence Platform', zh: '自主优化与智能决策平台' },
  'home.title1': { en: 'Optimind turns optimization problems into', zh: 'Optimind 将优化问题转化' },
  'home.title2': { en: 'verified decisions.', zh: '为可信决策。' },
  'home.intro': {
    en: 'Model a problem, solve it with exact algorithms and CP-SAT search under a shared compute budget, and require every answer to pass an independent verifier. Optimind separates what solvers claim from what mathematics confirms.',
    zh: '建模问题，在共享计算预算下用精确算法与 CP-SAT 搜索求解，并要求每个答案通过独立验证器。Optimind 把"求解器声称的"与"数学确认的"分开。',
  },
  'home.problems.title': { en: 'Problem types', zh: '支持的问题类型' },
  'home.problems.knapsack': { en: '0-1 Knapsack — maximize value under a capacity budget', zh: '0-1 背包——容量预算下最大化价值' },
  'home.problems.assignment': { en: 'Assignment — minimize cost with per-agent capacity and allowed-pair constraints', zh: '指派——带容量与禁配约束的成本最小化' },
  'home.problems.jobshop': { en: 'Job-Shop — minimize makespan under machine mutual exclusion', zh: 'Job-Shop 调度——机器互斥下最小化总工期' },
  'home.chain.title': { en: 'The verification chain', zh: '验证链' },
  'home.chain.1': { en: 'Solver status — CP-SAT reports optimality; never treated as an independent proof', zh: '求解器状态——CP-SAT 报告最优性，绝不当作独立证明' },
  'home.chain.2': { en: 'Independent verifier — full recomputation of constraints and objective from raw data', zh: '独立验证器——从原始数据完整复算约束与目标' },
  'home.chain.3': { en: 'Oracle tier — exact brute force confirms optimality on small instances', zh: 'Oracle 层——精确穷举在小实例上确认最优性' },
  'home.chain.4': { en: 'Consistency audit — a claimed optimum that loses to a verified incumbent is flagged', zh: '一致性审计——声称最优却输给已验证可行解时会被标记' },
  'home.try.title': { en: 'Try it now', zh: '立即体验' },
  'home.try.1': { en: 'Open Optimization Studio and load a built-in example', zh: '打开优化工作台并载入内置示例' },
  'home.try.2': { en: 'Compare algorithms under equal budgets in the Arena', zh: '在竞技场以等额预算对比算法' },
  'home.try.3': { en: 'Watch the adaptive policy reason in Agent Intelligence', zh: '在决策透视观察自适应策略的推理' },
  'home.cta.studio': { en: 'Open Studio', zh: '进入工作台' },

  // ---- studio ----
  'studio.kicker': { en: 'Optimization Studio', zh: '优化工作台' },
  'studio.subtitle': { en: 'Define, solve and verify — every incumbent passes the independent verifier.', zh: '定义、求解、验证——每个解都必须通过独立验证器。' },
  'studio.budget': { en: 'Solve budget (shared by all algorithms)', zh: '求解预算（所有算法共享）' },
  'studio.solve': { en: 'Solve', zh: '求解' },
  'studio.oracle': { en: 'Brute-force oracle cross-check (small instances)', zh: '穷举 Oracle 对照（小实例）' },
  'studio.hint': {
    en: 'P0 portfolio: CP-SAT (single-threaded) + constructive greedy. LLM hooks may only propose — mathematical correctness is decided by CP-SAT proofs and the independent verifier.',
    zh: 'P0 组合：CP-SAT（单线程）+ 构造式贪心。LLM 挂钩只能"提议"——数学正确性由 CP-SAT 证明与独立验证器裁决。',
  },
  'studio.result': { en: 'Result', zh: '求解结果' },
  'studio.best': { en: 'Best', zh: '最优' },
  'studio.trace': { en: 'Agent trace (closed-loop steps)', zh: 'Agent 轨迹（闭环步骤）' },
  'studio.oracleTitle': { en: 'Brute-force oracle (independent of CP-SAT)', zh: '穷举 Oracle（独立于 CP-SAT）' },
  'studio.col.solver': { en: 'Solver', zh: '求解器' },
  'studio.col.status': { en: 'Status', zh: '状态' },
  'studio.col.objective': { en: 'Objective', zh: '目标值' },
  'studio.col.bound': { en: 'Bound', zh: '界限' },
  'studio.col.time': { en: 'Time', zh: '耗时' },
  'studio.col.valid': { en: 'Verified', zh: '验证' },

  // ---- arena ----
  'arena.subtitle': {
    en: 'Benchmark mode = equal independent budgets per algorithm (scientific comparison); Portfolio mode = one shared budget (real decisions).',
    zh: 'Benchmark 模式=每算法独立等额预算（科研对照）；Portfolio 模式=共享总预算（实际决策）。',
  },
  'arena.algorithms': { en: 'Algorithms', zh: '算法' },
  'arena.totalBudget': { en: 'Total budget', zh: '总预算' },
  'arena.run': { en: 'Run Arena', zh: '运行竞技场' },
  'arena.result': { en: 'Arena Result', zh: '竞技场结果' },
  'arena.winner': { en: 'Winner', zh: '优胜' },
  'arena.alarm': {
    en: 'Consistency violation (claimed-OPTIMAL contradicts a verified incumbent — never silently ranked):',
    zh: '一致性矛盾（声称最优与已验证可行解冲突——绝不静默排名）：',
  },
  'arena.col.slice': { en: 'Slice', zh: '预算切片' },
  'arena.col.term': { en: 'Termination', zh: '终止原因' },
  'arena.mode.benchmark': { en: 'Benchmark · equal budgets', zh: 'Benchmark · 等额预算' },
  'arena.mode.portfolio': { en: 'Portfolio · shared budget', zh: 'Portfolio · 共享预算' },

  // ---- agent intelligence ----
  'agentiq.kicker': { en: 'Adaptive policy — deterministic rules; no LLM autonomy claims', zh: '自适应策略——确定性规则，不宣称 LLM 自主' },
  'agentiq.subtitle': {
    en: 'Why an algorithm was chosen, how much budget each step received, when it switched, and why it stopped — all from the real execution trace.',
    zh: '为何选择该算法、每步拿到多少预算、何时切换、为何停止——全部来自真实执行轨迹。',
  },
  'agentiq.features': { en: 'Instance features (decision basis)', zh: '实例特征（决策依据）' },
  'agentiq.timeline': { en: 'Decision timeline (real trace)', zh: '决策时间线（真实轨迹）' },
  'agentiq.reason': { en: 'Selection reason', zh: '选择原因' },
  'agentiq.stop.proven': { en: 'Proof obtained — stopped early', zh: '已获证明，提前停止' },
  'agentiq.stop.budget': { en: 'Budget exhausted', zh: '预算耗尽' },
  'agentiq.stop.steps': { en: 'Agent step limit', zh: 'Agent 步数上限' },
  'agentiq.stop.plan': { en: 'Plan completed', zh: '计划执行完毕' },

  // ---- verification center ----
  'verify.subtitle': {
    en: 'Recompute any candidate solution independently (no solver state): per-constraint checks + objective recomputation + problem digest. The built-in example forges objective 200 — the verifier must reject it.',
    zh: '对任意候选解做独立复算（不读求解器状态）：逐约束检查 + 目标值重算 + 哈希摘要。内置示例伪造目标值 200——验证器应拒绝。',
  },
  'verify.problem': { en: 'Problem instance', zh: '问题实例' },
  'verify.solution': { en: 'Candidate solution', zh: '候选解' },
  'verify.run': { en: 'Verify independently', zh: '独立验证' },
  'verify.download': { en: 'Download verification record (JSON)', zh: '下载验证记录（JSON）' },
  'verify.pass': { en: 'FEASIBLE · verified', zh: '可行 · 验证通过' },
  'verify.reject': { en: 'REJECTED · verification failed', zh: '已拒绝 · 验证未通过' },
  'verify.method': { en: 'Independent recomputation (no solver state)', zh: '独立复算（不读求解器状态）' },

  // ---- research ----
  'research.subtitle': {
    en: 'Mathematics, mechanisms, frozen experiments, and honest limitations — consistent with the code in this repository.',
    zh: '数学、机制、冻结实验与如实局限——与本仓库代码一致。',
  },
  'research.models': { en: 'Mathematical models', zh: '数学模型' },
  'research.adaptive': { en: 'Adaptive selection mechanism', zh: '自适应选择机制' },
  'research.budget': { en: 'Budget semantics', zh: '预算语义' },
  'research.experiments': { en: 'Frozen experiments', zh: '冻结实验' },
  'research.negatives': { en: 'Negative results & limitations', zh: '负面结果与局限' },
  'research.repro': { en: 'Reproduction', zh: '复现' },
} as const

export type DictKey = keyof typeof DICT

const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: DictKey) => string }>({
  lang: 'en',
  setLang: () => {},
  t: (k) => (DICT[k] ? DICT[k].en : String(k)),
})

export function LangProvider({ children }: { children: ReactNode }) {
  // 默认英文（国际交付），选择持久化在 localStorage。
  // English by default (international delivery); choice persisted in localStorage.
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('optimind-lang') as Lang) || 'en')
  const t = (k: DictKey) => (DICT[k] ? DICT[k][lang] : String(k))
  const set = (l: Lang) => {
    setLang(l)
    localStorage.setItem('optimind-lang', l)
  }
  return <LangCtx.Provider value={{ lang, setLang: set, t }}>{children}</LangCtx.Provider>
}

export function useLang() {
  return useContext(LangCtx)
}
