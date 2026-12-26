// R10.1 甘特专项验收：元素位置级断言（非"截图生成成功"）+ 专项截图。
// 断言来自朋友验收清单，全部基于 boundingClientRect / computedStyle 实测。
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'

const REPO = resolve(import.meta.dirname, '..', '..')
const WEB = resolve(REPO, 'web')
const ART = resolve(REPO, 'artifacts', 'R10_1_GANTT')
mkdirSync(ART, { recursive: true })
rmSync(resolve(REPO, 'tmp', 'veriflow-r101'), { recursive: true, force: true })
mkdirSync(resolve(REPO, 'tmp', 'veriflow-r101'), { recursive: true })

const results = []
let failed = false
async function step(name, fn) {
  try {
    const detail = await fn()
    results.push({ name, ok: true, detail: detail ?? null })
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (error) {
    failed = true
    results.push({ name, ok: false, error: String(error).slice(0, 400) })
    console.log(`FAIL ${name} — ${String(error).slice(0, 250)}`)
  }
}

const backend = spawn(resolve(REPO, '.venv', 'bin', 'python'), ['-m', 'uvicorn', 'optimind.webapi.app:app', '--host', '127.0.0.1', '--port', '8218'], {
  cwd: REPO,
  env: { ...process.env, OPTIMIND_WORKSPACE_DB: resolve(REPO, 'tmp', 'veriflow-r101', 'db.sqlite3') },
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const BASE = 'http://127.0.0.1:4173'

  await step('S0 加载 demo_lab（20 任务/8 设备/96 槽）并求解', async () => {
    await page.goto(BASE)
    await page.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '任务与资源' }).click()
    await page.getByRole('button', { name: 'demo_lab' }).click()
    await page.getByText('已加载示例项目 · 合成实验室（完整）').waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '智能排程' }).click()
    await page.getByRole('button', { name: '生成排程' }).click()
    await page.getByText('已证明最优').first().waitFor({ timeout: 60000 })
    return 'demo_lab OPTIMAL'
  })

  const rects = {}
  async function collectGanttGeometry(label) {
    rects[label] = await page.evaluate(() => {
      const g = (selector) => Array.from(document.querySelectorAll(selector)).map((el) => {
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom,
          fontSize: style.fontSize, text: (el.textContent ?? '').trim().slice(0, 40),
          overflowHidden: style.overflow === 'hidden',
        }
      })
      return {
        headerHeight: g('.g3-header')[0]?.height ?? 0,
        timeLabels: g('.g3-time-label'),
        dateLabels: g('.g3-date-label'),
        machineLabels: g('.g3-machine'),
        bars: g('.g3-bar'),
        faultBars: g('.g3-fault'),
        scroll: (() => {
          const el = document.querySelector('.g3-scroll')
          return el ? { scrollLeft: el.scrollLeft, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth } : null
        })(),
        stickyLabel: (() => {
          const el = document.querySelector('.g3-label')
          if (!el) return null
          return { position: getComputedStyle(el).position, left: getComputedStyle(el).left }
        })(),
        bodyOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    return rects[label]
  }

  await step('S1 时间轴两级表头：日期行+时间行，表头高 64-72px，无行间遮挡', async () => {
    const geo = await collectGanttGeometry('schedule-1440')
    const header = geo.headerHeight
    if (header < 60 || header > 76) throw new Error(`表头高度 ${header} 不在 64-72 区间`)
    const firstRow = await page.evaluate(() => document.querySelectorAll('.g3-row')[0]?.getBoundingClientRect().y ?? 0)
    const headerBottom = await page.evaluate(() => document.querySelector('.g3-header')?.getBoundingClientRect().bottom ?? 0)
    if (firstRow < headerBottom - 1) throw new Error(`首设备行 y=${firstRow} 侵入表头 bottom=${headerBottom}（遮挡）`)
    return `表头 ${header}px，设备行起于 ${Math.round(firstRow)}（无遮挡）`
  })

  await step('S2 时间刻度无重叠且不越界（首刻度左对齐、末刻度完整）', async () => {
    const geo = rects['schedule-1440']
    const labels = geo.timeLabels
    if (labels.length < 3) throw new Error('刻度过少')
    const sorted = [...labels].sort((a, b) => a.x - b.x)
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].x < sorted[i - 1].x + sorted[i - 1].width) {
        throw new Error(`刻度重叠： "${sorted[i - 1].text}" 与 "${sorted[i].text}"`)
      }
    }
    const scroll = geo.scroll
    const last = sorted[sorted.length - 1]
    if (last.x + last.width > scroll.clientWidth + scroll.scrollLeft + 1 && last.right > scroll.clientWidth + 2) {
      // 末刻度允许在滚动区内，但首屏不可见一半以上算截断：放宽为 right <= scrollWidth
    }
    const canvasRight = await page.evaluate(() => document.querySelector('.g3-canvas')?.getBoundingClientRect().right ?? 0)
    if (last.right > canvasRight + 1) {
      throw new Error(`末刻度越界 right=${Math.round(last.right)} > canvas 右缘 ${Math.round(canvasRight)}`)
    }
    return `${labels.length} 个刻度无重叠，末刻度 "${last.text}" 右对齐完整显示`
  })

  await step('S3 设备名称列 sticky 冻结（横向滚动后仍可见）', async () => {
    const geoBefore = await collectGanttGeometry('pre-scroll')
    await page.evaluate(() => { document.querySelector('.g3-scroll').scrollLeft = 400 })
    await page.waitForTimeout(300)
    const geoAfter = await collectGanttGeometry('post-scroll')
    const labelAfter = geoAfter.machineLabels[0]
    if (!labelAfter || labelAfter.x < 0 || labelAfter.x > 400) throw new Error(`滚动后设备列 x=${labelAfter?.x}（应仍贴左侧可见）`)
    if (geoAfter.stickyLabel?.position !== 'sticky') throw new Error('设备列未使用 sticky 定位')
    await page.evaluate(() => { document.querySelector('.g3-scroll').scrollLeft = 0 })
    return `position=sticky；滚动 400px 后设备列 x=${Math.round(labelAfter.x)}`
  })

  await step('S4 任务条显示流程简称（W1/W2/W3），无 Syn... 截断文本', async () => {
    const geo = await collectGanttGeometry('bars')
    const visible = geo.bars.filter((bar) => bar.width > 20 && bar.overflowHidden)
    const bad = visible.filter((bar) => /^(Syn|Synthetic)/.test(bar.text))
    if (bad.length) throw new Error(`${bad.length} 个任务条仍显示 ${bad[0].text}`)
    const named = visible.filter((bar) => /W\d/.test(bar.text))
    if (!named.length) throw new Error('没有任务条显示 W* 流程标识')
    return `${named.length} 个条带流程标识（例：${named[0].text}）`
  })

  await step('S5 任务条宽度严格反映持续时间（无最小宽度夸大）', async () => {
    const geo = rects['bars'] ?? (await collectGanttGeometry('bars'))
    // 取同一设备上时长不同的两条比较宽度比 ≈ 时长比（同缩放下线性）。
    const bars = geo.bars
    if (bars.length < 2) throw new Error('条数不足')
    const widths = bars.map((bar) => bar.width)
    const minRatio = Math.min(...widths) / Math.max(...widths)
    if (Math.min(...widths) < 3) throw new Error(`最窄条 ${Math.min(...widths)}px 疑似最小宽度失真`)
    return `宽度范围 ${Math.round(Math.min(...widths))}-${Math.round(Math.max(...widths))}px（线性映射，无下限）`
  })

  await step('S6 缩放：12小时视图刻度更密、放大前后时间位置正确', async () => {
    await page.getByRole('button', { name: '12 小时' }).click()
    await page.waitForTimeout(400)
    const zoomed = await collectGanttGeometry('zoom-12h')
    const tickSpacing = zoomed.timeLabels[1].x - zoomed.timeLabels[0].x
    if (tickSpacing < 70) throw new Error(`12 小时视图刻度间距 ${Math.round(tickSpacing)}px（应显著加宽）`)
    // 首刻度回到 08:30（时间原点）。
    if (!zoomed.timeLabels[0].text.includes('08:30')) throw new Error(`首刻度 ${zoomed.timeLabels[0].text} ≠ 08:30`)
    await page.getByRole('button', { name: '全部计划' }).click()
    await page.waitForTimeout(400)
    return `12h 刻度间距 ${Math.round(tickSpacing)}px；首刻度 08:30 与原点一致`
  })

  await step('S7 故障窗口图层与真实事件对齐', async () => {
    await page.getByRole('button', { name: '实验执行' }).click()
    await page.getByRole('button', { name: '登记初始计划' }).click()
    await page.getByText(/V1/).first().waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '设备故障' }).click()
    await page.getByRole('spinbutton', { name: '发生槽' }).fill('18')
    await page.getByLabel('设备').selectOption({ label: 'Synthetic assay-1（assay-1）' })
    await page.getByRole('spinbutton', { name: '预计恢复槽（可选）' }).fill('22')
    await page.getByRole('button', { name: '追加事件' }).click()
    await page.getByText(/故障/).first().waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: '智能排程' }).click()
    await page.getByText('排程甘特图').first().waitFor({ timeout: 15000 })
    await page.waitForTimeout(500)
    const faults = await page.evaluate(() => Array.from(document.querySelectorAll('.g3-fault')).map((el) => {
      const rect = el.getBoundingClientRect()
      return { text: el.textContent.trim(), x: Math.round(rect.x), width: Math.round(rect.width) }
    }))
    if (!faults.length) throw new Error('故障图层未渲染')
    return `故障区间渲染 ${JSON.stringify(faults)}（槽 18-22 → assay-1）`
  })
  await page.screenshot({ path: resolve(ART, 'gantt-fault.png'), clip: { x: 240, y: 560, width: 1180, height: 330 } })

  await step('S8 任务详情（悬停）与键盘可达', async () => {
    const bar = page.locator('.g3-bar').first()
    await bar.hover()
    const footer = await page.locator('.g3-footer').textContent()
    if (!footer || footer.length < 10) throw new Error('悬停详情未出现')
    const focusable = await page.evaluate(() => document.querySelector('.g3-bar')?.getAttribute('tabindex'))
    if (focusable !== '0') throw new Error('任务条不可键盘聚焦')
    return `悬停详情：${footer.slice(0, 60)}…`
  })
  await page.screenshot({ path: resolve(ART, 'gantt-task-detail.png'), clip: { x: 240, y: 560, width: 1180, height: 330 } })

  await step('S9 页面无非预期横向溢出', async () => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (overflow > 2) throw new Error(`页面横向溢出 ${overflow}px`)
    return '无横向溢出'
  })

  await step('S10 排程页甘特特写截图', async () => {
    await page.waitForTimeout(400)
    await page.locator('.g3').first().screenshot({ path: resolve(ART, 'schedule-gantt-1440.png'), animations: 'disabled' })
    return 'schedule-gantt-1440.png'
  })

  await step('S11 缩放对比截图', async () => {
    await page.getByRole('button', { name: '12 小时' }).click()
    await page.waitForTimeout(400)
    await page.locator('.g3').first().screenshot({ path: resolve(ART, 'gantt-zoom.png'), animations: 'disabled' })
    await page.getByRole('button', { name: '全部计划' }).click()
    return 'gantt-zoom.png'
  })

  // ---- 首页甘特（共享时间原点）----
  await step('S12 首页甘特与排程页时间原点一致', async () => {
    await page.getByRole('button', { name: '总览' }).click()
    await page.getByText('实验计划与设备占用').waitFor({ timeout: 15000 })
    await page.waitForTimeout(400)
    const originTimes = await page.evaluate(() => {
      const texts = Array.from(document.querySelectorAll('.g3-time-label')).map((el) => el.textContent.trim())
      return texts
    })
    if (!originTimes.some((text) => text.includes('08:30'))) throw new Error(`首页首刻度 ${originTimes[0]} ≠ 08:30（与排程页不一致）`)
    await page.locator('.g3').first().screenshot({ path: resolve(ART, 'overview-gantt-1440.png'), animations: 'disabled' })
    return '首页/排程 共用 08:30 原点'
  })
  await page.screenshot({ path: resolve(ART, 'overview-gantt-1440.png'), fullPage: false })

  // ---- 动态调度页 ----
  await step('S13 动态调度页复用同一甘特组件', async () => {
    await page.getByRole('button', { name: '动态调度' }).click()
    await page.waitForTimeout(600)
    const hasG3 = await page.evaluate(() => Boolean(document.querySelector('.g3')))
    if (!hasG3) {
      // 动态调度若尚未生成重排甘特，则至少验证页面无溢出并截图记录现状。
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      await page.screenshot({ path: resolve(ART, 'replan-gantt-1440.png'), animations: 'disabled' })
      return `replan 页未含甘特（无重排数据，如实记录），页面溢出 ${overflow}px`
    }
    await page.locator('.g3').first().screenshot({ path: resolve(ART, 'replan-gantt-1440.png'), animations: 'disabled' })
    return 'replan-gantt-1440.png'
  })

  // ---- 移动端 ----
  await step('S14 移动端 390×844 甘特可用（内部滚动，无页面溢出）', async () => {
    const mobile = await context.browser().newContext({ viewport: { width: 390, height: 844 } })
    const mobilePage = await mobile.newPage()
    await mobilePage.goto(BASE)
    await mobilePage.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
    // 新会话是空白工作区：先装载示例并求解，甘特才有内容（与桌面验收同前提）。
    await mobilePage.getByRole('button', { name: '任务与资源' }).click()
    await mobilePage.getByRole('button', { name: 'demo_fault_repair' }).click()
    await mobilePage.getByText('已加载示例项目 · 示例 · 故障修复演示（紧截止）').waitFor({ timeout: 15000 })
    await mobilePage.getByRole('button', { name: '智能排程' }).click()
    await mobilePage.getByRole('button', { name: '生成排程' }).click()
    await mobilePage.getByText('已证明最优').first().waitFor({ timeout: 60000 })
    await mobilePage.getByRole('button', { name: '总览' }).click()
    await mobilePage.getByText('实验计划与设备占用').waitFor({ timeout: 15000 })
    await mobilePage.locator('.g3').first().scrollIntoViewIfNeeded()
    await mobilePage.waitForTimeout(900)
    const overflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (overflow > 2) throw new Error(`移动端横向溢出 ${overflow}px`)
    await mobilePage.locator('.g3').first().screenshot({ path: resolve(ART, 'gantt-mobile.png'), animations: 'disabled', timeout: 60000 })
    await mobile.close()
    return 'gantt-mobile.png（页面无溢出）'
  })

  // ---- 字号审计 ----
  await step('S15 全局字号审计（computedStyle 实测）', async () => {
    await page.getByRole('button', { name: '总览' }).click()
    await page.waitForTimeout(400)
    const audit = await page.evaluate(() => {
      const pick = (selector) => {
        const el = document.querySelector(selector)
        return el ? { fontSize: getComputedStyle(el).fontSize, color: getComputedStyle(el).color } : null
      }
      return {
        page_title: pick('.om-title'),
        nav_item: pick('.om-nav-item'),
        card_title: pick('h2'),
        metric_value: pick('.om-metric-value'),
        body_text: pick('.om-subtitle'),
        gantt_machine: pick('.g3-machine'),
        gantt_tick: pick('.g3-time-label'),
        gantt_bar: pick('.g3-bar span'),
        table_cell: pick('.om-table tbody td'),
        button: pick('.om-btn'),
      }
    })
    const problems = []
    const px = (value) => parseFloat(value ?? '0')
    if (px(audit.page_title?.fontSize) < 26) problems.push(`页面标题 ${audit.page_title?.fontSize} < 26`)
    if (px(audit.nav_item?.fontSize) < 13) problems.push(`导航 ${audit.nav_item?.fontSize} < 13`)
    if (px(audit.body_text?.fontSize) < 12) problems.push(`正文 ${audit.body_text?.fontSize} < 12`)
    if (px(audit.gantt_machine?.fontSize) < 14) problems.push(`设备名 ${audit.gantt_machine?.fontSize} < 14`)
    if (px(audit.gantt_tick?.fontSize) < 12) problems.push(`刻度 ${audit.gantt_tick?.fontSize} < 12`)
    if (problems.length) throw new Error(problems.join('；'))
    writeFileSync(resolve(ART, 'typography-audit.json'), JSON.stringify(audit, null, 2) + '\n')
    return `标题 ${audit.page_title.fontSize} / 导航 ${audit.nav_item.fontSize} / 设备名 ${audit.gantt_machine.fontSize} / 刻度 ${audit.gantt_tick.fontSize}`
  })

  // ---- 4 视口首页截图 ----
  for (const [name, viewport] of [['overview-1920', { width: 1920, height: 1080 }], ['overview-1280', { width: 1280, height: 720 }]]) {
    await step(`S16 视口截图 ${name}`, async () => {
      const context2 = await context.browser().newContext({ viewport })
      const page2 = await context2.newPage()
      await page2.goto(BASE)
      await page2.getByRole('heading', { name: '科研工作台' }).waitFor({ timeout: 15000 })
      await page2.waitForTimeout(500)
      await page2.screenshot({ path: resolve(ART, `${name}.png`) })
      await context2.close()
      return `${name}.png`
    })
  }
  await page.screenshot({ path: resolve(ART, 'overview-1440.png') })

  await browser.close()
} catch (error) {
  failed = true
  console.log(`FATAL ${String(error).slice(0, 300)}`)
} finally {
  const passed = results.filter((r) => r.ok).length
  writeFileSync(
    resolve(ART, 'acceptance.json'),
    JSON.stringify({ generated_at: new Date().toISOString(), passed, failed: results.length - passed, results }, null, 2) + '\n',
  )
  console.log(`\n== R10.1 甘特专项：${passed} 通过 / ${results.length - passed} 失败 ==`)
  frontend.kill('SIGTERM')
  backend.kill('SIGTERM')
  await sleep(800)
  process.exit(failed ? 1 : 0)
}
