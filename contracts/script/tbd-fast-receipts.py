"""Guard one sequential Forge broadcast. No wallet access in this process."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

mode = sys.argv[1]
sender = os.environ["TBD_SENDER"].lower()
# The Sepolia rehearsal adds a factory to the 14 shared Mount creations.
script = os.getenv("TBD_DEPLOY_SCRIPT", "DeployTBDRehearsal.s.sol")
chain = int(os.getenv("TBD_CHAIN_ID", "11155111"))
folder = Path(os.getenv("TBD_BROADCAST_DIR", "broadcast"), script, str(chain))
journal = folder / "in-flight.json"
names = ["GlyphPage"] * 10 + ["Plain", "Repeat", "Outline", "TBDMountRenderer"]
if script == "DeployTBDRehearsal.s.sol":
    names.append("TBDFactory")


def check(ok, why):
    if not ok:
        raise SystemExit("Stopped: " + why)


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True)
    check(not result.returncode, "failed to run " + " ".join(args[:2]))
    return result.stdout.strip()


def cast(*args):
    return run("cast", *args)


def cast_json(*args):
    # Foundry 1.8 wraps --json output in {"schema_version", "success", "data"}.
    value = json.loads(cast(*args, "--json"))
    return value["data"] if "schema_version" in value else value


def digest(data):
    return hashlib.sha256(data).hexdigest()


def artifact(name):
    file = "Outline" if name == "GlyphPage" else name
    return Path(f"out/{file}.sol/{name}.json")


def verify_code(i, address, addresses):
    code = cast("code", address).lower()
    if i < 10:
        check(code == "0x00" + pages[i], "glyph page differs from bank")
        return
    runtime = json.loads(artifact(names[i]).read_text())["deployedBytecode"]
    body = bytearray.fromhex(runtime["object"][2:])
    refs = runtime.get("immutableReferences", {})
    # Solidity assigns the immutable IDs in declaration order.
    values = {12: [10, 11, 0], 13: [12]}.get(i, [])
    check(len(values) == len(refs), "unexpected immutable layout")
    for key, index in zip(sorted(refs, key=int), values):
        for ref in refs[key]:
            start = ref["start"]
            body[start:start+32] = bytes.fromhex(addresses[index][2:].zfill(64))
    check(code == "0x" + body.hex(), names[i] + " runtime mismatch")


pages = json.loads(Path("mount/outlines/pages.json").read_text())
build = {name: digest(artifact(name).read_bytes()) for name in set(names)}
build["pages"] = digest(Path("mount/outlines/pages.json").read_bytes())
build["revision"] = run("git", "rev-parse", "HEAD")
latest = int(cast("nonce", sender))
check(latest == int(cast("nonce", sender, "--block", "pending")), "pending deployer transaction")
begin = mode in ("plan", "deploy")
path = folder / ("dry-run/run-latest.json" if begin else "run-latest.json")
if begin:
    check(not journal.exists(), "unfinished deployment, use resume")
    first = latest
else:
    saved = json.loads(journal.read_text())
    check(saved["sender"] == sender and saved["build"] == build, "sender, revision or build changed")
    first = saved["nonce"]
data = json.loads(path.read_text())
txs = data["transactions"]
check(int(data["chain"]) == chain and len(txs) == len(names), "unexpected chain or transaction count")
addresses = [cast("compute-address", sender, "--nonce", str(first+i)).split()[-1].lower() for i in range(len(names))]
inputs = []
for i, entry in enumerate(txs):
    tx = entry["transaction"]
    check(entry["transactionType"] == "CREATE" and tx["from"].lower() == sender and
          not tx.get("to") and int(tx["value"], 16) == 0 and int(tx["nonce"], 16) == first+i and
          entry["contractAddress"].lower() == addresses[i], f"unexpected creation {i}")
    inputs.append(digest(bytes.fromhex(tx["input"][2:])))

if begin:
    # Estimate the largest independent code deposit on the target node. The
    # dependent Outline constructor cannot be estimated until the bank exists.
    largest = max(txs[:10], key=lambda x: len(x["transaction"]["input"]))["transaction"]
    multiplier = os.getenv("GAS_ESTIMATE_MULTIPLIER", "")
    if not multiplier:
        node = int(cast("estimate", "--from", sender, "--create", largest["input"]))
        local = int(largest["gas"], 16)
        multiplier = str(max(130, (node * 125 * 130 + local * 100 - 1) // (local * 100)))
    check(multiplier.isdecimal() and int(multiplier) >= 100, "invalid gas multiplier")
    if mode == "deploy":
        with journal.open("x") as stream:
            json.dump(dict(build=build, sender=sender, nonce=first, inputs=inputs, multiplier=multiplier), stream)
    print(multiplier)
    sys.exit()

check(inputs == saved["inputs"], "creation data changed")
mined = latest-first
check(0 <= mined <= len(names), "deployer nonce drift")
for i, entry in enumerate(txs[:mined]):
    h = entry["hash"]
    check(h, "missing broadcast hash")
    receipt = cast_json("receipt", h, "--async")
    tx = cast_json("tx", h)
    check(receipt["transactionHash"] == h.lower() and int(receipt["status"],16) == 1 and
          receipt["from"].lower() == sender and receipt["contractAddress"].lower() == addresses[i] and
          tx["input"] == entry["transaction"]["input"].lower() and int(tx["value"],16) == 0,
          f"receipt or transaction mismatch at creation {i}")
    verify_code(i, addresses[i], addresses)
if mined == len(names):
    print(addresses[-1], addresses[-2], int(receipt["blockNumber"],16))
else:
    # Forge can stop after sending a creation and before saving its receipt.
    # The loop above has already checked every mined creation on chain, so a
    # saved pending hash is fine once mined. One sent but still unmined is not.
    sent = [t["hash"] for t in txs[:mined]]
    check(mode == "resume" and set(data.get("pending") or []) <= set(sent) and
          not any(t.get("hash") for t in txs[mined:]), "unresolved transactions, inspect before resuming")
    print("resume", saved["multiplier"])
