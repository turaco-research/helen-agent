import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const live = process.env.HELEN_LIVE_TEST === '1'
const root = 'http://127.0.0.1:3210'
const useWebkit = process.env.HELEN_WEBKIT === '1'
const out = useWebkit ? 'test-results/webkit' : 'test-results'
await mkdir(out, { recursive: true })
const browser = useWebkit
  ? await webkit.launch()
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 840 } })
page.setDefaultTimeout(75000)
const shot = async (name) => page.screenshot({ path: out + '/' + name + '.png' })
const modelParts = new Set()
page.on('request', (request) => {
  const path = new URL(request.url()).pathname
  if (path.includes('/turaco-asr-wes-small-v3/onnx/')) modelParts.add(path)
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
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext()
    const output = ctx.createMediaStreamDestination()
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
    if (this.buffer.duration < 0.2) window.framesPlayed++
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
  assert.equal(modelParts.size, 7, 'Expected both V3 graphs to load')
  assert(await page.evaluate(() => crossOriginIsolated), 'Speech worker needs isolation for threading')
  await page.waitForFunction(() => window.framesPlayed > 8)
  await shot('call')
  await controls.click()
  assert(await page.evaluate(() => !window.mic.getAudioTracks()[0].enabled))
  await page.getByText('Unmute', { exact: true }).click()
  await page.getByRole('button', { name: 'Captions' }).click()
  await page.waitForTimeout(950)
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
  await page.getByRole('button', { name: 'End call' }).click()
  assert(await page.evaluate(() => !window.mic.active))
  await page.reload()
  await page.getByText('Call history').click()
  await page.locator('.records').waitFor({ timeout: 5000 })
  await shot('history')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  busy = true
  modelParts.clear()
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
  assert.equal(modelParts.size, 0, 'Redial should reuse cached V3 weights')
  await shot('welcome')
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
