import { expect, test } from '@playwright/test'

const SHELL_LESSON = '/#/lessons/docker-containers'

test.describe('shell runtime', () => {
  test('container lab describes the unkernel Podman shell', async ({ page }) => {
    await page.goto(SHELL_LESSON)
    const text = await page.locator('.container-shell').innerText()
    expect(text).toMatch(/podman build/i)
    expect(text).toMatch(/unkernel/i)
    expect(text).not.toMatch(/Wasmer|v86/)
  })

  test('shell copy fits a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(SHELL_LESSON)
    await expect(page.locator('.container-shell-welcome')).toBeVisible()
    await expect(page.getByRole('button', { name: /Wasmer shell|v86 Podman/i })).toHaveCount(0)
  })
})
