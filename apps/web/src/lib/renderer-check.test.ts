import test from "node:test"
import assert from "node:assert/strict"
import { encodeAbiParameters, type Address, type Hex } from "viem"
import { checkRenderer, type RendererReader } from "./renderer-check.ts"

const A = "0x1111111111111111111111111111111111111111" as Address
const IMPL = "0x2222222222222222222222222222222222222222" as Address
const TOKEN_URI = "e9dc6375" // tokenURI(address,uint256)
const ZERO: Hex = `0x${"0".repeat(64)}`

function reader(over: Partial<RendererReader> = {}): RendererReader {
  return {
    getCode: async () => "0x6001",
    getStorage: async () => ZERO,
    call: async () => { throw new Error("execution reverted") },
    ...over,
  }
}
const json = (o: object) =>
  encodeAbiParameters(
    [{ type: "string" }],
    [`data:application/json;base64,${Buffer.from(JSON.stringify(o)).toString("base64")}`],
  )

test("an address without code is not a contract", async () => {
  assert.deepEqual(await checkRenderer(reader({ getCode: async () => "0x" }), A), { status: "no-contract" })
})

test("a contract that isn't a renderer is rejected", async () => {
  assert.deepEqual(await checkRenderer(reader(), A), { status: "not-renderer" })
})

test("a renderer that can't draw yet still passes", async () => {
  const r = reader({ getCode: async () => `0x63${TOKEN_URI}14` })
  assert.deepEqual(await checkRenderer(r, A), { status: "no-preview" })
})

test("proxies are checked through their implementation", async () => {
  const codes: Record<string, Hex> = { [IMPL]: `0x63${TOKEN_URI}14` }
  const minimal = reader({
    getCode: async (a) => codes[a] ?? `0x363d3d373d3d3d363d73${IMPL.slice(2)}5af43d82803e903d91602b57fd5bf3`,
  })
  assert.deepEqual(await checkRenderer(minimal, A), { status: "no-preview" })
  const upgradeable = reader({
    getCode: async (a) => codes[a] ?? "0x6001",
    getStorage: async () => `0x${IMPL.slice(2).padStart(64, "0")}`,
  })
  assert.deepEqual(await checkRenderer(upgradeable, A), { status: "no-preview" })
})

test("artwork is returned, falling back from previewURI to tokenURI", async () => {
  const r = reader({
    call: async (_to, data) => {
      if (!data.startsWith(`0x${TOKEN_URI}`)) throw new Error("execution reverted")
      return json({ image: "data:image/svg+xml,x" })
    },
  })
  assert.deepEqual(await checkRenderer(r, A), {
    status: "preview",
    preview: { kind: "image", src: "data:image/svg+xml,x" },
  })
})

test("a network failure is not reported as a bad contract", async () => {
  await assert.rejects(checkRenderer(reader({ getCode: async () => { throw new Error("fetch failed") } }), A))
})
