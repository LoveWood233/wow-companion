// Started by test-packaged-adventure.py after its loopback bridge is ready.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')
const { _electron: electron } = require('../../wow-companion/node_modules/playwright')
const { companionReleaseVersion: version } = require('../../wow-companion/apps/stage-tamagotchi/src/shared/product-version.ts')

const root = path.resolve(__dirname, '../..')
const exe = path.join(root, 'wow-companion/apps/stage-tamagotchi/dist-portable-' + version, 'win-unpacked/wow-companion.exe')
const logs = path.join(root, 'logs')
fs.mkdirSync(logs, { recursive: true })
const profile = fs.mkdtempSync(path.join(logs, 'packaged-adventure-'))
const env = { ...process.env, APP_USER_DATA_PATH: profile, WOW_COMPANION_NO_ERROR_DIALOG: '1' }
delete env.ELECTRON_RUN_AS_NODE

async function windowFor(app, hash) {
  for (let i = 0; i < 100; i++) {
    const page = app.windows().find(w => !w.isClosed() && w.url().endsWith('#' + hash))
    if (page) {
      page.setDefaultTimeout(10000)
      return page
    }
    await pause(200)
  }
  throw Error('Missing window ' + hash)
}

async function run() {
  const errors = []
  const app = await electron.launch({ executablePath: exe, env, args: ['--lang=zh-CN'], timeout: 40000 })
  const observe = (page) => {
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 300))
    })
  }
  app.windows().forEach(observe)
  app.on('window', observe)
  try {
    await app.firstWindow()
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
    const home = await windowFor(app, '/')
    const first = await windowFor(app, '/onboarding')
    await first.getByRole('button', { name: '暂时跳过' }).click()
    await pause(1100)
    const off = home.getByRole('button', { name: '关闭统计' })
    if (await off.isVisible()) await off.click()
    const expand = home.locator('button[aria-label="展开"]')
    if (await expand.isVisible()) await expand.click()
    await home.locator('button[aria-label="打开设置"]').click()
    const page = await windowFor(app, '/settings')
    await page.locator('a[href$="#/settings/wow-companion-forever"]').first().click()
    const label = page.getByText('开启陪伴', { exact: true })
    const control = page.locator('label').filter({ has: label }).getByRole('switch').first()
    await control.waitFor()
    if (await control.getAttribute('aria-checked') === 'false') await control.click()
    assert.equal(await control.getAttribute('aria-checked'), 'true')
    await page.getByRole('button', { name: '保存陪伴偏好', exact: true }).click()
    const brief = home.getByTestId('adventure-brief')
    await brief.waitFor({ timeout: 35000 })
    assert((await brief.innerText()).includes('欢迎回来'))
    await brief.click()
    await page.waitForURL(url => url.hash.startsWith('#/settings/wow-adventure'))
    const today = page.getByTestId('adventure-page')
    await today.getByText('我的待办', { exact: true }).first().waitFor()
    console.log('PASS welcome bubble opens Today')

    const input = name => today.getByRole('textbox', { name, exact: true })
    const button = name => today.getByRole('button', { name, exact: true })
    await input('添加待办').fill('巡游港口')
    await button('添加').click()
    await today.getByText('巡游港口', { exact: true }).first().click()
    await today.getByText(/我的待办.*1.*1/).first().waitFor()
    console.log('PASS create and check task')

    await input('物品 ID').first().fill('2840')
    await input('补给名称').fill('测试补给')
    await input('最低数量').fill('15')
    await today.getByTestId('adventure-supplies').getByRole('button', { name: '保存', exact: true }).click()
    await today.getByText('测试补给还差 3 个。', { exact: true }).waitFor()
    console.log('PASS 12 vs 15 supply deficit')

    await button('上周').click()
    assert(await button('上周').isDisabled())
    await button('本周').click()
    assert(await button('本周').isDisabled())
    await today.getByText('每周冒险回顾', { exact: true }).waitFor()
    await page.setViewportSize({ width: 390, height: 820 })
    await pause(400)
    const [scroll, client] = await today.evaluate(e => [e.scrollWidth, e.clientWidth])
    await page.screenshot({ path: path.join(profile, 'today.png') })
    assert(scroll <= client + 1)
    console.log('PASS weekly reports and narrow layout')

    await brief.waitFor({ timeout: 20000 })
    assert((await brief.innerText()).includes('测试补给还差 3 个。'))
    await brief.click()
    await pause(3800)
    assert(!await brief.isVisible())
    console.log('PASS one supply notice, no repeated welcome')
  }
  finally {
    await app.close()
  }
  assert.deepEqual(errors, [])
  console.log('PASS synthetic WCF1 desktop flow')
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
