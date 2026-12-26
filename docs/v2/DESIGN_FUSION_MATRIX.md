# DESIGN FUSION MATRIX — 现有 Optimind × Google Stitch 双向审计与取舍

> 日期：2026-12-26。分支 `feat/optimind-fusion-design`。Stitch 资源 SHA256 清单见
> `~/Projects/optimind-design-reference/stitch/SHA256SUMS.txt`（项目外参考目录，不入库）。

## Stitch 资源审计（§2）

- 12 页面 × (screen.png + code.html) + 设计系统 md + 1 个无关日志碎片 `222_9821a8.txt`（R11.4 日志片段，与设计无关——已记录，未采用）。
- **工程问题核实**：每份 HTML 含 Tailwind CDN（`cdn.tailwindcss.com`）+ 内嵌重复 config + 外部 Google Fonts + 无交互脚本——**静态原型，不作为生产代码**。融合采取"设计系统 + 布局思想"吸收，React 组件化实现。

## 逐页融合决策

| 页面 | 现有实现优势（保留） | Stitch 优势（吸收） | 融合结果 |
| --- | --- | --- | --- |
| Landing/Overview | 真实能力清单、诚实验证链文案 | 非对称 Hero、暗色 first、品牌冲击力 | ✅ 已实现：左文右图 Hero（Gemini 主视觉 webp 三档响应式）+ 真实能力区块 |
| Optimization Studio | 真实三题型求解、独立验证展示、oracle 对照 | 暗色面板层级、表单/JSON 双模式思想 | ✅ token 重定位生效；**双模式编辑器列入下一轮**（本轮未做，如实记录） |
| Algorithm Arena | benchmark/portfolio 双模式、gap/一致性告警（真实数学） | 公平对照矩阵布局 | ✅ token 生效；矩阵式布局下一轮 |
| Agent Intelligence | 真实 AdaptiveAgent trace（特征/份额/停止原因） | 三栏布局、证据面板、预算仪表 | ✅ token 生效；三栏+预算仪表下一轮 |
| Verification Center | 独立复算 + 伪造示例拒绝 | 证据状态体系（EPISTEMIC PROVENANCE） | ✅ token 生效；证据分层标签下一轮 |
| Research & Evidence | 冻结实验真实数字 + 负面结果 | 科研矩阵、统计呈现 | ✅ token 生效 |
| Agent Workspace（新页） | — | 任务优先入口、工具轨迹、预算条 | ⏸ **本轮不建壳**：无 LLM 后端（未授权 key），沙箱未就绪——按规则"能力未完成不得伪装"，待 Agent 层落地后按此设计实现 |
| Algorithm Discovery（新页） | — | 候选演化树、代码 diff | ⏸ 同上（依赖算法发现引擎，未实现不建壳） |
| Scheduling Studio | 决赛甘特（真实） | 大幅面甘特、资源利用率 | VeriFlow workbench 保留现状（legacy 模块，token 已跟随变暗） |
| Run History / Integrations / Settings | — | 历史/Provider 状态/设置 | ⏸ P1：需真实运行记录与 Provider 配置后端 |

## 本轮已落地的核心工程动作

1. **整体 token 重定位**（非 override 堆叠）：`:root` 语义变量 → Optimind Precision 暗色板（Canvas #0C1322 / Surface #191F2F / Cyan #68D8E9 / Amber #FFB77E / Verified #10B981 / Text #DCE2F8），13 处硬编码浅色值全局映射，残留 0。
2. **本地字体托管**：Red Hat Display / Instrument Sans / Red Hat Mono latin woff2（83KB 可变字体）入仓 @font-face，**零运行时外部字体依赖**；CJK 走系统栈。
3. **Hero 主视觉**：Gemini 生成图 → 768/1280/1920 三档 webp（262KB 总量）srcSet。
4. **惰性后端探测**：产品页零请求，仅进入 legacy 工作台时探测一次——**console 0 错误**（此前 2 个）。
5. 品牌/禁项维持：无校标、无比赛标识、无内部版本号（复验通过）。

## 保留的负面判断（不预设 Stitch 全优）

- Stitch 空间利用率偏低（下半空白）——我们的页面保持信息密度。
- Stitch 数据为示意值（1,248 incumbent 等）——**绝不进入产品**；产品只渲染真实运行记录。
- Stitch HTML 不可作为生产代码——已核实 CDN/无脚本。
