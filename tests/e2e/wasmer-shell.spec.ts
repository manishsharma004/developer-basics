import { expect, test, type Browser, type Page } from '@playwright/test'

const SHELL_LESSON = '/#/lessons/docker-containers'
const WAIT_MS = 180_000

async function terminalText(page: Page): Promise<string> {
  const terminal = page.locator('.wasmer-terminal')
  await expect(terminal).toBeVisible({ timeout: WAIT_MS })
  const rows = terminal.locator('.xterm-rows')
  const chunks: string[] = []
  const count = await rows.count()
  for (let i = 0; i < count; i++) {
    chunks.push(await rows.nth(i).innerText())
  }
  return chunks.join('\n').replace(/\s+/g, ' ').trim()
}

async function waitForShellReady(page: Page): Promise<void> {
  await page.goto(SHELL_LESSON)
  await page.locator('.wasmer-terminal').scrollIntoViewIfNeeded()

  await expect(page.locator('.runtime-banner')).toBeHidden({ timeout: WAIT_MS })

  await expect.poll(async () => terminalText(page), { timeout: WAIT_MS }).toMatch(/lab-vm#/)

  await expect(page.locator('.wasmer-terminal[data-shell-bootstrapped="true"]')).toBeVisible({
    timeout: WAIT_MS,
  })
}

async function runShellCommand(
  page: Page,
  command: string,
  expectInOutput: RegExp | string,
): Promise<string> {
  const terminal = page.locator('.wasmer-terminal')
  await terminal.scrollIntoViewIfNeeded()

  const input = terminal.locator('textarea.xterm-helper-textarea').first()
  await input.focus()

  const before = await terminalText(page)

  await input.pressSequentially(command, { delay: 15 })
  await input.press('Enter')

  const matcher =
    typeof expectInOutput === 'string'
      ? new RegExp(expectInOutput.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      : expectInOutput

  await expect
    .poll(async () => {
      const text = await terminalText(page)
      if (text === before || !text.includes(command)) return ''
      const tail = text.slice(text.lastIndexOf(command) + command.length)
      return matcher.test(tail) ? text : ''
    }, { timeout: WAIT_MS })
    .not.toBe('')

  return terminalText(page)
}

test('cross-origin isolation is enabled', async ({ page }) => {
  await page.goto(SHELL_LESSON)
  const isolated = await page.evaluate(() => window.crossOriginIsolated)
  expect(isolated).toBe(true)
})

test.describe.serial('unkernel container shell commands', () => {
  test.describe.configure({ timeout: 240_000 })
  let shellPage: Page

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    shellPage = await browser.newPage()
    await waitForShellReady(shellPage)
  })

  test.afterAll(async () => {
    await shellPage?.close()
  })

  test('shell prompt returns after echo', async () => {
    const text = await runShellCommand(shellPage, 'echo ok', /ok/)
    expect(text).toMatch(/lab-vm#/)
  })

  test('docker run without build reports a missing image', async () => {
    const text = await runShellCommand(shellPage, 'docker run myapp:missing', /Error:|not known|not found/i)
    expect(text).toMatch(/Error:|not known|not found/i)
  })

  test('lab filesystem is mounted in /home/lab', async () => {
    const text = await runShellCommand(shellPage, 'pwd', /\/home\/lab/)
    expect(text).toMatch(/\/home\/lab/)
  })

  test('touch and ls work in /var/lab', async () => {
    await runShellCommand(shellPage, 'cd /var/lab', /lab-vm#/)
    await runShellCommand(shellPage, 'touch a-file.txt', /lab-vm#/)
    const text = await runShellCommand(shellPage, 'ls -1 a-file.txt', /a-file\.txt/)
    expect(text).toMatch(/a-file\.txt/)
  })

  test('podman build tags the sample image', async () => {
    await runShellCommand(shellPage, 'cd /home/lab', /lab-vm#/)
    const text = await runShellCommand(shellPage, 'podman build -t sample-img .', /Successfully tagged|sample-img/)
    expect(text).toMatch(/sample-img/)
  })

  test('docker build run and ps workflow', async () => {
    await runShellCommand(shellPage, 'cd /home/lab', /lab-vm#/)
    await runShellCommand(shellPage, 'docker build -t myapp:1.0 .', /Successfully tagged|myapp:1\.0/)
    await runShellCommand(shellPage, 'docker image ls', /myapp/)
    await runShellCommand(shellPage, 'docker run -d myapp:1.0', /[0-9a-f]{6,}/)
    const text = await runShellCommand(shellPage, 'docker ps', /myapp/)
    expect(text).toMatch(/myapp/)
  })

  test('docker exec lists the copied app', async () => {
    const text = await runShellCommand(shellPage, 'docker exec $(docker ps -q) ls /app', /package\.json/)
    expect(text).toMatch(/package\.json/)
  })
})
