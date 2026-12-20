import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const live = process.env.HELEN_LIVE_TEST === '1'
const root = process.env.HELEN_TEST_URL || 'http://127.0.0.1:3210'
const useWebkit = process.env.HELEN_WEBKIT === '1'
const recovery = process.env.HELEN_RECOVERY === '1'
const out = useWebkit ? 'test-results/webkit' : 'test-results'
await mkdir(out, { recursive: true })
// Temporary persistent profiles model a normal tab. WebKit's private browsing
// context can evict the Cache API contents on reload.
const engine = useWebkit ? webkit : chromium
const browser = await engine.launchPersistentContext('', {
  viewport: { width: 1440, height: 840 },
  ...(engine === chromium ? { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] } : {}),
})
const page = browser.pages()[0] || (await browser.newPage())
page.setDefaultTimeout(180000)
const shot = async (name) => page.screenshot({ path: out + '/' + name + '.png' })
const modelParts = []
let simulateUpdate = false
let blocked = false
if (recovery) {
  await page.route('**/runtime/recognize.js*', (route) => {
    if (blocked) return route.continue()
    blocked = true
    return route.abort('failed')
  })
}
await page.route('**/runtime/version.json', (route) =>
  simulateUpdate ? route.fulfill({ json: { version: 'next-test-release' } }) : route.continue(),
)
page.on('request', (request) => {
  const path = new URL(request.url()).pathname
  if (path.includes('/turaco-asr-wes-small-v3/onnx/')) modelParts.push(path)
})
let sent = 0,
  busy = false
