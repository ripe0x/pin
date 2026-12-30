"""Read-only chain checks for TBD deployments. Invoke from the contracts directory."""
import hashlib
import json
import os
import re
from pathlib import Path
import subprocess
import sys

env = os.environ
chain = int(env["CHAIN_ID"])
names = ("TBD", "TBDRenderer", "TBDFactory")


def require(ok, message):
    if not ok:
        raise SystemExit("TBD verification stopped: " + message)


def cast(*args):
    # Never echo RPC arguments on a failed subprocess.
    result = subprocess.run(["cast", *args], text=True, capture_output=True)
    require(result.returncode == 0, "cast " + args[0] + " failed")
    return result.stdout.strip()


def rpc(*args):
    return cast(*args, "--rpc-url", env["RPC_URL"])


def artifact_path(name):
    return Path(f"out/{name}.sol/{name}.json")


def build_identity():
    revision = subprocess.run(["git", "rev-parse", "--verify", "HEAD"], text=True, capture_output=True)
    require(revision.returncode == 0, "cannot identify deployment revision")
    hashes = {name: hashlib.sha256(artifact_path(name).read_bytes()).hexdigest() for name in names}
    return {"chain": chain, "revision": revision.stdout.strip(), "artifactSha256": hashes}


def artifact(name, field):
    obj = json.loads(artifact_path(name).read_text())
    return obj[field]["object"].lower()


def runtime(address, name):
    expected = artifact(name, "deployedBytecode")
    require(len(expected) > 2 and rpc("code", address).lower() == expected,
            f"{name} runtime differs from the local build")


def receipt(txid, sender):
    result = json.loads(rpc("receipt", txid, "--json", "--async"))
    require(result["transactionHash"].lower() == txid.lower() and
            result["from"].lower() == sender and int(result["status"], 16) == 1,
            "receipt hash, sender or status mismatch")
    return result


def factory(mode):
    sender = env["DEPLOYER"].lower()
    folder = Path("broadcast/DeployTBDFactory.s.sol") / str(chain)
    journal = folder / "tbd-in-flight.json"
    latest = int(rpc("nonce", sender))
    require(int(rpc("nonce", sender, "--block", "pending")) == latest, "pending deployer transaction")
    settings = [env["TBD_" + key] for key in ("FACTORY_OWNER", "FEE_RECIPIENT", "FEE_BPS", "EXIT_GRACE")]
    identity = build_identity()
    if mode == "begin":
        require(not journal.exists(), "unresolved deployment, reconcile with --resume")
        folder.mkdir(parents=True, exist_ok=True)
        with journal.open("x") as f:
            json.dump(dict(sender=sender, settings=settings, nonce=latest, build=identity,
                           multiplier=env["GAS_ESTIMATE_MULTIPLIER"]), f)
        return

    saved = json.loads(journal.read_text())
    require(saved.get("build") == identity, "chain, Git revision or deployment artifacts changed or not pinned")
    require(saved["sender"] == sender and saved["settings"] == settings, "signer or settings changed")
    require(env.get("GAS_ESTIMATE_MULTIPLIER", saved["multiplier"]) == saved["multiplier"],
            "gas multiplier changed")
    first = saved["nonce"]
    addresses = [cast("compute-address", sender, "--nonce", str(first+i)).lower() for i in range(3)]
    ctor = cast("abi-encode", "f(address,address,address,address,uint16,uint64)",
                settings[0], *addresses[:2], *settings[1:])
    run = json.loads((folder / "run-latest.json").read_text())
    txs = run["transactions"]
    require(len(txs) == 3 and int(run["chain"]) == chain, "unexpected broadcast count or chain")
    mined = latest - first
    require(0 <= mined <= 3, "deployer nonce drift")
    for i, (name, entry) in enumerate(zip(names, txs)):
        tx = entry["transaction"]
        code = artifact(name, "bytecode") + (ctor[2:] if i == 2 else "")
        require(entry["transactionType"] == "CREATE" and entry["contractName"] == name
                and tx["from"].lower() == sender and not tx.get("to")
                and int(tx["nonce"], 16) == first+i and int(tx.get("value", "0x0"), 16) == 0
                and tx["input"].lower() == code.lower(), f"{name} creation differs from plan")
        txid = entry.get("hash")
        if i >= mined:
            require(not txid, f"{name} already submitted, check inclusion before resuming")
            continue
        require(txid, f"missing transaction hash for {name}")
        mined_tx = receipt(txid, sender)
        require(mined_tx["contractAddress"].lower() == addresses[i], f"{name} address mismatch")
        runtime(addresses[i], name)
    if mined == 3:
        print("record")
    else:
        require(mode == "resume" and not run.get("pending"), "incomplete or pending deployment")
        require([r["transactionHash"].lower() for r in run["receipts"]] ==
                [t["hash"].lower() for t in txs[:mined]], "saved receipt sequence is incomplete")
        print("resume")


