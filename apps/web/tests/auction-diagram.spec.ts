import { expect, test } from "@playwright/test"

// Against a running web app, without the collections suite's Anvil setup:
// pnpm --filter @pin/web exec playwright test --config tests auction-diagram.spec.ts
const home = process.env.PND_WEB_URL ?? "http://127.0.0.1:3000"

test("each bid reaches the contract before both sites show the new price", async ({ page }) => {
  await page.goto(home, { waitUntil: "domcontentloaded" })
  const diagram = page.getByRole("figure", { name: "Two sites share one auction" })
  await diagram.scrollIntoViewIfNeeded()
  await expect(diagram.locator("a, button, [tabindex], image, img, video")).toHaveCount(0)
  const labels = () => diagram.locator("text").allTextContents()
  const state = (sites: string, contract: string) =>
    ["PND", sites, "Your site", sites, "Your auction contract", `Highest bid　${contract}`]
  const poll = () => expect.poll(labels, { intervals: [50] })
  await poll().toEqual(["PND", "—", "0.1 ETH", "Your site", "—", "Your auction contract", "Highest bid　—"])
  await poll().toEqual(state("—", "0.1 ETH"))
  await poll().toEqual(state("0.1 ETH", "0.1 ETH"))
  await poll().toEqual(["PND", "0.1 ETH", "Your site", "0.1 ETH", "0.2 ETH", "Your auction contract", "Highest bid　0.1 ETH"])
  await poll().toEqual(state("0.1 ETH", "0.2 ETH"))
  await poll().toEqual(state("0.2 ETH", "0.2 ETH"))
})

test("reduced motion shows the complete example on mobile without playback", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(home)
  const diagram = page.getByRole("figure", { name: "Two sites share one auction" })
  await diagram.scrollIntoViewIfNeeded()
  await expect(diagram.getByRole("img")).toHaveAccessibleName(/0.1 ETH bid on PND.*0.2 ETH on your site/)
  const prices = diagram.locator("text").filter({ hasText: "0.2 ETH" })
  await expect(prices).toHaveCount(3)
  // Sample while the first bid would be travelling to the contract.
  await page.waitForTimeout(850)
  await expect(prices).toHaveCount(3)
  expect(await diagram.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
})
