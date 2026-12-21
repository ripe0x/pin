import { expect, test } from "@playwright/test"

// Against a running web app, without the collections suite's Anvil setup:
// pnpm --filter @pin/web exec playwright test --config tests auction-demo.spec.ts
const home = process.env.PND_WEB_URL ?? "http://127.0.0.1:3000"

test("the contract receives each bid before both sites show it", async ({ page }) => {
  await page.goto(home, { waitUntil: "domcontentloaded" })
  const demo = page.getByRole("figure", { name: "Simulated auction" })
  await demo.scrollIntoViewIfNeeded()
  const amounts = () => demo.locator("strong").allTextContents()
  await expect.poll(amounts, { intervals: [50] }).toEqual(["—", "—", "0.1 ETH"])
  await expect.poll(amounts, { intervals: [50] }).toEqual(["0.1 ETH", "0.1 ETH", "0.1 ETH"])
  await expect(demo.getByRole("status")).toContainText("via PND")
  await expect.poll(amounts, { intervals: [50] }).toEqual(["0.1 ETH", "0.1 ETH", "0.2 ETH"])
  await expect.poll(amounts, { intervals: [50] }).toEqual(["0.2 ETH", "0.2 ETH", "0.2 ETH"])
  await expect(demo.getByRole("status")).toContainText("via your site")
})

test("keyboard bids survive losing and restoring PND on mobile", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(home, { waitUntil: "domcontentloaded" })
  const demo = page.getByRole("figure", { name: "Simulated auction" })
  await demo.scrollIntoViewIfNeeded()
  // Reduced motion must leave the auction untouched past the opening bid.
  await page.waitForTimeout(2300)
  const pnd = demo.getByRole("group", { name: "PND" })
  const artist = demo.getByRole("group", { name: "your site" })
  await pnd.getByRole("button", { name: /Bid 0.1 ETH/ }).press("Enter")
  await expect(artist.getByText("0.1 ETH", { exact: true })).toBeVisible()
  await artist.getByRole("button").press("Space")
  await expect(pnd.getByText("0.2 ETH", { exact: true })).toBeVisible()
  await demo.getByRole("button", { name: "Take PND offline" }).press("Enter")
  await expect(pnd.getByRole("button")).toHaveCount(0)
  await artist.getByRole("button").press("Enter")
  await expect(demo.getByText("0.3 ETH", { exact: true })).toHaveCount(2)
  await demo.getByRole("button", { name: "Restore PND" }).press("Enter")
  await expect(demo.getByText("0.3 ETH", { exact: true })).toHaveCount(3)
  await demo.getByRole("button", { name: "Replay simulation" }).press("Enter")
  await expect(demo.getByText("No bids yet", { exact: true })).toBeVisible()
  await expect(demo.getByText("0.2 ETH", { exact: true })).toHaveCount(3)
})
