// Run with node --test tests/test-bridge-ui.cjs after installing desktop dependencies.
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { createRequire } = require('node:module')
const { join } = require('node:path')
const { createInterface } = require('node:readline')
const { test } = require('node:test')

const desktop = createRequire(join(__dirname, '../../wow-companion/package.json'))
const { chromium } = desktop('playwright')

// The server uses in-memory settings and a synthetic test frame. It never opens the screen reader.
const fixture = `
import sys
import threading
from capture import to_bmp
from protocol import encode_frame, pixels_for_frame
from server import BridgeServer, watch_parent_input
from state import CompanionState
from test_bridge import snapshot

state = CompanionState(game=sys.argv[1])
state.ingest(snapshot())
state.frame_bmp = to_bmp(pixels_for_frame(encode_frame(snapshot(), state.protocol), 1), 64, 64)
with BridgeServer(("127.0.0.1", 0), state) as server:
    threading.Thread(target=watch_parent_input, args=(server, sys.stdin.buffer), daemon=True).start()
    print(server.server_port, flush=True)
    server.serve_forever()
`

for (const game of ['retail', 'forever']) {
  test(`${game} bridge preview, calibration, demo and pause`, { timeout: 30000 }, async (t) => {
    const server = spawn('python', ['-c', fixture, game], {
      cwd: join(__dirname, '../WoWCompanionBridge'),
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    })
    t.after(() => server.stdin.end())
    const lines = createInterface({ input: server.stdout })
    const { value: port } = await lines[Symbol.asyncIterator]().next()
    assert.match(port, /^\d+$/)
    const browser = await chromium.launch({ channel: process.env.BRIDGE_BROWSER || 'chrome' })
    t.after(() => browser.close())
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', entry => {
      if (entry.type() === 'error') errors.push(entry.text())
    })
    const verify = (selector, hasText) => page.locator(selector).filter({ hasText }).waitFor()
    await page.goto(`http://127.0.0.1:${port}/`)
    await verify('#protocol', game === 'forever' ? 'WCF1' : 'WCP1')
    await verify('#name', '旅行者')
    await page.click('#previewButton')
    await page.waitForFunction(() => document.getElementById('preview').naturalWidth === 64)
    await page.fill('#x', '38')
    await page.click('#config button[type=submit]')
    await page.locator('#preview').waitFor({ state: 'hidden' })
    await page.reload()
    await verify('#name', '旅行者')
    assert.equal(await page.inputValue('#x'), '38')
    await page.click('#previewButton')
    await verify('#previewHint', '尚无真实截图')
    await page.click('#demo')
    await verify('#name', '演示冒险者')
    for (const [action, field, expected] of [
      ['level_up', 'level', '30'], ['zone', 'zone', '暴风城'], ['death', 'detail', '死亡'],
      ['revive', 'detail', '日常探索'], ['combat', 'detail', '战斗中'],
    ]) {
      await page.click(`[data-action=${action}]`)
      await verify(`#${field}`, expected)
    }
    await verify('#events', '[演示]')
    await page.click('#pause')
    await verify('#status', '采集已暂停')
    await verify('#message', '演示数据')
    await page.click('#demo')
    await verify('#name', '—')
    await page.click('#pause')
    await verify('#status', '等待游戏')
    assert.deepEqual(errors, [])
  })
}
