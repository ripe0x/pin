import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer, type ServerResponse } from "node:http"
import { test, type TestContext } from "node:test"
import { setTimeout as wait } from "node:timers/promises"
import { backup, publicMainnetRpc, tenderly } from "./mainnet.ts"

// Only generate failures locally. Every successful chain response comes
// directly from a public mainnet endpoint, including after recovery.
async function endpoint(t: TestContext, respond: (res: ServerResponse, n: number) => void) {
  let calls = 0
  const server = createServer((req, res) => {
    req.resume()
    respond(res, ++calls)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => { server.close(); server.closeAllConnections() })
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  return { url: "http://127.0.0.1:" + address.port, calls: () => calls }
}

function rpcError(res: ServerResponse, code: number, message: string) {
  res.setHeader("content-type", "application/json")
  res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code, message } }))
}

const chain = { method: "eth_chainId" }

test("a JSON-RPC limit and HTTP 429 stop all queued polls and diagnostic retries", async t => {
  const one = await endpoint(t, res => rpcError(res, -32005, "rate limit exceeded"))
  const two = await endpoint(t, res => {
    res.writeHead(429, { "retry-after": "90", "content-type": "application/json" })
    res.end(JSON.stringify({ error: { code: -32000, message: "busy" } }))
  })
  const transport = publicMainnetRpc([one.url, two.url])
  const clients = [transport({}), transport({})]
  const signal = AbortSignal.timeout(1_500)
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) =>
    clients[i % 2].request(i % 2 ? chain : { method: "eth_getBlockByNumber", params: ["latest", true] }, { signal })))
  assert.ok(results.every(r => r.status === "rejected"))
  assert.ok(signal.aborted)
  assert.deepEqual([one.calls(), two.calls()], [1, 1])
})

test("server errors and timeouts fail over, a deterministic RPC error stops there", async t => {
  const down = await endpoint(t, res => res.writeHead(503).end())
  const slow = await endpoint(t, () => {})
  const invalid = await endpoint(t, res => rpcError(res, -32602, "invalid params"))
  const unused = await endpoint(t, res => res.writeHead(500).end())
  const all = [down, slow, invalid, unused]
  const client = publicMainnetRpc(all.map(e => e.url))({ timeout: 150 })
  await assert.rejects(client.request(chain), e => (e as {code: number}).code === -32602)
  assert.deepEqual(all.map(e => e.calls()), [1, 1, 1, 0])
})

test("real archive logs survive a primary limit and the primary recovers after cooldown",
  { skip: process.env.TEST_MAINNET_FAILOVER !== "1" }, async t => {
    const primary = await endpoint(t, (res, n) => {
      if (n === 1) rpcError(res, -32005, "rate limit exceeded")
      else res.writeHead(307, { location: tenderly }).end()
    })
    const client = publicMainnetRpc([primary.url, backup])({ timeout: 10_000 })
    // Production-sized log window around the Form of Solitude launch.
    const first = 26_325_534
    const query = { method: "eth_getLogs", params: [{
      fromBlock: "0x" + first.toString(16), toBlock: "0x" + (first + 999).toString(16),
      address: ["0x4490f1dadefa3234961404f5cc58056296eb4a89", "0x86a1de6c3136dc5a421ac8372ec9e05e1c533dff"],
    }] }
    const logs = await client.request(query)
    assert.ok(Array.isArray(logs) && logs.length > 0)
    assert.equal(await client.request(chain), "0x1")
    const head = await client.request({ method: "eth_getBlockByNumber", params: ["latest", true] })
    assert.ok(head && typeof head === "object" && "number" in head && Number(head.number) > first)
    assert.equal(primary.calls(), 1)
    await wait(30_100)
    const recovered = await client.request(query)
    assert.equal(primary.calls(), 3)
    assert.ok(Array.isArray(recovered))
    const ids = (rows: {blockHash: string, transactionHash: string, logIndex: string}[]) =>
      rows.map(r => [r.blockHash, r.transactionHash, r.logIndex])
    assert.deepEqual(ids(recovered), ids(logs))
  })
