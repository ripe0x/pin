// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";

/// @notice The two worked examples from issue #448, and a third covering
///         recipient mints, burns and a moving public price, checked to the wei.
///         Every expected number comes from the independent reference model
///         in `reference/tbd_model.py` (integer wei, no shared code).
contract TBDFixturesTest is TBDBase {
    struct Expect {
        uint256 claim0;
        uint256 claim73;
        uint256 exit3;
        uint256 heldAfterRemint;
        uint256 valueAt200;
        uint256 claim200;
        uint256 exit7;
        uint256 valueAtPublicOpen;
        uint256 valueAt258;
        uint256 exit9;
        uint256 valueInGrace;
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
            valueAtPublicOpen: 9000000000000000,
            valueAt258: 8794520547945206,
            exit9: 8465753424657535,
            valueInGrace: 7684931506849316,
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
            valueAtPublicOpen: 8550000000000000,
            valueAt258: 8354794520547946,
            exit9: 8042465753424658,
            valueInGrace: 7300684931506850,
            claimEnd: 717160273972602746,
            artistEnd: 2924807534246575342,
            feeTotal: 91500000000000000,
            publicFee: 3600000000000000
        });
        _run(300, e);
    }

    function _run(uint16 feeBps, Expect memory e) internal {
        TBD p = _deploy(_terms(feeBps));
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

        // day 255.5: public sale opens at 0.12
        vm.warp(t0 + 22075200);
        vm.prank(artist);
        p.openPublic(0.12 ether);
        assertEq(p.exitValue(), e.valueAtPublicOpen, "exit value when the public sale opens");
        assertEq(p.streamEnd(), t0 + STREAM, "the stream is untouched");
        assertEq(p.openSpots(), 0, "remint closed");

        // day 258: 5 public mints
        vm.warp(t0 + 258 days);
        address buyer = makeAddr("buyer");
        assertEq(_mintPublic(p, buyer, 5), 14, "first public id");
        assertEq(p.exitValue(), e.valueAt258, "exit value day 258");

        // day 262: #9 exits, on the same curve
        vm.warp(t0 + 262 days);
        assertEq(_exit(p, 9), e.exit9, "exit #9");

        // day 269.5: the artist marks the work complete. exits stay open
        // three more days on the same curve
        vm.warp(t0 + 23284800);
        vm.prank(artist);
        p.complete();
        assertEq(p.streamEnd(), t0 + 23284800 + 3 days, "the stream ends three days on");
        assertEq(uint8(p.state()), uint8(ITBD.State.Streaming));
        vm.warp(t0 + 23284800 + 2 days);
        assertEq(p.exitValue(), e.valueInGrace, "exit value two days into the grace");
        vm.warp(t0 + 23284800 + 3 days - 1);
        assertGt(p.exitValue(), 0, "open to the last second");

        // day 272.5: exits end and everything left is the artist's
        vm.warp(t0 + 23284800 + 3 days);
        assertEq(p.exitValue(), 0, "exits closed");
        assertEq(uint8(p.state()), uint8(ITBD.State.Ended));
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

    /// @dev Fixture C: fee 3%, the same terms. Everything added after the
    ///      issue, in one run: copies bought for someone else, burns through
    ///      the draft ERC-8060 path that pay and that do not, and a public
    ///      price that moves up, down and back. Numbers from `run_c` in
    ///      `reference/gen_fixtures.py`.
    function test_fixtureC_recipientsBurnsAndAMovingPrice() public {
        TBD p = _deploy(_terms(300));
        address payer = makeAddr("payer");
        address friend = makeAddr("friend");
        address buyer = makeAddr("buyer");
        vm.deal(payer, 10 ether);

        // 12 early copies, all bought by one payer for one friend
        vm.prank(payer);
        p.mintTo{value: 12 * PRICE}(12, friend);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256 t0 = block.timestamp;
        assertEq(p.claim(), 240000000000000000, "claim at finalize");

        // day 100: #4 burned through the value interface, while it has value
        vm.warp(t0 + 100 days);
        assertEq(p.valueOf(4), 20691780821917809, "value day 100");
        vm.prank(friend);
        p.burn(4);
        assertEq(friend.balance, 20691780821917809, "burn #4 paid");

        // day 120: the spot is refilled, again for the friend
        vm.warp(t0 + 120 days);
        vm.prank(payer);
        assertEq(p.remintTo{value: PRICE}(friend), 13, "remint id");
        assertEq(p.exitValue(), 19130136986301370, "value day 120");
        assertEq(p.held(), 369808219178082191, "held after remint");

        // day 150: public sale at 0.12, 4 copies
        vm.warp(t0 + 150 days);
        vm.prank(artist);
        p.openPublic(0.12 ether);
        assertEq(p.publicFeePerToken(), 3600000000000000);
        assertEq(_mintPublic(p, buyer, 4), 14);

        // day 160: price up to 0.25, 3 copies
        vm.warp(t0 + 160 days);
        vm.prank(artist);
        p.setPublicPrice(0.25 ether);
        assertEq(p.publicFeePerToken(), 7500000000000000);
        _mintPublic(p, buyer, 3);

        // day 170: a public copy is burned. it pays nothing
        vm.warp(t0 + 170 days);
        uint256 buyerBefore = buyer.balance;
        vm.prank(buyer);
        p.burn(15);
        assertEq(buyer.balance, buyerBefore, "a public copy burns for nothing");

        // day 180: price down to the floor, 2 copies bought for the friend
        vm.warp(t0 + 180 days);
        vm.prank(artist);
        p.setPublicPrice(FLOOR);
        assertEq(p.publicFeePerToken(), 3000000000000000);
        vm.prank(payer);
        assertEq(p.mintPublicTo{value: 2 * FLOOR}(2, friend), 21);
        assertEq(p.publicProceeds(), 1387100000000000000, "proceeds, each copy at its own price");

        // day 210: #1 burned while the stream runs
        vm.warp(t0 + 210 days);
        uint256 friendBefore = friend.balance;
        vm.prank(friend);
        p.burn(1);
        assertEq(friend.balance - friendBefore, 12102739726027398, "burn #1 paid");

        // day 214: the artist marks the work complete
        vm.warp(t0 + 214 days);
        vm.prank(artist);
        p.complete();

        // day 216: #3 burned inside the grace. it still pays, on the curve
        vm.warp(t0 + 216 days);
        friendBefore = friend.balance;
        vm.prank(friend);
        p.burn(3);
        assertEq(friend.balance - friendBefore, 11634246575342466, "burn #3 paid inside the grace");

        // day 217: the grace is over
        vm.warp(t0 + 217 days);
        assertEq(p.exitValue(), 0);
        assertEq(p.claim(), 1733171232876712327, "claim at end");
        assertEq(p.held(), 0, "escrow empty");

        // day 220: #2 burned for nothing, which frees a spot under the cap
        vm.warp(t0 + 220 days);
        friendBefore = friend.balance;
        vm.prank(friend);
        p.burn(2);
        assertEq(friend.balance, friendBefore, "an early copy burns for nothing after the end");
        assertEq(p.publicCapacity(), 13, "public capacity");

        // the rest sells at 0.11
        vm.prank(artist);
        p.setPublicPrice(0.11 ether);
        assertEq(p.publicFeePerToken(), 3300000000000000);
        _mintPublic(p, buyer, 13);
        vm.warp(t0 + 230 days);
        p.claim();

        // closing balances
        assertEq(payout.balance, 3360271232876712327, "artist total");
        assertEq(p.feeOwed(), 105300000000000000, "fee total");
        p.claimFee();
        assertEq(feeTo.balance, 105300000000000000);
        assertEq(address(p).balance, 0, "nothing stranded");
        assertEq(p.liveEarly(), 9);
        assertEq(p.livePublic(), 21);
        assertEq(p.totalSupply(), 30);
        assertEq(p.balanceOf(payer), 0, "the payer never held a copy");
        assertEq(p.mintedBy(payer), 0);
        assertEq(p.mintedBy(friend), 15, "12 early, 1 remint, 2 public");

        // all money: 13 early payments and 22 public ones, to the wei
        uint256 holdersOut = 44428767123287673;
        assertEq(13 * PRICE, 650000000000000000);
        assertEq(
            650000000000000000 + 2860000000000000000, payout.balance + feeTo.balance + holdersOut, "all money conserved"
        );
    }
}
