// Run from contracts/mount after forge build. Only talks to its own Anvil.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { createHash } from "node:crypto";
import fs from "node:fs";
import assert from "node:assert/strict";
import { Interface, ZeroAddress, toQuantity } from "ethers";

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const fixtures = read("gallery.json");
const server = createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
await new Promise((resolve) => server.close(resolve));
const version = execFileSync("anvil", ["--version"], {
  encoding: "utf8",
}).split("\n")[0];
const proc = spawn(
  "anvil",
  [
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--hardfork",
    "cancun",
    "--gas-limit",
    "30000000",
    "--silent",
  ],
  { stdio: "inherit" },
);
let seq = 0,
  from;
const deployments = [];
const results = [];
const budget = 10_000_000;
async function rpc(method, params = []) {
  const reply = await fetch("http://127.0.0.1:" + port, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }),
  });
  const json = await reply.json();
  if (json.error)
    throw Error(method + " " + JSON.stringify(json.error).slice(0, 240));
  return json.result;
}

async function send(data, to, value = 0) {
  const id = await rpc("eth_sendTransaction", [
    { from, to, data, value: toQuantity(value), gas: toQuantity(30_000_000) },
  ]);
  let r;
  for (let i = 0; i < 100; i++) {
    r = await rpc("eth_getTransactionReceipt", [id]);
    if (r) break;
    await wait(10);
  }
  assert(r, "missing receipt");
  assert.equal(r.status, "0x1", "transaction failed " + id);
  return r;
}

function artifact(name) {
  const file = name === "GlyphPage" ? "Outline" : name;
  return read("../out/" + file + ".sol/" + name + ".json");
}

function at(name, address) {
  const abi = new Interface(artifact(name).abi);
  async function readCall(fn, args = [], gas = 30_000_000) {
    const data = abi.encodeFunctionData(fn, args);
    const raw = await rpc("eth_call", [
      { from, to: address, data, gas: toQuantity(gas) },
      "latest",
    ]);
    const [result] = abi.decodeFunctionResult(fn, raw);
    return {
      result,
      data,
      abiBytes: (raw.length - 2) / 2,
      hexBytes: raw.length,
    };
  }
  return {
    address,
    abi,
    readCall,
    write: (fn, args = [], wei = 0) =>
      send(abi.encodeFunctionData(fn, args), address, wei),
  };
}

async function deploy(name, ...args) {
  const { bytecode, abi } = artifact(name);
  const receipt = await send(
    bytecode.object + new Interface(abi).encodeDeploy(args).slice(2),
  );
  const address = receipt.contractAddress;
  const code = await rpc("eth_getCode", [address, "latest"]);
  const size = (code.length - 2) / 2;
  assert(size && size <= 24576);
  if (name === "GlyphPage") assert.equal(code, "0x00" + args[0].slice(2));
  deployments.push({ name, size, gas: Number(receipt.gasUsed) });
  return at(name, address);
}

function decode(uri, prefix) {
  assert(uri.startsWith(prefix));
  const b64 = uri.slice(prefix.length);
  const data = Buffer.from(b64, "base64");
  assert.equal(data.toString("base64"), b64);
  return data.toString("utf8");
}
const metadata = (uri) =>
  JSON.parse(decode(uri, "data:application/json;base64,"));
const image = (json) => decode(json.image, "data:image/svg+xml;base64,");

