// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Premint} from "../../src/premint/Premint.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";

/// @notice The two worked examples from issue #448, checked to the wei.
///         Every expected number comes from the independent reference model
///         in `reference/premint_model.py` (integer wei, no shared code).
contract PremintFixturesTest is PremintBase {
    struct Expect {
        uint256 claim0;
        uint256 claim73;
        uint256 exit3;
        uint256 heldAfterRemint;
        uint256 valueAt200;
        uint256 claim200;
        uint256 exit7;
        uint256 valueAtLastCall;
        uint256 valueAt258;
        uint256 exit9;
        uint256 claimEnd;
        uint256 artistEnd;
        uint256 feeTotal;
        uint256 publicFee;
    }

    /// @dev Fixture A: fee 0. advance 0.02, locked 0.03.
    function test_fixtureA_feeZero() public {
        Expect memory e = Expect({
            claim0: 240000000000000000,
            claim73: 72000000000000000,
            exit3: 15000000000000000,
            heldAfterRemint: 323000000000000000,
            valueAt200: 13561643835616439,
            claim200: 160260273972602732,
            exit7: 12000000000000000,
            valueAtLastCall: 9000000000000000,
            valueAt258: 8794520547945206,
            exit9: 8465753424657535,
            claimEnd: 742273972602739733,
            artistEnd: 3014534246575342465,
            feeTotal: 0,
            publicFee: 0
        });
        _run(0, e);
    }

    /// @dev Fixture B: fee 3%. advance 0.02, fee 0.0015, locked 0.0285.
    ///      Reproduces the numbers in the original issue's worked example.
    function test_fixtureB_feeThreePercent() public {
        Expect memory e = Expect({
            claim0: 240000000000000000,
            claim73: 68400000000000000,
            exit3: 14250000000000000,
            heldAfterRemint: 307850000000000000,
            valueAt200: 12883561643835617,
            claim200: 153247260273972596,
            exit7: 11400000000000000,
            valueAtLastCall: 8550000000000000,
            valueAt258: 8354794520547946,
            exit9: 8042465753424658,
            claimEnd: 717160273972602746,
            artistEnd: 2924807534246575342,
            feeTotal: 91500000000000000,
            publicFee: 3600000000000000
        });
        _run(300, e);
    }

    function _run(uint16 feeBps, Expect memory e) internal {
        Premint p = _deploy(_terms(feeBps));
        uint256 fee = p.feePerToken();
        uint256 t0 = _fund(p, 12);

        // finalize: 12 early copies, fee booked, nothing pushed
        assertEq(p.held(), 12 * (PRICE - fee), "held at finalize");
        assertEq(p.feeOwed(), 12 * fee, "fee at finalize");
        assertEq(payout.balance, 0, "nothing pushed at finalize");
        assertEq(p.exitValue(), p.lockedPerToken(), "exit value at finalize");

        // the advance is claimable at once
        assertEq(p.claim(), e.claim0, "claim at finalize");
        assertEq(p.held(), 12 * p.lockedPerToken(), "held after advance");

        vm.warp(t0 + 73 days);
        assertEq(p.claim(), e.claim73, "claim day 73");

        // day 182.5: #3 exits
        vm.warp(t0 + 15768000);
        address h3 = p.ownerOf(3);
        uint256 before3 = h3.balance;
        assertEq(_exit(p, 3), e.exit3, "exit #3");
        assertEq(h3.balance - before3, e.exit3, "exit #3 paid");
        assertEq(p.liveEarly(), 11);
        assertEq(p.openSpots(), 1);

        // day 200: remint fills the spot with a new id
        vm.warp(t0 + 200 days);
        address late = makeAddr("late");
        assertEq(_remint(p, late), 13, "remint id");
        assertEq(p.held(), e.heldAfterRemint, "held after remint");
        assertEq(p.exitValue(), e.valueAt200, "exit value day 200");
        assertEq(p.valueOf(13), e.valueAt200, "reminted copy matches every other");
        assertEq(p.valueOf(1), e.valueAt200);
        assertEq(p.liveEarly(), 12);
        assertEq(p.openSpots(), 0);
        assertEq(p.claim(), e.claim200, "claim day 200");

        // day 219: #7 exits
        vm.warp(t0 + 219 days);
        assertEq(_exit(p, 7), e.exit7, "exit #7");

        // day 255.5: public sale opens at 0.12, last call starts the 14 day notice
        vm.warp(t0 + 22075200);
        vm.startPrank(artist);
        p.openPublic(0.12 ether);
        p.lastCall();
        vm.stopPrank();
        assertEq(p.exitValue(), e.valueAtLastCall, "exit value at last call");
        assertEq(p.streamEnd(), t0 + 22075200 + NOTICE, "notice end");
        assertEq(p.openSpots(), 0, "remint closed");

        // day 258: 5 public mints
        vm.warp(t0 + 258 days);
        address buyer = makeAddr("buyer");
        assertEq(_mintPublic(p, buyer, 5), 14, "first public id");
        assertEq(p.exitValue(), e.valueAt258, "exit value day 258");

        // day 262: #9 exits inside the notice, on the same curve
        vm.warp(t0 + 262 days);
        assertEq(_exit(p, 9), e.exit9, "exit #9");

        // day 269.5: notice over. everything left is the artist's
        vm.warp(t0 + 23284800);
        assertEq(p.exitValue(), 0, "exits closed");
        assertEq(uint8(p.state()), uint8(IPremint.State.Ended));
        assertEq(p.claim(), e.claimEnd, "claim at end");
        assertEq(p.held(), 0, "escrow empty");

        // day 300: the public sale takes the rest of the cap
        vm.warp(t0 + 300 days);
        assertEq(p.publicCapacity(), 15, "public capacity");
        _mintPublic(p, buyer, 15);
        assertEq(p.publicFeePerToken(), e.publicFee, "fee per public copy");
        assertEq(p.claim(), 15 * (0.12 ether - e.publicFee), "public proceeds after the fee");

        // closing balances
        assertEq(payout.balance, e.artistEnd, "artist total");
        assertEq(p.feeOwed(), e.feeTotal, "fee total");
        assertEq(p.liveEarly(), 10);
        assertEq(p.livePublic(), 20);
        assertEq(p.totalSupply(), 30);
        assertEq(p.nextId() - 1, 33, "highest id runs past the cap");
        if (e.feeTotal != 0) p.claimFee();
        assertEq(feeTo.balance, e.feeTotal);
        assertEq(address(p).balance, 0, "nothing stranded");

        // early money closes to the wei: 13 early payments in
        uint256 earlyIn = 13 * PRICE;
        uint256 holdersOut = e.exit3 + e.exit7 + e.exit9;
        uint256 artistEarly = e.artistEnd - 20 * (0.12 ether - e.publicFee);
        uint256 earlyFees = e.feeTotal - 20 * e.publicFee;
        assertEq(earlyIn, artistEarly + earlyFees + holdersOut, "early money conserved");
        // and all money: 13 early payments and 20 public ones
        assertEq(earlyIn + 20 * 0.12 ether, e.artistEnd + e.feeTotal + holdersOut, "all money conserved");
    }
}
