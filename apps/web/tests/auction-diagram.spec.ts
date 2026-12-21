import { expect, test } from "@playwright/test"

// Against a running web app, without the collections suite's Anvil setup:
// pnpm --filter @pin/web exec playwright test --config tests auction-diagram.spec.ts
const home = process.env.PND_WEB_URL ?? "http://127.0.0.1:3000"

test("both bid paths reach the same contract and return to both sites once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto(home, { waitUntil: "domcontentloaded" })
  const diagram = page.locator("#artist-tools figure")
  await diagram.scrollIntoViewIfNeeded()
  await expect(diagram.locator("a, button, [tabindex], image, img, video")).toHaveCount(0)
  const paths = diagram.locator("path[pathLength]")
  const points = await paths.evaluateAll(elements => elements.map(element => {
    const path = element as SVGPathElement
    const { x, y } = path.getPointAtLength(path.getTotalLength())
    return [x, y]
  }))
  expect(points).toHaveLength(2)
  expect(points[0]).toEqual(points[1])

  const active = () => expect.poll(() => paths.evaluateAll(elements =>
    elements.map(el => Number(getComputedStyle(el).opacity) > 0)
  ), { intervals: [50] })
  await active().toEqual([true, false])
  await active().toEqual([true, true])
  await active().toEqual([false, true])
  await active().toEqual([true, true])
  await expect.poll(() => diagram.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
})

test("signed-out visitors can set up a site without seeing editor links", async ({ page }) => {
  await page.goto(home, { waitUntil: "domcontentloaded" })
  const section = page.locator("#artist-tools")
  await expect(section.getByRole("link", { name: "Set up your site" })).toHaveAttribute("href", "/sites")
  await expect(page.locator("#artist-tools")).toHaveCount(1)
  await expect(page.getByRole("link", { name: "Open Studio", exact: true }).first()).toHaveAttribute("href", "/studio")
  await expect(page.getByRole("link", { name: "Edit artist page" })).toHaveCount(0)
})

test("reduced motion shows the complete wireframes on mobile without prices", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(home, { waitUntil: "domcontentloaded" })
  const diagram = page.locator("#artist-tools figure")
  await diagram.scrollIntoViewIfNeeded()
  await expect(diagram.getByRole("img")).toHaveAccessibleName(/^Your site and PND .*same auction through a contract you own/)
  await expect(diagram.locator("text")).toHaveText(["Your site", "PND", "Your auction contract"])
  expect(await diagram.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
})
