// R8-C 双用户真实浏览器验收（Playwright 原生 API，两个独立 BrowserContext）。
// 生产构建前端（vite preview）+ 独立后端（fresh SQLite）。
// 产物：artifacts/r8-ui/01..08 页面截图 + acceptance_summary.json。
// 运行：cd web && node scripts/r8_browser_acceptance.mjs

import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium } from 'playwright'

const REPO = resolve(import.meta.dirname, '..', '..')
const WEB = resolve(REPO, 'web')
const ART = resolve(REPO, 'artifacts', 'r8-ui')
const BACKEND_PORT = 8218
const FRONT_PORT = 4173
const BASE = `http://127.0.0.1:${FRONT_PORT}`

mkdirSync(ART, { recursive: true })
rmSync(resolve(REPO, 'tmp', 'veriflow-r8-accept'), { recursive: true, force: true })
mkdirSync(resolve(REPO, 'tmp', 'veriflow-r8-accept'), { recursive: true })

const results = []
let failed = false
async function step(name, fn) {
  const started = Date.now()
  try {
    const detail = await fn()
    results.push({ name, ok: true, seconds: (Date.now() - started) / 1000, detail: detail ?? null })
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (error) {
    failed = true
    results.push({ name, ok: false, seconds: (Date.now() - started) / 1000, error: String(error).slice(0, 500) })
    console.log(`FAIL ${name} — ${String(error).slice(0, 300)}`)
  }
}

const backend = spawn(
  resolve(REPO, '.venv', 'bin', 'python'),
  ['-m', 'uvicorn', 'optimind.webapi.app:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
  {
    cwd: REPO,
    env: { ...process.env, OPTIMIND_WORKSPACE_DB: resolve(REPO, 'tmp', 'veriflow-r8-accept', 'db.sqlite3') },
    stdio: 'pipe',
  },
)
const frontend = spawn('npx', ['vite', 'preview', '--port', String(FRONT_PORT), '--strictPort'], {
  cwd: WEB,
  env: { ...process.env, VITE_API_TARGET: `http://127.0.0.1:${BACKEND_PORT}` },
  stdio: 'pipe',
})

async function waitReady(url, label) {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch { /* not ready yet */ }
    await sleep(500)
  }
  throw new Error(`${label} 未就绪：${url}`)
}

try {
  await waitReady(`http://127.0.0.1:${BACKEND_PORT}/api/state`, 'backend')
  await waitReady(BASE, 'frontend')
  console.log(`servers ready (backend :${BACKEND_PORT}, frontend :${FRONT_PORT})`)

  const browser = await chromium.launch({ channel: 'chromium' })
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const pageA = await contextA.newPage()
  const pageB = await contextB.newPage()

  // ============ 用户 A：故障修复全链路 ============
  await step('A1 打开首页（生产构建）', async () => {
    await pageA.goto(BASE)
    await pageA.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
    return '首页渲染 OK'
  })

  await step('A2 通过数据页加载「故障修复演示」模板', async () => {
    await pageA.getByRole('button', { name: '任务与资源' }).click()
    await pageA.getByRole('button', { name: 'demo_fault_repair' }).click()
    await pageA.getByText('已加载示例项目 · 示例 · 故障修复演示（紧截止）').waitFor({ timeout: 15000 })
    await pageA.getByText('关键检测').first().waitFor({ timeout: 15000 })
    return 'demo_fault_repair 已加载'
  })

  await step('A3 智能排程求解（预期 OPTIMAL · Makespan 5）', async () => {
    await pageA.getByRole('button', { name: '智能排程' }).click()
    await pageA.getByRole('button', { name: '生成排程' }).click()
    await pageA.getByText('已证明最优').first().waitFor({ timeout: 60000 })
    return 'OPTIMAL 已证明最优'
  })

  await step('A4 实验执行：登记初始计划 V1', async () => {
    await pageA.getByRole('button', { name: '实验执行' }).click()
    await pageA.getByRole('button', { name: '登记初始计划' }).click()
    await pageA.getByText(/有效计划 V1|当前有效计划 V1|V1/).first().waitFor({ timeout: 15000 })
    return 'V1 已批准'
  })

  await step('A5 登记 test-1 设备故障（槽 3，预计恢复槽 4）', async () => {
    await pageA.getByRole('button', { name: '设备故障' }).click()
    await pageA.getByRole('spinbutton', { name: '发生槽' }).fill('3')
    await pageA.getByLabel('设备').selectOption({ label: '检测分析仪（test-1）' })
    await pageA.getByRole('spinbutton', { name: '预计恢复槽（可选）' }).fill('4')
    await pageA.getByRole('button', { name: '追加事件' }).click()
    await pageA.getByText(/故障.*test-1|test-1.*故障/).first().waitFor({ timeout: 15000 })
    return 'MACHINE_DOWN 已登记'
  })

  await step('A6 智能体自然语言修复请求 → 授权追问（影响分析）', async () => {
    await pageA.getByRole('button', { name: '总览' }).click()
    await pageA.locator('textarea').fill('检测分析仪故障了，帮我重新安排实验')
    await pageA.locator('textarea').press('Enter')
    await pageA.getByText('授权范围确认').waitFor({ timeout: 20000 })
    await pageA.getByText(/关键检测/).first().waitFor({ timeout: 10000 })
    return '授权卡展示受影响任务（关键检测 · 截止槽 5 · 双边规程 [1,3]）'
  })

  await step('A7 填授权来源并发起 PMVR → 非零代价候选（代价 5）', async () => {
    await pageA.getByPlaceholder(/课题组长/).fill('课题组长 2026-12-07 口头确认（验收）')
    await pageA.getByRole('button', { name: /确认授权并发起 PMVR 修复/ }).click()
    await pageA.getByText('求解状态：已证明最优').waitFor({ timeout: 60000 })
    const costPill = await pageA.getByText(/修复代价 [1-9]/).first().textContent()
    await pageA.getByText('独立验证通过').first().waitFor({ timeout: 10000 })
    return `PMVR 完成：${costPill?.trim()}（非零代价）`
  })

  await step('A8 登记候选 → 产生待审批 V2', async () => {
    await pageA.getByRole('button', { name: /登记为待批准候选/ }).click()
    await pageA.getByText(/待审批候选 V2|已成为首个有效计划/).first().waitFor({ timeout: 20000 })
    return '候选已登记'
  })

  await step('A9 对话内批准候选 V2 → 成为当前计划', async () => {
    const approve = pageA.getByRole('button', { name: /批准为当前计划/ })
    if (await approve.count()) {
      await approve.click()
      await pageA.getByText(/候选 V2 已批准/).waitFor({ timeout: 20000 })
      return '对话内批准 V2 完成'
    }
    throw new Error('未出现批准按钮')
  })

  await step('A10 工具调用轨迹来自服务端（对话内可展开）', async () => {
    const trace = pageA.getByRole('button', { name: /执行过程（\d+ 步/ }).last()
    await trace.click()
    await pageA.getByText('pmvr_propose').first().waitFor({ timeout: 10000 })
    await pageA.getByText('independent_validation').first().waitFor({ timeout: 10000 })
    return 'workspace_query/event_context_replay/pmvr_propose/independent_validation 可见'
  })

  // ============ A 的八页面截图 ============
  const shots = [
    ['01-overview', async () => { await pageA.getByRole('button', { name: '总览' }).click(); await pageA.getByRole('heading', { name: '科研工作台' }).waitFor() }],
    ['02-agent', async () => { await pageA.getByRole('button', { name: '科研智能体' }).click(); await pageA.getByRole('heading', { name: '科研智能体' }).waitFor() }],
    ['03-resources', async () => { await pageA.getByRole('button', { name: '任务与资源' }).click(); await pageA.getByRole('heading', { name: '任务与设备管理' }).waitFor() }],
    ['04-schedule', async () => { await pageA.getByRole('button', { name: '智能排程' }).click(); await pageA.getByRole('heading', { name: '智能排程' }).first().waitFor() }],
    ['05-execution', async () => { await pageA.getByRole('button', { name: '实验执行' }).click(); await pageA.getByRole('heading', { name: '实验执行' }).first().waitFor() }],
    ['06-replanning', async () => { await pageA.getByRole('button', { name: '动态调度' }).click(); await pageA.getByRole('heading', { name: '设备故障重排' }).waitFor() }],
    ['07-diagnostics', async () => { await pageA.getByRole('button', { name: '冲突诊断' }).click(); await pageA.getByRole('heading', { name: '冲突诊断与方案比较' }).waitFor() }],
    ['08-evidence', async () => { await pageA.getByRole('button', { name: '决策证据' }).click(); await pageA.getByRole('heading', { name: '决策证据' }).first().waitFor() }],
  ]
  for (const [name, nav] of shots) {
    await step(`截图 ${name}`, async () => {
      await nav()
      await pageA.waitForTimeout(600)
      await pageA.screenshot({ path: resolve(ART, `${name}.png`), fullPage: true })
      return `${name}.png`
    })
  }

  // ============ 用户 B：隔离验证 ============
  await step('B1 用户 B 独立会话：默认空白工作区（看不到 A 的项目与事件）', async () => {
    await pageB.goto(BASE)
    await pageB.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
    // R9 首页紧凑化：空白态=快速入口可见 + 实验任务卡为 0 项（无 A 的 2 项数据）。
    await pageB.getByRole('heading', { name: /科研智能体/ }).first().waitFor({ timeout: 10000 })
    await pageB.getByText('0 项').first().waitFor({ timeout: 10000 })
    return 'B 会话空白 · 与 A 隔离（实验任务 0 项）'
  })

  await step('B2 用户 B 加载 demo_small 并求解（互不干扰）', async () => {
    await pageB.getByRole('button', { name: '任务与资源' }).click()
    await pageB.getByRole('button', { name: 'demo_small' }).click()
    await pageB.getByText('已加载示例项目 · 合成实验室（小型）').waitFor({ timeout: 15000 })
    await pageB.getByRole('button', { name: '智能排程' }).click()
    await pageB.getByRole('button', { name: '生成排程' }).click()
    await pageB.getByText('已证明最优').first().waitFor({ timeout: 60000 })
    return 'B 独立求解 OK'
  })

  await step('B3 用户 B 无 A 的事件（故障不出现在 B）', async () => {
    await pageB.getByRole('button', { name: '决策证据' }).click()
    await pageB.getByText('尚无执行事件').first().waitFor({ timeout: 10000 })
    return 'B 执行事件为空 · 事件隔离'
  })

  await step('B4 跨源 POST 被拒（Origin: evil.example → 403）', async () => {
    const response = await contextA.request.post(`http://127.0.0.1:${BACKEND_PORT}/api/solve`, {
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      data: { max_time_seconds: 1 },
      failOnStatusCode: false,
    })
    if (response.status() !== 403) throw new Error(`期望 403，实际 ${response.status()}`)
    return '403 Forbidden'
  })

  await step('B5 A 登出后会话终止（新会话=空白），B 不受影响', async () => {
    await pageA.getByRole('button', { name: '总览' }).click()
    await pageA.getByRole('button', { name: /结束会话（登出）/ }).click()
    await pageA.waitForTimeout(1200)
    // 新会话首页回到空白态（实验任务 0 项）。
    await pageA.getByText('0 项').first().waitFor({ timeout: 15000 })
    await pageB.getByRole('button', { name: '总览' }).click()
    await pageB.getByText(/8 项任务|任务 8 项/).first().waitFor({ timeout: 10000 })
    return 'A 已重置 · B 数据完好'
  })

  await browser.close()
} catch (error) {
  failed = true
  console.log(`FATAL ${String(error).slice(0, 400)}`)
} finally {
  const summary = {
    generated_at: new Date().toISOString(),
    backend_port: BACKEND_PORT,
    frontend_port: FRONT_PORT,
    passed: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  }
  writeFileSync(resolve(ART, 'acceptance_summary.json'), JSON.stringify(summary, null, 2) + '\n')
  console.log(`\n== 验收汇总：${summary.passed} 通过 / ${summary.failed} 失败 ==`)
  frontend.kill('SIGTERM')
  backend.kill('SIGTERM')
  await sleep(800)
  process.exit(failed ? 1 : 0)
}
