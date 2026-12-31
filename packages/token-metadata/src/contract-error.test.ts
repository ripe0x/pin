import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test } from "node:test"
import {
  ContractFunctionRevertedError, ContractFunctionZeroDataError, createPublicClient, http, parseAbi,
} from "viem"
import { assertAnswered, contractDeclined, ifDeclined } from "./contract-error.ts"

const abi = parseAbi(["function owner() view returns (address)"])
const read = (url: string) => createPublicClient({ transport: http(url, { retryCount: 0, timeout: 200 }) })
  .readContract({ address: "0x0000000000000000000000000000000000000001", abi, functionName: "owner" })

test("a provider that cannot answer is never mistaken for the contract", async (t) => {
  let respond: "hang" | number = 429
  const server = createServer((_, res) => { if (respond !== "hang") { res.statusCode = respond; res.end("no") } })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  for (const failure of [429, 500, 503, "hang"] as const) {
    respond = failure
    const error = await read(url).then(() => null, (e: unknown) => e)
    assert.ok(error, String(failure))
    assert.equal(contractDeclined(error), false, String(failure))
    await assert.rejects(read(url).catch(ifDeclined(null)), String(failure))
    assert.throws(() => assertAnswered([{ status: "success" }, { status: "failure", error }]))
  }
  const refused = await read("http://127.0.0.1:1").then(() => null, (e: unknown) => e)
  assert.equal(contractDeclined(refused), false)
})

test("a revert or an empty answer is the contract's own", () => {
  const revert = new ContractFunctionRevertedError({ abi, functionName: "owner" })
  const empty = new ContractFunctionZeroDataError({ functionName: "owner" })
  for (const error of [revert, empty, new Error("wrapped", { cause: revert })]) {
    assert.equal(contractDeclined(error), true)
    assert.equal(ifDeclined("none")(error), "none")
    assert.doesNotThrow(() => assertAnswered([{ status: "failure", error }, undefined]))
  }
})
