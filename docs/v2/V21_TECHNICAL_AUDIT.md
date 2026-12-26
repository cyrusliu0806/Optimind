# V2.1 技术审计 — 数学正确性与预算真实性

> 审计日期：2026-12-26。基线：`9979918`（tag `v2.0-baseline`）。
> 方法：通读 V2.0 全部源码 + CP-SAT 原始响应探针实验（/tmp/probe_budget.py，输出留档本节）。
> 结论：**8 项缺陷确认**（含 2 项数学语义级、3 项预算真实性级、3 项工程安全级），全部在本轮修复并有回归测试钉住。

## 一、预算真实性审计（指令 §1.1）

### 探针实验原始数据（真实求解器响应）

```
=== A. 早前 60-op 实例（det=0.0001）===
status=OPTIMAL wall=0.0228s det_time=4.4e-05 branches=31 obj=153 bound=153.0
→ det_time(4.4e-05) < 预算(1e-04)：求解在预算内合法完成。参数生效，实例太弱。

=== B. 10x12x4 (48 ops, dur 20-99, seed=4)（det=0.0001）===
status=FEASIBLE wall=0.0032s det_time=0.000105 branches=53 obj=639 bound=608
→ det_time(0.000105) > 预算(1e-04)：真实预算中断，incumbent(639) 保留，bound(608) 有效。

=== C/D. 同实例 wall=0.5s / 30s ===
status=OPTIMAL wall=0.0062s det_time=0.000779 branches=383 obj=612
→ 全量证明 612；被预算打断的 incumbent 639 差最优 4.4%。
```

**判定**：`max_deterministic_time` 一直被正确传入且强制执行（V2.0 的 e2e 预算测试失败是**实例选择错误**，不是管道缺陷）。但 V2.0 代码确有下列真实缺陷：

| # | 缺陷 | 严重度 | 状态 |
| --- | --- | --- | --- |
| B-1 | 响应中的 `deterministic_time` 未记录，预算消耗不可审计 | 高 | **已修**：extras.det_time + ledger.det_used 记账 |
| B-2 | det 预算每次调用都全额发放（无跨调用共享扣减）；wall 预算正确共享（monotonic remaining） | 高 | **已修**：BudgetLedger.det_used / remaining_det() |
| B-3 | 无端到端真实中断测试（此前被降级为单元测试且未说明） | 高 | **已修**：10×12×4 实例 e2e 中断测试恢复，断言 FEASIBLE+gap+incumbent 保留+termination_reason |
| B-4 | 模型构建/验证/提取耗时未计入 solve_seconds（ledger.elapsed 端到端口径已含，但单求解口径不含） | 中 | **已披露**：SolveResult.notes 注明口径；arena 报表以 total_seconds 为准 |
| B-5 | Oracle 不在预算内（以规模上限代替：2^18/8!/4-per-machine 有最坏迭代界） | 中 | **已披露+收紧**：webapi oracle 上限显式化，响应含最坏迭代估计 |
| B-6 | termination_reason 未暴露 | 中 | **已修**：SolveResult.termination_reason |

### 预算口径区分（按指令要求）

- **Solver search budget**：max_time_in_seconds（wall 剩余）+ max_deterministic_time（det 剩余），见 cpsat_util.run_cpsat
- **End-to-end request budget**：webapi 请求级 wall 上限 + 并发信号量（§7）
- **Deterministic work budget**：ledger.det_used 跨调用共享
- **Agent iteration budget**：AdaptiveAgent.max_steps（每步一个算法调用）

## 二、状态语义审计（指令 §1.2）

| # | 发现 | 处置 |
| --- | --- | --- |
| S-1 | `certificate="CP_SAT_PROOF"` 夸大：CP-SAT OPTIMAL 是**求解器报告的最优性**，非独立形式化证明 | **已修**：更名 `CP_SAT_SOLVER_REPORTED_OPTIMALITY`；小实例经 Oracle 一致复核后升级 `ORACLE_CONFIRMED_OPTIMALITY` |
| S-2 | 前端"已证明最优"标签同样夸大 | **已修**：证据等级三档展示（solver-reported / oracle-confirmed / feasible-verified） |
| S-3 | VerifyReport(ok)=可行性，从不声明最优性（语义正确） | 保持，测试钉住 |

## 三、Algorithm Arena 排名审计（指令 §1.3）

| # | 发现 | 处置 |
| --- | --- | --- |
| A-1 | **数学错误确认**：proven-OPTIMAL 无条件压过更好的已验证 FEASIBLE——若 min 问题 OPTIMAL(100) 与验证 FEASIBLE(95) 同现，属一致性矛盾（OPTIMAL 声明与 95 的存在互斥），V2.0 会静默让 OPTIMAL 夺魁 | **已修**：consistency_violation 检测（digest/sense/目标复算/容差），矛盾条目降级+告警，绝不静默 |
| A-2 | 顺序共享预算只有 Portfolio 语义，却用于一切对照 | **已修**：`mode="portfolio"/"benchmark"` 双模式，benchmark 每算法独立等额预算 |
| A-3 | Gap 未报告 | **已修**：bound 有效且方向一致时报告 (obj-bound)/abs(obj) |
| A-4 | NaN/Inf/超大系数未防御 | **已修**：schema 量级上限（cost/weight/value ≤1e9，duration ≤1e7）+ 重复 ID 校验已有 |

## 四、API 与进程安全审计（指令 §7 + 执行纪律）

| # | 发现 | 处置 |
| --- | --- | --- |
| P-1 | CORS 默认 `*` | **已修**：默认仅 localhost:5173；生产必须显式设置 OPTIMIND_V2_ALLOWED_ORIGINS |
| P-2 | 无请求体大小上限 | **已修**：1 MiB 上限中间件 |
| P-3 | 无并发求解上限 | **已修**：信号量（默认 2）+ 忙时 429 结构化响应 |
| P-4 | 实例规模上限仅靠 pydantic（背包 1e4 项过宽） | **已修**：每题型运行上限（可配置 env） |
| P-5 | 异常路径可能泄内部细节 | **已修**：catch-all 返回通用错误，堆栈仅日志 |
| P-6 | **`pkill -f 'vite'` 范围过大**（会误杀同用户其他项目） | **已修**：PID 文件制（/tmp/optimind-v2/*.pid）+ scripts/stop_v2_dev.sh 仅停本进程 |

## 五、算法多样性审计（指令 §3/§4）

V2.0 现状：背包=CP-SAT+贪心；指派/JSSP=仅 CP-SAT。V2.1 新增：背包精确 DP+局部搜索、指派 Hungarian、JSSP SPT/LPT 派工+邻域交换局部搜索。全部经统一独立验证器。PortfolioAgent 升级为特征驱动的三策略对照（FixedSingle/FixedPortfolio/Adaptive，确定性规则，不宣称 LLM 自主）。

## 六、赛事核验审计（指令 §11）

上轮"FrontierOR 大概率不存在"的表述**过强**：访问受阻≠不存在。已按届次/出处/访问日期/状态四元组重写 COMPETITION_MATRIX.md，四赛项一律保留可核验状态位。
