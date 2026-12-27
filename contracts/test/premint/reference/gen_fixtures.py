"""Print the exact wei values asserted in PremintFixtures.t.sol.

    python3 -I contracts/test/premint/reference/gen_fixtures.py

Both fixtures share the issue #448 terms: early price 0.05, floor 0.10,
minimum 10, early limit 20, cap 30, stream 365 days, advance 40%, notice 14
days, 12 early mints. Fixture A has no fee, fixture B a 3% fee. Times are
seconds after finalize.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from premint_model import DAY, Premint  # noqa: E402

YEAR = 365 * DAY
HALF = 15768000  # day 182.5
LAST_CALL = 22075200  # day 255.5
NOTICE_END = 23284800  # day 269.5


def run(name, fee_bps):
    m = Premint(5 * 10**16, 4000, fee_bps, YEAR, 20, 30, 10, 10**17, 14 * DAY)
    m.mint(12)
    m.finalize(0)
    out = {}
    out["claim0"] = m.claim(0)
    out["claim73"] = m.claim(73 * DAY)
    out["exit3"] = m.exit(3, HALF)
    m.remint(200 * DAY)
    out["heldAfterRemint"] = m.held
    out["valueAt200"] = m.value_of(200 * DAY)
    out["claim200"] = m.claim(200 * DAY)
    out["exit7"] = m.exit(7, 219 * DAY)
    m.open_public(12 * 10**16)
    m.last_call(LAST_CALL)
    out["valueAtLastCall"] = m.value_of(LAST_CALL)
    m.public_mint(5)
    out["valueAt258"] = m.value_of(258 * DAY)
    out["exit9"] = m.exit(9, 262 * DAY)
    out["claimEnd"] = m.claim(NOTICE_END)
    m.public_mint(m.public_capacity())
    m.claim(300 * DAY)
    out["artistEnd"] = m.artist
    out["feeTotal"] = m.feeOut
    out["publicFee"] = m.pfee
    print(f"fixture {name}: fee {m.fee}, locked {m.L}")
    for key, value in out.items():
        print(f"    {key}: {value},")


if __name__ == "__main__":
    run("A", 0)
    run("B", 300)
