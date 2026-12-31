import { test } from "node:test"
import { strict as assert } from "node:assert"
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, parseAbiParameters, type PublicClient } from "viem"
import { emptyDraft } from "./tbd-draft.ts"
import { campaignAbi, campaignKey, campaignMedia, campaignStep, campaignTerms, factory } from "./tbd-campaign.ts"

const artist = "0x1111111111111111111111111111111111111111"
const project = "0x2222222222222222222222222222222222222222"
const renderer = "0x3333333333333333333333333333333333333333"
const fields = { ...emptyDraft, title: "Intervals", mountSeed: "21", minimum: "33", price: "0.1", reserve: "7" }
const creation = "0x1234"
function fixture() {
  const values = {
    paused: false, implementation: "0x89046F5C1d957805140b9a79ded9d2740Bb8b231",
    rendererImplementation: "0x94d64a87ABffc1b03505c9265257096BC3C6acf9",
    feeRecipient: "0xea194A186EBe76A84E2B2027f5f23F81939c05AD", feeBps: 300, exitGrace: 259200n,
    artist, renderer, activated: false, description: "", pendingImage: "",
  } as const
  const data = { ...values, paused: false, activated: false, feeBps: 300, pendingImage: "", description: "", input: "", chain: 11155111 }
  const client = {
    getChainId: async () => data.chain,
    readContract: async ({ functionName }: { functionName: keyof typeof data }) => data[functionName],
    getTransaction: async () => ({ to: factory, input: data.input }),
    getTransactionReceipt: async () => ({
      status: "success", logs: [{
        address: factory,
        topics: encodeEventTopics({ abi: campaignAbi, eventName: "ProjectCreated", args: { artist, creator: artist, project } }),
        data: encodeAbiParameters(parseAbiParameters("address, address"), [renderer, values.implementation]),
      }],
    }),
  } as unknown as PublicClient
  return { client, data }
}

test("terms map the sale minimum, duration, caps, fees and address limits exactly", () => {
  const terms = campaignTerms(fields, artist)
  assert.equal(terms.cap, 0n)
  assert.equal(terms.publicAllotment, 7n)
  assert.equal(terms.earlyPrice * terms.minCopies, 3300000000000000000n)
  assert.equal(terms.windowLength, 604800n)
  assert.equal(terms.advanceBps, 4000)
  const capped = campaignTerms({ ...fields, limit: "40", wallet: "2" }, artist)
  assert.equal(capped.cap, 47n)
  assert.equal(capped.maxPerAddress, 2n)
  assert.equal(capped.publicAllotment, 0n)
  assert.throws(() => campaignTerms({ ...fields, title: " " }, artist))
  assert.notEqual(campaignKey(fields, artist), campaignKey({ ...fields, price: "1" }, artist))
})

test("paused, changed and wrong network factories cannot create", async () => {
  const { client, data } = fixture()
  const next = () => campaignStep(client, fields, "ripe", artist, {})
  data.paused = true
  assert.equal((await next()).stage, "paused")
  data.paused = false
  data.feeBps = 400
  assert.equal((await next()).stage, "changed")
  data.chain = 1
  await assert.rejects(next, /Wrong network/)
})

test("rehearsal resumes from confirmed receipts and verifies the terms before activation", async () => {
  const { client, data } = fixture()
  const first = await campaignStep(client, fields, "ripe", artist, {})
  assert.equal(first.stage, "create")
  data.input = first.data
  const next = () => campaignStep(client, fields, "ripe", artist, { creation })
  data.paused = true
  const second = await next()
  assert.equal(second.stage, "details")
  assert.equal(second.to, renderer)
  const media = campaignMedia(fields, "ripe")
  assert.deepEqual(decodeFunctionData({ abi: campaignAbi, data: second.data }).args, [media.description, media.image])
  data.pendingImage = media.image
  const third = await next()
  assert.equal(third.stage, "activate")
  assert.equal(third.to, project)
  assert.deepEqual(decodeFunctionData({ abi: campaignAbi, data: third.data }).args, [artist])
  data.activated = true
  assert.equal((await next()).stage, "activated")
  data.input = "0x"
  await assert.rejects(next, /Different campaign terms/)
})

test("the campaign image and description use the artist’s edited copy", () => {
  const description = "A portrait.\\n\\nOne exposure each day."
  assert.equal(campaignMedia({ ...fields, description }, "ripe.eth").description, description)
})
