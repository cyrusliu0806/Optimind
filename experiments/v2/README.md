# V2.1 策略对照实验（dev split）

## 出处与复现

- 实例全部为**合成实例**（种子冻结），无外部数据、无许可问题：
  - 背包：随机/强相关（value≈weight+δ），半和或 1/3 和容量
  - 指派：随机成本 + ≤10% 禁配（保证行列可行）
  - JSSP：随机分配 + **方形实例**（每作业过每台机器恰一次——经典 NP-hard 形态；
    18×18=324 操作在审计探针中实测 2.9s/40645 分支证明）
- 统一总预算 3.0s（wall，monotonic clock）；三策略：A=fixed-single（仅 CP-SAT）、
  B=fixed-portfolio（固定顺序全部算法共享预算）、C=adaptive（特征驱动 + 份额切片）
- 复现：`PYTHONPATH=src python experiments/v2/run_strategies.py`
- 原始记录：`results/strategies_dev_*.jsonl`（只增不删，失败与平局全保留）

## 冻结结论（2026-12-26，results/strategies_dev_20261226_175337.jsonl）

1. **目标值：三策略在全部 6 个 dev 实例上持平**（每实例同达最优/同目标值）。
   诚实结论：**Adaptive 在解质量上无优势**。
2. **时间：Adaptive 一致最快到达最优**：
   - JSSP 18×18 方形（1330 最优）：C=0.848s < A=0.875s < B=1.712s
   - 背包 n=2000 强相关（25049 最优）：C=0.324s < B=0.546s < A=0.602s
   - 机制：C 的构造种子（SPT/贪心/精确 DP）先行建立 incumbent，再按份额分配剩余预算；
     B 在易实例上为全部算法支付顺序开销。
3. 判定一致性：0 次 consistency_violation；验证拒绝 0 次；预算消耗全部 < 3s。

## 边界声明

- 本矩阵为 dev split；确认集另行冻结（不放本目录，防调参污染）。
- 实例规模受 CPU 纪律约束（单线程、总运行 < 3 分钟），未做大规模扫描。
- "Adaptive 更快" 基于本矩阵；其适用条件（易/中难实例、多算法族可用）需更大矩阵验证。

## 独立确认集结果（2026-12-26，strategies_confirm_20261226_183007.jsonl）

协议冻结：confirm_spec.json + run_confirm.py 先冻结（SHA256=812c3be1608c79ae…），
36 实例（3 题型 × 3 难度层 × 4 种子，种子与 dev 完全错开），预算 3.0s，三策略
代码路径与 dev 完全一致（无重调参）。

| C vs X（目标值） | S 层 | M 层 | H 层 |
| --- | --- | --- | --- |
| vs A / knapsack | 4 平 | 4 平 | 4 平 |
| vs A / assignment | 4 平 | 4 平 | **4 胜** |
| vs A / jobshop | 4 平 | 4 平 | **4 负** |
| vs B / 全部 | 平 | 平 | jobshop/H 4 负，余平 |

**机制结论（如实）**：
1. **胜因**：hard assignment（n=60，15% 禁配）上 Adaptive 经 Hungarian 0.003s
   拿到 123，fixed-single CP-SAT 3s 仅到 439——"存在快速精确算法的问题族"是
   Adaptive 的决定性适用条件。
2. **败因**：hard JSSP（18×18 方形）上份额切片稀释 CP-SAT 搜索（C=1395 vs
   A=1390 全预算）——"唯一路径是长时搜索"是失效条件。
3. 修复方向（特征驱动跳过低收益步骤/份额重分配）记录为后续工作；**禁止在
   确认集上调参后仍称独立确认**（Rule §9）。