def existing_factory():
    """Read a completed rehearsal deployment without opening or resuming a journal."""
    require(chain in (11155111, 31337), "unsupported rehearsal chain")
    folder = Path("broadcast/DeployTBDFactory.s.sol") / str(chain)
    require(not (folder / "tbd-in-flight.json").exists(), "reconcile the in-flight deployment first")
    network = "sepolia" if chain == 11155111 else "anvil"
    record = json.loads(Path(f"deployments.{network}.json").read_text())
    require(record["chainId"] == chain, "deployment record chain mismatch")
    addresses, blocks = [], []
    for name, key in zip(names, ("tbdImplementation", "tbdRendererImplementation", "tbdFactory")):
        txid = record["txHashes"][key]
        require(re.fullmatch(r"0x[0-9a-fA-F]{64}", txid), f"invalid {name} transaction hash")
        rec = receipt(txid, env["DEPLOYER"].lower())
        address = cast("to-check-sum-address", rec["contractAddress"])
        require(address.lower() == record[key].lower(), f"{name} receipt address mismatch")
        runtime(address, name)
        addresses.append(address)
        blocks.append(int(rec["blockNumber"], 16))
    require(min(blocks) == record["tbdFactoryDeployBlock"], "first deployment block mismatch")
    print(*addresses)


def project(txid):
    """Verify a mined project before activation against the original TBD_* inputs."""
    creator = env["TBD_CREATOR"].lower()
    factory_address = env["TBD_FACTORY"].lower()
    rec = receipt(txid, creator)
    require(rec["to"].lower() == factory_address, "wrong factory")
    topic = cast("keccak", "ProjectCreated(address,address,address,address,address)")
    logs = [l for l in rec["logs"] if l["address"].lower() == factory_address and l["topics"][:1] == [topic]]
    require(len(logs) == 1, "expected one ProjectCreated")
    event = logs[0]
    token, artist, caller = ["0x"+x[-40:] for x in event["topics"][1:]]
    data = event["data"]
    renderer, impl = "0x"+data[26:66], "0x"+data[-40:]
    require(caller == creator and artist == env["TBD_ARTIST"].lower(), "wrong creator or artist")
    runtime(factory_address, "TBDFactory")
    runtime(impl, "TBD")
    rimpl = env["TBD_RENDERER_IMPLEMENTATION"].lower()
    require(impl == env["TBD_IMPLEMENTATION"].lower(), "unexpected token implementation")
    runtime(rimpl, "TBDRenderer")
    for addr, target in [(token, impl), (renderer, rimpl)]:
        expected = "0x363d3d373d3d3d363d73" + target[2:] + "5af43d82803e903d91602b57fd5bf3"
        require(rpc("code", addr).lower() == expected, f"unexpected clone at {addr}")

    def check(addr, signature, value, *args):
        # Compare ABI bytes, including arbitrary strings, without parsing human-readable output.
        raw = rpc("call", addr, signature, *args)
        expected = cast("abi-encode", "f("+value[0]+")", value[1])
        require(raw.lower() == expected.lower(), signature + " mismatch")

    check(factory_address, "implementationOf(address)", ("address", impl), token)
    check(renderer, "token()", ("address", token))
    for key, value in [("artist", artist), ("payout", artist), ("renderer", renderer),
                       ("feeRecipient", env["TBD_FEE_RECIPIENT"])]:
        check(token, key+"()", ("address", value))
    for key in ("name", "symbol"):
        check(token, key+"()", ("string", env["TBD_"+key.upper()]))
    fields = ("earlyPrice minPublicPrice minCopies earlyLimit cap publicAllotment maxPerAddress "
              "scheduledStart windowLength streamLength exitGrace advanceBps feeBps royaltyBps")
    optional = {"earlyLimit", "cap", "publicAllotment", "maxPerAddress", "scheduledStart", "royaltyBps"}
    for key in fields.split():
        setting = "windowStart" if key == "scheduledStart" else key
        var = "TBD_"+"".join("_"+c if c.isupper() else c.upper() for c in setting)
        check(token, key+"()", ("uint256", env.get(var, "0") if key in optional else env[var]))
    check(token, "activated()", ("bool", "false"))
    print(cast("to-check-sum-address", token), cast("to-check-sum-address", renderer))


if __name__ == "__main__":
    try:
        require(int(rpc("chain-id")) == chain, "wrong network")
        if sys.argv[1] == "existing-factory":
            existing_factory()
        elif sys.argv[1] == "project":
            project(sys.argv[2])
        else:
            require(sys.argv[1] in ("begin", "resume", "verify"), "unknown action")
            factory(sys.argv[1])
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError) as error:
        sys.exit(f"TBD verification stopped: missing or malformed input ({error})")
