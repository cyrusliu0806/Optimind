# ASSET REQUESTS — 需外部设计资源清单

> 面向 Gemini Nano Banana / Stitch / 人类设计师。所有科研图表（甘特、收敛曲线、实验图）**必须代码生成**，不在此清单。

## 已就绪（无需重做）

| 资产 | 状态 |
| --- | --- |
| Logo mark（透明 PNG 512/192/64 + favicon.ico） | ✅ 已处理自用户照片并入库 |
| Hero 主视觉（青色计算网络，768/1280/1920 webp） | ✅ 用户生成图已转换入库 |
| 品牌 token（Optimind Precision 暗色板 + 本地字体） | ✅ 已实现进 index.css |

## 待外部提供

| # | 资产 | 尺寸/格式 | 使用位置 | 要点提示词（供 Nano Banana） |
| --- | --- | --- | --- | --- |
| 1 | 矢量版 Logo（精确重绘） | SVG | 高分屏品牌区、印刷 | 根据现有 mark 几何（青色外环+橙青无限环）矢量重建，保持结构，提供单色变体 |
| 2 | 行业场景插图 ×4 | 16:9 webp/png，≥1600w | Overview 应用场景区（实现后） | 智能制造产线/物流网络/实验室调度/算力集群，deep navy 背景+cyan #48BCCD/amber #EB9953 强调，无文字无假界面，克制发光 |
| 3 | GitHub Social Preview | 1280×640 png | 仓库社交卡片 | Logo 居左、品牌青橙网络元素居右、深 navy 底 #0C1322，无小字文本 |
| 4 | OG 分享图（产品站） | 1200×630 png | index.html og:image | 与 #3 同族，可含 "Optimind" wordmark |
| 5 | 移动端核心页设计（Stitch） | Figma/截图 | 移动工作流打磨 | Agent Workspace/Studio/Verification 的 390×844 布局 |

## 明确不需要

- 真实实验图表/甘特/演化树/收敛曲线的生成式图片——一律代码生成（数据保真纪律）
- 新的全套页面重设计——现有 12 页 Stitch 资源已足够
