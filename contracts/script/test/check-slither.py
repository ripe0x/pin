#!/usr/bin/env python3
"""Fail CI on new medium-or-higher Slither findings.

The accepted findings are pinned by Slither's finding IDs, so a
changed call path must be reviewed instead of being hidden by a detector-wide
exclusion. Run Slither 0.11.5 with --fail-none --json before this check.
"""

import argparse
import json
import sys
from pathlib import Path


ACCEPTED = {
    # _mint is guarded by nonReentrant; the token's mintTo makes no calls out.
    "1d2f225125862127e9653bcaf09ef8d3e269f812cf59dbff59488f8fd72ef414",
    # The initializer returns no data; functionCall is used for revert bubbling.
    "995cfaec7a2ac12cc6c64259a0d4df4dc8441df35a40f82161315d3acef3cc40",
    # Only config().mintedEver is needed for the receiver's next-token-id check.
    "cf126fa9cefd85add7a9e18e43acf1f91a4aacd670124b23d93249889dbab89a",
}


# Reviewed in docs/pnd-tbd-audit-brief.md. Only medium findings qualify.
TBD_ACCEPTED = {
    # claim and exit reject zero computed payouts.
    "bb1678c34ac0553408e464f1f1dd4be6f8a4557820af44071ece815a4dbfb39e",
    "d61c900ff768887f011e4c492220045916d8193e84b4f8223bb488acaef017aa",
    # _mintEarly, finalize and state use windowEnd == 0 for inactive projects.
    "7fa38778b650c17e616d4f9407f8c65fec257a69d2e8bccd6cbb2f2eb32b2d26",
    "92cd9ff28756f75e11b32a4a86fa4e36a60b1a096ccdb72645c5e70904cd00ce",
    "65bb1202fdefe1933ae08136ec286db6cd28c66a149d35cff5edcdfde21f16c9",
    # tokenURI uses ownerOf only to reject IDs that do not exist.
    "33968eed6a18e0566c533c5e1ed4200d91fda9c0677cc08382ff00f22fbcc41f",
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tbd", action="store_true")
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    report = json.loads(args.report.read_text())
    if not report.get("success"):
        print("Slither did not complete successfully", file=sys.stderr)
        return 1

    accepted = TBD_ACCEPTED if args.tbd else ACCEPTED
    detectors = report["results"]["detectors"]
    # A mismatched scope or empty report must not silently pass.
    if args.tbd and not accepted.issubset({d["id"] for d in detectors}):
        print("Missing TBD findings. Check the scan scope and update stale IDs.", file=sys.stderr)
        return 1

    new = [
        finding
        for finding in detectors
        if finding["impact"] in {"Medium", "High", "Critical"}
        and (finding["id"] not in accepted or (args.tbd and finding["impact"] != "Medium"))
    ]
    for finding in new:
        print(
            f'NEW {finding["impact"]} {finding["check"]}: '
            f'{finding["description"].splitlines()[0]}',
            file=sys.stderr,
        )
    print(f"Slither: {len(new)} new medium-or-higher findings")
    return bool(new)


if __name__ == "__main__":
    raise SystemExit(main())
