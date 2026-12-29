"""Print the exact wei values asserted in TBDFixtures.t.sol.

    python3 -I contracts/test/tbd/reference/gen_fixtures.py

Every fixture shares the issue #448 terms: early price 0.05, floor 0.10,
minimum 10, early limit 20, cap 30, stream 365 days, advance 40%, 12 early
mints. Fixture A has no fee, fixtures B and C a 3% fee.
Fixture C adds what came after the issue: burns through the draft ERC-8060
path, paid and unpaid, one of them inside the grace after the artist
completes, and a public price that moves. Times are seconds
after finalize.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tbd_model import DAY, GRACE, TBD  # noqa: E402

YEAR = 365 * DAY
HALF = 15768000  # day 182.5
PUBLIC_OPEN = 22075200  # day 255.5
COMPLETE = 23284800  # day 269.5


def run(name, fee_bps):
    m = TBD(5 * 10**16, 4000, fee_bps, YEAR, 20, 30, 10, 10**17)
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
    out["valueAtPublicOpen"] = m.value_of(PUBLIC_OPEN)
    m.public_mint(5)
    out["valueAt258"] = m.value_of(258 * DAY)
    out["exit9"] = m.exit(9, 262 * DAY)
    m.complete(COMPLETE)
    out["valueInGrace"] = m.value_of(COMPLETE + 2 * DAY)
    assert m.value_of(COMPLETE + GRACE - 1) > 0 and m.value_of(COMPLETE + GRACE) == 0
    out["claimEnd"] = m.claim(COMPLETE + GRACE)
    m.public_mint(m.public_capacity())
    m.claim(300 * DAY)
    out["artistEnd"] = m.artist
    out["feeTotal"] = m.feeOut
    out["publicFee"] = m.pfee
    print(f"fixture {name}: fee {m.fee}, locked {m.L}")
    for key, value in out.items():
        print(f"    {key}: {value},")


def run_c():
    m = TBD(5 * 10**16, 4000, 300, YEAR, 20, 30, 10, 10**17)
    m.mint(12)
    m.finalize(0)
    out = {}
    out["claim0"] = m.claim(0)
    out["burn4"] = m.burn(4, 100 * DAY)
    assert m.remint(120 * DAY) == 13
    out["valueAt120"] = m.value_of(120 * DAY)
    out["heldAfterRemint"] = m.held
    m.open_public(12 * 10**16)
    out["feeAt012"] = m.pfee
    m.public_mint(4)  # ids 14..17
    m.set_public_price(25 * 10**16)
    out["feeAt025"] = m.pfee
    m.public_mint(3)  # ids 18..20
    assert m.burn(15, 170 * DAY) == 0
    m.set_public_price(10**17)
    out["feeAtFloor"] = m.pfee
    m.public_mint(2)  # ids 21, 22
    out["proceedsAt180"] = m.public_bal
    out["burn1"] = m.burn(1, 210 * DAY)
    m.complete(214 * DAY)
    out["burn3InGrace"] = m.burn(3, 216 * DAY)
    out["claimEnd"] = m.claim(217 * DAY)
    assert m.burn(2, 220 * DAY) == 0
    out["capacity"] = m.public_capacity()
    m.set_public_price(11 * 10**16)
    out["feeAt011"] = m.pfee
    m.public_mint(m.public_capacity())
    m.claim(230 * DAY)
    out["artistEnd"] = m.artist
    out["feeTotal"] = m.feeOut
    out["holdersOut"] = m.holdersOut
    out["publicIn"] = m.public_in
    out["earlyIn"] = m.early_in
    assert m.held == 0 and m.public_bal == 0
    assert m.early_in + m.public_in == m.artist + m.feeOut + m.holdersOut
    print(f"fixture C: fee {m.fee}, locked {m.L}, live {len(m.early)} early {len(m.public)} public")
    for key, value in out.items():
        print(f"    {key}: {value},")


if __name__ == "__main__":
    run("A", 0)
    run("B", 300)
    run_c()
