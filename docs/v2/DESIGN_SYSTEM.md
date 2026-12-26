# DESIGN SYSTEM — Optimind Precision（融合实现版）

> 权威实现：web/src/index.css 的 `:root` token 块 + @font-face。本文档是索引，非平行定义。
> 来源：Google Stitch "Optimind Precision" × 现有工程组件融合（2026-12-26）。

## 核心 token

| 层 | 值 | 语义 |
| --- | --- | --- |
| Canvas | `#0C1322` | 页面底 |
| Surface / Raised | `#191F2F` / `#232A3A` | 卡片 / 悬浮层 |
| Hover | `#1D2434` | 交互悬停 |
| Border | `#3D494B`（strong `#879395`） | 1px hairline |
| Text 1/2/3 | `#DCE2F8` / `#BCC9CB` / `#879395` | 主文/次文/弱化 |
| Intelligence Cyan | `#68D8E9`（strong `#48BCCD`） | 主操作、Agent 活动态 |
| Optimization Amber | `#FFB77E` / `#EB9953` | 收敛、incumbent、bounds |
| Verified Green | `#10B981` | **仅**用于独立验证通过 |
| Error | `#FFB4AB` | 验证拒绝/异常 |

字体：Red Hat Display（标题）/ Instrument Sans（正文）/ Red Hat Mono（数学标识、代码）——
本地 woff2 托管，CJK 回落系统栈。数值一律 `tabular-nums`（表格/收敛读数）。

## 语义纪律（来自 Stitch 设计系统，采纳为硬规则）

- 语义色只用于验证/可行性/执行状态，绝不做装饰。
- 必须区分：LLM 解释 / 确定性计算 / 求解器声明 / 独立可行验证 / 最优性证明——UI 文案不得混用。
- 动效 100ms 状态变化、200ms 面板进入，尊重 prefers-reduced-motion；无装饰循环动画。
- 无玻璃拟态、无霓虹光斑、无阴影堆叠——层次靠色阶 + hairline。

## 光/暗主题

暗色为默认主视觉（本期能力）。浅色 token 集已在 Stitch 设计系统中定义
（light.primary #006874 等），实现列入下一轮（tokens 已就绪，组件层待做）。