page.on('pageerror', (error) => console.warn('page error', error.message.slice(0, 200)))
page.on('console', (entry) => {
  if (entry.type() === 'error') console.warn('error', entry.text().slice(0, 250))
})
page.on('requestfailed', (request) =>
  console.log('failed', new URL(request.url()).pathname.slice(0, 100), request.failure()),
)
page.on('response', (response) => {
  if (response.status() >= 400 || response.url().includes('api/helen'))
    console.log(response.status(), new URL(response.url()).pathname.slice(0, 95))
})
await page.addInitScript(() => {
  // Synthetic microphone, with no OS microphone permission.
  Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true })
  // Route real Fako output back to the synthetic mic with a speaker delay.
  let ctx, echo
  const resume = AudioContext.prototype.resume
  AudioContext.prototype.resume = function () {
    ctx = this
    return resume.call(this)
  }
  navigator.mediaDevices.getUserMedia = async () => {
    const output = ctx.createMediaStreamDestination()
    echo = ctx.createDelay()
    echo.delayTime.value = 0.18
    echo.connect(output)
    window.speak = async () => {
      const sound = await ctx.decodeAudioData(await (await fetch('/helen.wav')).arrayBuffer())
      const source = ctx.createBufferSource()
      source.buffer = sound
      source.connect(output)
      source.start()
    }
    window.mic = output.stream
    return output.stream
  }
  window.framesPlayed = 0
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer.duration < 0.2) {
      window.framesPlayed++
      this.connect(echo)
    }
    return start.apply(this, args)
  }
})
await page.route('**/api/helen', async (route) => {
  const req = route.request()
  sent++
  assert(!req.headers().authorization)
  assert(req.postDataJSON().at(-1).role === 'user')
  if (busy) assert(req.postDataJSON().some((m) => m.content.includes('Project Turaco?')))
  if (busy)
    return route.fulfill({
      status: 429,
      headers: { 'retry-after': '3' },
      json: { error: 'rate_limit_exceeded' },
    })
  if (live && sent <= 2) return route.continue()
  const body =
    ['[del', 'ighted] How you di do?', ' I di fine.']
      .map((content) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n')
      .join('') + 'data: [DONE]\n\n'
  return route.fulfill({ contentType: 'text/event-stream', body })
})
try {
  await page.goto(root)
  await page
    .locator('canvas')
    .waitFor({ timeout: 8000 })
    .catch(() => {})
  await page.waitForTimeout(1200)
  await shot('home')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await shot('mobile')
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1440, height: 840 })
  await page.getByRole('button', { name: 'Call Helen', exact: true }).click()
  await shot('connecting')
  const controls = page.getByRole('button', { name: 'Mute', exact: true })
  await page.locator('.controls,.message:not(.connecting)').first().waitFor()
  if (!(await controls.count())) throw Error(await page.locator('.message').innerText())
  if (recovery) assert(blocked, 'The first worker request should have failed')
  assert.equal(modelParts.length, 7, 'Expected one request per V3 graph part')
  assert.equal(new Set(modelParts).size, 7)
  assert(await page.evaluate(() => crossOriginIsolated), 'Speech worker needs isolation for threading')
  await page.waitForFunction(() => window.framesPlayed > 8)
  await shot('call')
  await controls.click()
  assert(await page.evaluate(() => !window.mic.getAudioTracks()[0].enabled))
  await page.getByText('Unmute', { exact: true }).click()
  await page.getByRole('button', { name: 'Captions' }).click()
  const interrupt = page.getByRole('button', { name: 'Tap to interrupt' })
  await interrupt.waitFor()
  await interrupt.waitFor({ state: 'hidden', timeout: 45000 })
  await page.waitForTimeout(1300)
  assert.equal(sent, 0, 'Echo from the greeting must not cause a reply')
  assert.match(await page.locator('.captions').innerText(), /\?/)
  await page.evaluate(() => window.speak())
  await page.waitForFunction(
    () => !!localStorage.getItem('turaco.helen.history.v1') || !!document.querySelector('.message'),
  )
  console.log('history', await page.evaluate(() => localStorage.getItem('turaco.helen.history.v1')))
  assert(await page.locator('.controls').count())
  await page.waitForTimeout(1200)
  await shot('caption')
  await page.getByRole('button', { name: 'Correct what Helen heard' }).click()
  await page.getByRole('textbox').fill('Helen, weti be Project Turaco?')
  await page.getByRole('button', { name: 'Use correction' }).click()
  await page.waitForFunction(
    () => localStorage.getItem('turaco.helen.history.v1')?.includes('Project Turaco?'),
    null,
    { timeout: 23000 },
  )
  await page.waitForTimeout(3000)
  await shot('corrected')
  const corrected = await page.evaluate(() => JSON.parse(localStorage.getItem('turaco.helen.history.v1')))
  assert.equal(corrected.length, 2)
  assert.equal(corrected[0].topic, 'ASK Project Turaco')
  console.log('Turaco answer', corrected.at(-1))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(350)
  await shot('mobile-call')
  simulateUpdate = true
  const update = page.getByRole('button', { name: 'Update', exact: true })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  assert.equal(await update.count(), 0)
  await page.getByRole('button', { name: 'End call' }).click()
  assert(await page.evaluate(() => !window.mic.active))
  await update.waitFor({ timeout: 5000 })
  await shot('update')
  simulateUpdate = false
  await Promise.all([page.waitForEvent('load'), update.click()])
  await page.getByRole('button', { name: 'Call Helen', exact: true }).waitFor()
  assert.equal(await update.count(), 0)
  await page.getByText('Call history').click()
  await page.locator('.records').waitFor({ timeout: 5000 })
  await shot('history')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  busy = true
  modelParts.length = 0
  await page.getByRole('button', { name: 'Call Helen', exact: true }).click()
  await controls.waitFor()
  await page.getByRole('button', { name: 'Captions' }).click()
  await page
    .locator('.captions')
    .filter({ hasText: /good (morning|afternoon|evening).*\?/i })
    .waitFor({ timeout: 20000 })
  console.log('Return welcome', await page.locator('.captions').innerText())
  assert.match(await page.locator('.captions').innerText(), /turaco/i)
  assert.equal(sent, 2)
  assert.equal(modelParts.length, 0, 'Redial should reuse cached V3 weights')
  await shot('welcome')
  await interrupt.click()
  await page.waitForTimeout(950)
  await page.evaluate(() => window.speak())
  await page.getByText('Helen is busy').waitFor({ timeout: 20000 })
  const notice = await page.locator('.message').innerText()
  assert.match(notice, /a lot of calls right now/)
  assert.match(notice, /limited during this research preview/)
  await shot('busy')
  assert(await page.evaluate(() => !window.mic.active))
  assert.equal(sent, 3)
  await page.getByText('Call history').click()
  await page.getByText('Forget conversation').click()
  await page.getByText('Delete from this device').click()
  assert.equal(await page.evaluate(() => localStorage.getItem('turaco.helen.history.v1')), null)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByText('Call again', { exact: true }).click()
  await controls.waitFor()
  await page.evaluate(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 121000
  })
  await page.getByText(/That’s two minutes/).waitFor({ timeout: 5000 })
  assert(await page.evaluate(() => !window.mic.active))
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await page.getByText('Call again', { exact: true }).click()
  await page.getByText('Helen needs your microphone').waitFor({ timeout: 4000 })
  await shot('denied')
  console.log('PASS', { sent, live })
} catch (error) {
  await shot('failure')
  console.log((await page.locator('body').innerText()).slice(0, 330))
  throw error
} finally {
  await browser.close()
}
