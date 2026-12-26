// R9 P0-F：补充视口截图（1920 首屏 / 390 移动端）——复用验收栈（backend 8218 / preview 4173）。
// 假定 r8_browser_acceptance.mjs 刚跑过；这里独立起栈并重演关键状态。
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'

const REPO = resolve(import.meta.dirname, '..', '..')
const WEB = resolve(REPO, 'web')
const ART = resolve(REPO, 'artifacts', 'r8-ui')
rmSync(resolve(REPO, 'tmp', 'veriflow-r9-shots'), { recursive: true, force: true })
mkdirSync(resolve(REPO, 'tmp', 'veriflow-r9-shots'), { recursive: true })
mkdirSync(ART, { recursive: true })

const backend = spawn(resolve(REPO, '.venv', 'bin', 'python'), ['-m', 'uvicorn', 'optimind.webapi.app:app', '--host', '127.0.0.1', '--port', '8218'], {
  cwd: REPO,
  env: { ...process.env, OPTIMIND_WORKSPACE_DB: resolve(REPO, 'tmp', 'veriflow-r9-shots', 'db.sqlite3') },
  stdio: 'pipe',
})
const frontend = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], {
  cwd: WEB,
  env: { ...process.env, VITE_API_TARGET: 'http://127.0.0.1:8218' },
  stdio: 'pipe',
})
async function ready(url) {
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(url); if (r.ok) return } catch {}
    await sleep(500)
  }
  throw new Error(`not ready: ${url}`)
}
try {
  await ready('http://127.0.0.1:8218/api/state')
  await ready('http://127.0.0.1:4173')
  const browser = await chromium.launch({ channel: 'chromium' })

  async function session(viewport, name, prep) {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '任务与资源' }).click()
    await page.getByRole('button', { name: 'demo_fault_repair' }).click()
    await page.getByText('已加载示例项目 · 示例 · 故障修复演示（紧截止）').waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '智能排程' }).click()
    await page.getByRole('button', { name: '生成排程' }).click()
    await page.getByText('已证明最优').first().waitFor({ timeout: 60000 })
    await prep(page)
    await page.getByRole('button', { name: '总览' }).click()
    await page.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
    return { context, page }
  }

  // 1920×1080 首屏（总览，加载后）
  const a = await session({ width: 1920, height: 1080 }, '1920', async () => {})
  await a.page.waitForTimeout(500)
  await a.page.screenshot({ path: resolve(ART, '09-overview-1920x1080.png') })
  await a.context.close()

  // 390×844 移动端（总览 + 智能体）
  const b = await session({ width: 390, height: 844 }, '390', async () => {})
  await b.page.waitForTimeout(500)
  await b.page.screenshot({ path: resolve(ART, '10-overview-mobile-390x844.png'), fullPage: true })
  await b.page.getByRole('button', { name: '科研智能体' }).click()
  await b.page.waitForTimeout(500)
  await b.page.screenshot({ path: resolve(ART, '11-agent-mobile-390x844.png'), fullPage: true })
  await b.context.close()

  // 1280×720 智能体交互特写（授权卡+候选审批后的完整状态）
  const c = await session({ width: 1280, height: 720 }, '1280', async (page) => {
    await page.getByRole('button', { name: '实验执行' }).click()
    await page.getByRole('button', { name: '登记初始计划' }).click()
    await page.getByText(/V1/).first().waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '设备故障' }).click()
    await page.getByRole('spinbutton', { name: '发生槽' }).fill('3')
    await page.getByLabel('设备').selectOption({ label: '检测分析仪（test-1）' })
    await page.getByRole('spinbutton', { name: '预计恢复槽（可选）' }).fill('4')
    await page.getByRole('button', { name: '追加事件' }).click()
    await page.getByText(/故障/).first().waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '总览' }).click()
    await page.locator('textarea').fill('检测分析仪故障了，帮我重新安排实验')
    await page.locator('textarea').press('Enter')
    await page.getByText('授权范围确认').waitFor({ timeout: 20000 })
    await page.getByPlaceholder(/课题组长/).fill('课题组长 2026-12-07 口头确认（截图演示）')
    await page.getByRole('button', { name: /确认授权并发起 PMVR 修复/ }).click()
    await page.getByText('求解状态：已证明最优').waitFor({ timeout: 60000 })
    await page.getByRole('button', { name: /登记为待批准候选/ }).click()
    await page.getByText(/待审批候选 V2|已成为首个有效计划/).first().waitFor({ timeout: 20000 })
  })
  await c.page.waitForTimeout(500)
  await c.page.screenshot({ path: resolve(ART, '12-agent-interaction-1280x720.png'), fullPage: true })
  await c.context.close()

  await browser.close()
  console.log('R9 shots done')
} finally {
  frontend.kill('SIGTERM')
  backend.kill('SIGTERM')
  await sleep(800)
}
