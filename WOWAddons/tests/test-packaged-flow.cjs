// Run on a Chinese Windows desktop after test-delivery.cjs. Uses a new temporary profile.
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('../../wow-companion/node_modules/playwright')
const { companionReleaseVersion: version } = require('../../wow-companion/apps/stage-tamagotchi/src/shared/product-version.ts')

const root = path.resolve(__dirname, '../..')
const exe = path.join(root, 'wow-companion/apps/stage-tamagotchi/dist-portable-' + version, 'win-unpacked/wow-companion.exe')
const logs = path.join(root, 'logs')
fs.mkdirSync(logs, { recursive: true })
const profile = fs.mkdtempSync(path.join(logs, 'packaged-smoke-'))
const env = { ...process.env, APP_USER_DATA_PATH: profile, WOW_COMPANION_NO_ERROR_DIALOG: '1', ELECTRON_ENABLE_LOGGING: '1' }
delete env.ELECTRON_RUN_AS_NODE

const settingsPages = [
  'companion-card', 'companion', 'companion-forever', 'screen-assist', 'chatter',
  'memories', 'journal', 'adventure', 'guide', 'statistics',
]
const tools = [
  'addons', 'launcher', 'backup', 'delivery', 'professions',
  'retail-database', 'data', 'quests', 'builds',
]
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const hash = slug => '#/settings/wow-' + slug
const errors = []
let visited = 0

async function visit(page, slug) {
  const parent = new URL(page.url()).hash
  if (slug === 'addons-settings')
    await page.getByRole('button', { name: '插件设置', exact: true }).first().click()
  else
    await page.locator('a[href$="' + hash(slug) + '"]').first().click()

  await page.waitForURL(url => url.hash === hash(slug))
  await sleep(850)
  if (slug === 'delivery')
    await page.locator('[data-testid="wow-delivery-checks"] section[aria-busy="false"] li').first().waitFor({ timeout: 20000 })
  const text = await page.locator('body').innerText()
  assert(text.trim().length > 3, slug + ' is empty')
  assert(!/\bReLU\b/i.test(text), slug + ' has the retired default character')
  if (slug === 'companion-card')
    assert.match(text, /当前使用中\s*魔兽陪伴精灵/)
  if (slug === 'companion' || slug === 'companion-forever') {
    const dragHint = /按住 Shift.+鼠标左键拖动游戏内的数据传输码/
    const hint = page.getByText(dragHint)
    await hint.waitFor()
    await hint.screenshot({ path: path.join(profile, slug + '-drag.png') })
    await page.getByRole('button', { name: '连接诊断与采集设置', exact: true }).click()
    await page.getByTestId('wow-diagnostics').getByText(dragHint).waitFor()
    console.log('PASS in-game grid drag hint in connection and calibration', slug)
  }
  if (slug === 'memories')
    assert.match(text, /当前精灵：\s*魔兽陪伴精灵/)
  if (slug === 'delivery')
    assert(text.includes(version), 'Unexpected product version on the delivery page')
  console.log('PASS', ++visited, slug, text.slice(0, 64).replace(/\s+/g, ' '))
  if (slug === 'guide') {
    for (const tool of tools)
      await visit(page, tool)
  }
  if (slug === 'addons')
    await visit(page, 'addons-settings')
  await page.goBack()
  await page.waitForURL(url => url.hash === parent)
  await sleep(600)
}

async function secondLaunch(executable, args) {
  const child = spawn(executable, args, { cwd: root, env, windowsHide: true, stdio: 'ignore', timeout: 20000 })
  const [code] = await once(child, 'exit')
  assert.equal(code, 0, 'Duplicate launch did not exit cleanly')
}

async function main() {
  console.log('Profile', profile)
  const app = await electron.launch({ executablePath: exe, env, args: ['--lang=zh-CN'], timeout: 45000 })
  const log = fs.createWriteStream(path.join(profile, 'runtime.log'))
  app.process().stderr.pipe(log, { end: false })
  app.process().stdout.pipe(log, { end: false })
  const observe = (page) => {
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text().slice(0, 360))
    })
    page.on('requestfailed', request => {
      const failure = request.failure()?.errorText
      if (failure !== 'net::ERR_ABORTED')
        errors.push(failure + ' ' + request.url().split('?')[0].slice(-160))
    })
  }
  for (const page of app.windows()) observe(page)
  app.on('window', observe)
  try {
    await app.firstWindow({ timeout: 40000 })
    const info = await app.evaluate(({ app }) => [app.getPath('userData'), app.getVersion(), app.isPackaged])
    assert.deepEqual(info, [profile, version, true])
    const find = async (route) => {
      const matches = p => !p.isClosed() && p.url().endsWith('#' + route)
      for (let i = 0; i < 100; i++) {
        const page = app.windows().find(matches)
        if (page) {
          page.setDefaultTimeout(10000)
          return page
        }
        await sleep(200)
      }
      throw Error('Missing window ' + route)
    }
    const home = await find('/')
    const onboarding = await find('/onboarding')
    await onboarding.getByText('配置模型服务', { exact: true }).first().click()
    await sleep(850)
    await onboarding.getByRole('button', { name: /跳过|稍后/ }).first().click()
    if (!onboarding.isClosed())
      await onboarding.waitForEvent('close', { timeout: 6000 }).catch(() => assert(onboarding.isClosed()))
    const off = home.getByRole('button', { name: '关闭统计' })
    if (await off.isVisible()) await off.click()
    await sleep(1200)
    await home.screenshot({ path: path.join(profile, 'main.png') })
    const canvases = await home.locator('canvas').evaluateAll(items => items.map(c => [c.width, c.height, c.toDataURL().length]))
    console.log('Rendered canvases', canvases)
    assert(canvases.some(([width, height, bytes]) => width && height && bytes > 1000))
    // Open the auto-collapsing controls immediately before using them.
    const expand = home.locator('button[aria-label="展开"]')
    if (await expand.isVisible()) await expand.click()
    await home.locator('button[aria-label="打开设置"]').click()
    const settings = await find('/settings')
    await sleep(1500)
    for (const page of settingsPages) await visit(settings, page)
    assert.equal(visited, settingsPages.length + tools.length + 1)
    await settings.close()
    await sleep(750)
    await home.locator('button[aria-label="打开聊天"]').click()
    const chat = await find('/chat-floating')
    await sleep(1400)
    assert((await chat.locator('body').innerText()).length || await chat.locator('textarea, input, [contenteditable]').count())
    await chat.screenshot({ path: path.join(profile, 'chat.png') })
    await secondLaunch(exe, [])
    await secondLaunch('cmd.exe', ['/d', '/c', 'Start-WoWCompanion.cmd', '-UserDataPath', profile])
    assert(!home.isClosed())
    assert.equal(app.windows().filter(p => p.url().endsWith('#/')).length, 1)
    console.log('PASS chat, duplicate EXE and root CMD startup')
  }
  finally {
    await app.close()
    log.end()
    if (errors.length) console.error(errors)
  }
  assert.deepEqual(errors, [])
  console.log('PASS clean exit, no page errors, failed requests or console errors')
}
main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
