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
    "2581f4b6f02d20f913098b8e00a3cbc62535484dcd94df25bb330dce5d422876",
    "e3cab8184a109b77010e686b1d792c9b90cecfd19250c0d6b7b41012d303eff4",
    # _mintEarly, finalize and state use windowEnd == 0 for inactive projects.
    "72c4a3e27e7781ca2ac3859faabe273db1c23e8c0c1bb12d1d3f09f47cd43c92",
    "8af6c454a4ed7c39ab127a6d347c631a91475a4de51f31882471ce5df5d3dd5a",
    "b163ec4be2b588c4154f128b185a9021778773e6a319a79fa170be4f6c8fcb36",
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
