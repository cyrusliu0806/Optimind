# OptiMind Web Console

独立于 Streamlit 应用的 Web 前端外壳：React + TypeScript + Tailwind v4，
后端为同一套 CP-SAT / Agent 核心的 FastAPI 薄封装。两条 UI 路线互不影响。

## 启动（本地开发）

```bash
# 1) 后端 API（端口 8000；需安装 web extra：pip install -e ".[web]"）
.venv/bin/python -m uvicorn optimind.webapi.app:app --host 127.0.0.1 --port 8000

# 2) 前端开发服务器（端口 5173，已配置 /api 代理到 8000）
cd web && npm install && npm run dev
```

浏览器打开 <http://localhost:5173>。

## 安全边界（与 Streamlit 版一致）

- Provider 只从环境变量读取（`OPTIMIND_LLM_API_KEY` 等），API 不接收任何凭据；
- 解析必须显式勾选启用并发起，语音转写仅在本机进行，都不自动触发真实调用；
- 草案先预览、后确认、可撤销；替换实例会立即使全部派生证明失效。

## 测试

- 后端：`python -m pytest tests/test_webapi.py`（8 项：状态快照、导入校验、
  求解/UNKNOWN、Fake 全事务、本地澄清、重排、语音 fail-close）。
- 前端：`npx tsc -b && npm run build`。