async function bench(factory, engine, p, group, i) {
  const { title, artist, tokenId: id, seed } = p;
  const terms = [
    title,
    "TBD",
    from,
    ZeroAddress,
    1,
    2,
    1,
    id,
    id + 1,
    0,
    0,
    0,
    604800,
    31536000,
    259200,
    4000,
    0,
    500,
  ];
  const created = await factory.write("create", [terms]);
  const ev = created.logs
    .map((l) => factory.abi.parseLog(l))
    .find((e) => e?.name === "ProjectCreated");
  const project = at("TBD", ev.args.project);
  const renderer = at("TBDMountRenderer", ev.args.renderer);
  const config = await renderer.write("setMount", [artist, seed]);
  const preview = (await engine.readCall("svg", [title, artist, seed, id]))
    .result;
  const cover = image(metadata((await project.readCall("contractURI")).result));
  assert(!cover.includes(" #0</title>"));
  assert.equal(
    cover,
    (await engine.readCall("svg", [title, artist, seed, 0])).result,
  );
  await project.write("activate", [from]);
  const mint = await project.write("mint", [id], id);
  const { result, data, abiBytes, hexBytes } = await project.readCall(
    "tokenURI",
    [id],
  );
  assert.equal(
    (await project.readCall("tokenURI", [id], 20_000_000)).result,
    result,
  );
  const json = metadata(result);
  assert.equal(json.name, title + " #" + id);
  assert.deepEqual(
    json.attributes.map((v) => v.value),
    ["Early", "Pending"],
  );
  const svg = image(json);
  assert.equal(svg, preview);
  assert(!svg.includes("<script"));
  const gas = Number((await send(data, project.address)).gasUsed);
  // Explicit budget check. A truncated result or a fallback is a failure.
  let withinBudget = true;
  try {
    const capped = await project.readCall("tokenURI", [id], budget);
    assert.equal(capped.result, result);
  } catch (e) {
    if (gas < budget * 0.9 || !e.message.startsWith("eth_call")) throw e;
    withinBudget = false;
  }
  if (p.sha256) {
    assert.equal(
      createHash("sha256").update(svg).digest("hex"),
      p.sha256,
      title,
    );
    assert(!svg.includes("<text"));
    assert(withinBudget);
  }
  if (group === "native") assert(svg.includes("<text"));
  else assert(!svg.includes("<text"));
  const n = String(i + 1).padStart(2, "0");
  fs.mkdirSync("out/" + group, { recursive: true });
  fs.writeFileSync("out/" + group + "/" + n + ".svg", svg);
  const row = {
    group,
    n,
    title,
    artist,
    id,
    seed,
    createGas: Number(created.gasUsed),
    configGas: Number(config.gasUsed),
    mintGas: Number(mint.gasUsed),
    gas,
    svgBytes: Buffer.byteLength(svg),
    uriBytes: result.length,
    abiBytes,
    hexBytes,
    withinBudget,
  };
  results.push(row);
  console.log(group, n, gas, abiBytes, withinBudget, title.slice(0, 20));
  if (group === "gallery" && i === 0) {
    // Real lifecycle. PND classifies a public copy separately even before publication.
    await project.write("finalize");
    await project.write("openPublic", [2]);
    await project.write("mintPublic", [1], 2);
    const pub = metadata((await project.readCall("tokenURI", [id + 1])).result);
    assert.deepEqual(
      pub.attributes.map((v) => v.value),
      ["Public", "Pending"],
    );
    assert.equal(
      image(pub),
      (await engine.readCall("svg", [title, artist, seed, id + 1])).result,
    );
    await renderer.write("setArtwork", ["ipfs://example", ""]);
    const final = await project.readCall("tokenURI", [id]);
    assert.equal(metadata(final.result).image, "ipfs://example");
    row.publishedGas = Number(
      (await send(final.data, project.address)).gasUsed,
    );
    await renderer.write("setArtwork", ["", ""]);
    assert.equal((await project.readCall("tokenURI", [id])).result, result);
  }
}

try {
  for (let i = 0; i < 100; i++) {
    try {
      [from] = await rpc("eth_accounts");
      break;
    } catch {
      await wait(50);
    }
  }
  assert(from, "Anvil unavailable");
  assert.equal(await rpc("eth_chainId"), "0x7a69");
  const pages = [];
  for (const page of read("outlines/pages.json"))
    pages.push((await deploy("GlyphPage", "0x" + page)).address);
  const plain = await deploy("Plain"),
    repeat = await deploy("Repeat");
  const engine = await deploy("Outline", plain.address, repeat.address, pages);
  // Preflight rejects oversize fields before a transaction is sent.
  for (const args of [
    ["x".repeat(101), "A"],
    ["a", "x".repeat(73)],
    [" ", "A"],
  ]) {
    await assert.rejects(engine.readCall("coverage", args), /eth_call/);
  }
  for (const [title, artist] of [
    ["東京".repeat(50), "é".repeat(72)],
    ["🌑".repeat(50), "Moon"],
    ["a", ""],
  ]) {
    for (const seed of [0, 1, 4, 7, 4294967295]) {
      const { result } = await engine.readCall("svg", [title, artist, seed, 1]);
      assert(result.includes('id="mount"') && result.includes(title));
    }
  }
  const impl = await deploy("TBDMountRenderer", engine.address);
  const setupGas = deployments.reduce((n, d) => n + d.gas, 0);
  console.log(version, setupGas, "for shared renderer and bank");
  const token = await deploy("TBD");
  const factory = await deploy(
    "TBDFactory",
    from,
    token.address,
    impl.address,
    ZeroAddress,
    0,
    259200,
  );
  await factory.write("setPaused", [false]);
  for (const [i, p] of fixtures.entries())
    await bench(factory, engine, p, "gallery", i);
  const seqChars = (base, n) =>
    Array.from({ length: n }, (_, i) => String.fromCodePoint(base + i)).join(
      "",
    );
  const stress = [
    ["i".repeat(100), "i".repeat(72)],
    ["W".repeat(100), "M".repeat(72)],
    [seqChars(33, 94) + "ÕÖãåüç", seqChars(161, 73).replace("\u00ad", "")],
    ['<script>alert("Hi")</script> & "A"', "O'Neil & Co."],
    ["a ".repeat(49) + "it", "M."],
  ];
  let j = 0;
  for (const [title, artist] of stress)
    for (const seed of [0, 1, 4, 7]) {
      await bench(
        factory,
        engine,
        { title, artist, seed, tokenId: 1 },
        "stress",
        j++,
      );
    }
  const native = [
    ["東京の夜", "ripe"],
    ["Intervals", "Łukasz"],
    ["Sun ☀ & <Moon>", "Māris"],
    ["A".repeat(100), "東京".repeat(36)],
  ];
  for (const [i, [title, artist]] of native.entries()) {
    await bench(
      factory,
      engine,
      { title, artist, seed: 7, tokenId: 1 },
      "native",
      i,
    );
  }
  fs.writeFileSync(
    "out/report.json",
    JSON.stringify({ version, setupGas, deployments, results }, null, 2) + "\n",
  );
} finally {
  proc.kill("SIGTERM");
}
