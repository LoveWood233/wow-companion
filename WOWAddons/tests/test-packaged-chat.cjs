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
const profile = fs.mkdtempSync(path.join(logs, 'local-chat-'))
const env = { ...process.env, APP_USER_DATA_PATH: profile, WOW_COMPANION_NO_ERROR_DIALOG: '1', ELECTRON_ENABLE_LOGGING: '1' }
delete env.ELECTRON_RUN_AS_NODE


const http = require('node:http')
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const model = 'wow-local-test'
const answer = '本地联调回复，欢迎来到艾泽拉斯。'
let question = '你好，测试陪伴精灵。'
let sent = false
let gotIdentity = false
const server = http.createServer(async (req, res) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Private-Network': 'true' }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, headers)
    return res.end()
  }
  let body = ''
  for await (const data of req) body += data
  console.log(req.method, req.url)
  if (req.url.endsWith('/models')) {
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ object: 'list', data: [{ id: model, object: 'model', created: 1700000000, owned_by: 'test' }] }))
  }
  const input = JSON.parse(body || '{}')
  if (body.includes(question)) {
    sent = true
    gotIdentity = body.includes('陪玩家一起探索艾泽拉斯') && !body.includes('生命舱')
    console.log('Initial prompt checked', gotIdentity)
  }
  const meta = { usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 }, id: 'chatcmpl-local', model, created: 1700000000 }
  if (input.stream) {
    res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' })
    for (const [delta, finish_reason] of [[{ role: 'assistant' }, null], [{ content: answer }, null], [{}, 'stop']]) {
      res.write('data: ' + JSON.stringify({ ...meta, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n')
      await pause(40)
    }
    return res.end('data: [DONE]\n\n')
  }
  res.writeHead(200, { ...headers, 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ ...meta, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' }] }))
})
async function run() {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const api = 'http://127.0.0.1:' + server.address().port + '/v1/'
  console.log('Profile', profile)
  let app = await electron.launch({ executablePath: exe, env, args: ['--lang=zh-CN'], timeout: 45000 })
  const errors = []
  const observe = (p) => {
    p.on('pageerror', e => errors.push(e.message))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  }
  app.windows().forEach(observe)
  app.on('window', observe)
  const view = async (p) => {
    console.log(await p.evaluate(() => ({
      body: document.body.innerText.slice(-340),
      buttons: [...document.querySelectorAll('button')].filter(b => b.offsetWidth).map(b => b.ariaLabel || b.innerText).slice(-8),
      inputs: [...document.querySelectorAll('input,textarea,[contenteditable]')].map(x => [x.type, x.placeholder]),
    })))
  }
  try {
    await app.firstWindow({ timeout: 35000 })
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
    await pause(5500)
    const first = app.windows().find(p => p.url().endsWith('#/onboarding'))
    const home = app.windows().find(p => p.url().endsWith('#/'))
    first.setDefaultTimeout(5500)
    home.setDefaultTimeout(5500)
    await first.getByText('配置模型服务', { exact: true }).first().click()
    await pause(850)
    await first.getByText('OpenAI 兼容 API', { exact: true }).first().click()
    await first.getByRole('button', { name: '下一步' }).click()
    await pause(1000)
    await view(first)
    await first.locator('input[type=text]').first().fill(api)
    await first.locator('input[type=password]').first().fill('local-only-placeholder')
    await pause(500)
    await first.getByRole('button', { name: /下一步|验证|继续/ }).last().click()
    await pause(1800)
    await view(first)
    await first.getByText(model, { exact: true }).first().click()
    await first.getByRole('button', { name: '保存并继续' }).last().click()
    await pause(1400)
    if (!first.isClosed()) await view(first)
    const off = home.getByRole('button', { name: '关闭统计' })
    if (await off.isVisible()) await off.click()
    await home.locator('button[aria-label="打开聊天"]').click()
    await pause(2400)
    const chat = app.windows().find(p => p.url().endsWith('#/chat-floating'))
    chat.setDefaultTimeout(6500)
    await view(chat)
    const field = chat.locator('textarea:visible, [contenteditable=true]:visible').first()
    await field.fill(question)
    await field.press('Enter')
    await pause(3300)
    await view(chat)
    await chat.getByText(answer, { exact: false }).first().waitFor()
    assert(sent)
    assert(gotIdentity)
    console.log('First chat received. Restarting with the same isolated profile.')
    const showFlags = p => p.evaluate(() => [localStorage.getItem('onboarding/completed'), localStorage.getItem('settings/consciousness/active-model'),Object.keys(localStorage).length])
    console.log('Saved flags', await showFlags(home))
    const closing = app.waitForEvent('close',{timeout:15000})
    await app.evaluate(({app}) => {setTimeout(() => app.quit(), 150)})
    await closing
    await pause(800)
    app = await electron.launch({ executablePath: exe, env, args: ['--lang=zh-CN'], timeout: 45000 })
    app.windows().forEach(observe)
    app.on('window', observe)
    await app.firstWindow({ timeout: 35000 })
    await pause(6000)
    console.log('Reopened flags', await showFlags(app.windows().find(p=>p.url().endsWith('#/'))))
    assert(!app.windows().some(p => p.url().endsWith('#/onboarding')))
    const reopened = app.windows().find(p => p.url().endsWith('#/'))
    if (!app.windows().find(p => p.url().endsWith('#/chat-floating')))
      await reopened.locator('button[aria-label="打开聊天"]').click({timeout:6500})
    await pause(2100)
    const restored = app.windows().find(p => p.url().endsWith('#/chat-floating'))
    restored.setDefaultTimeout(8000)
    await restored.getByText(answer, { exact: false }).first().waitFor()
    sent = false
    question = '重启后验证第二次发送。'
    const again = restored.locator('textarea:visible, [contenteditable=true]:visible').first()
    await again.fill(question)
    await again.press('Enter')
    await restored.getByText(answer, { exact: false }).nth(1).waitFor()
    assert(sent)
    assert(gotIdentity)
    console.log('PASS history persisted, chat sent again after restart')
    assert.deepEqual(errors, [])
    console.log('PASS onboarding, local OpenAI-compatible API, character prompt, streaming chat')
  }
  finally {
    await app.close()
    if (errors.length) console.log('Console errors', errors.slice(0, 3))
  }
}
run().catch(e => {
  console.error(e)
  process.exitCode = 1
}).finally(() => server.close())
