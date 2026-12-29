// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";

/// @notice The public price after the sale opens: the artist can move it
///         up or down, never below the floor, and nobody ever pays a price
///         they did not send.
contract TBDPublicPriceTest is TBDBase {
    TBD internal p;
    address internal buyer = makeAddr("buyer");
    uint256 internal t0;

    function setUp() public {
        p = _deploy(_terms(300));
        t0 = _fund(p, 12);
    }

    function _open(uint256 price) internal {
        vm.prank(artist);
        p.openPublic(price);
    }

    function _set(uint256 price) internal {
        vm.prank(artist);
        p.setPublicPrice(price);
    }

    function test_setPublicPrice_onlyTheArtist() public {
        _open(0.12 ether);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.setPublicPrice(0.2 ether);
        vm.prank(payout);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.setPublicPrice(0.2 ether);
        vm.prank(feeTo);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.setPublicPrice(0.2 ether);
        assertEq(p.publicPrice(), 0.12 ether);
    }

    function test_setPublicPrice_onlyWhileTheSaleIsOpen() public {
        vm.prank(artist);
        vm.expectRevert(ITBD.PublicNotOpen.selector);
        p.setPublicPrice(FLOOR);
        assertEq(p.publicPrice(), 0);
        assertEq(p.publicFeePerToken(), 0);

        // It cannot stand in for opening the sale: remint stays open.
        assertFalse(p.publicOpen());
        _exit(p, 1);
        assertEq(p.openSpots(), 1);

        // Nor during a raise, nor after a failed one.
        TBD q = _deploy(_terms(300));
        _mintEach(q, 3);
        vm.prank(artist);
        vm.expectRevert(ITBD.PublicNotOpen.selector);
        q.setPublicPrice(FLOOR);
        vm.warp(uint256(q.windowEnd()) + 1);
        q.finalize();
        vm.prank(artist);
        vm.expectRevert(ITBD.PublicNotOpen.selector);
        q.setPublicPrice(FLOOR);
    }

    function test_setPublicPrice_neverBelowTheFloor() public {
        _open(0.12 ether);
        vm.startPrank(artist);
        vm.expectRevert(ITBD.BelowFloor.selector);
        p.setPublicPrice(FLOOR - 1);
        vm.expectRevert(ITBD.BelowFloor.selector);
        p.setPublicPrice(0);
        vm.expectRevert(ITBD.BelowFloor.selector);
        p.setPublicPrice(PRICE);
        vm.stopPrank();
        assertEq(p.publicPrice(), 0.12 ether, "a refused change leaves the price alone");
        assertEq(p.publicFeePerToken(), 0.0036 ether);

        _set(FLOOR);
        assertEq(p.publicPrice(), FLOOR, "exactly the floor is allowed");
    }

    function test_setPublicPrice_movesUpAndDownAndTheFeeFollows() public {
        _open(0.12 ether);
        assertEq(p.publicFeePerToken(), 0.0036 ether);

        vm.expectEmit();
        emit ITBD.PublicPriceSet(0.25 ether);
        _set(0.25 ether);
        assertEq(p.publicPrice(), 0.25 ether);
        assertEq(p.publicFeePerToken(), 0.0075 ether, "3% of the new price");

        vm.expectEmit();
        emit ITBD.PublicPriceSet(FLOOR);
        _set(FLOOR);
        assertEq(p.publicPrice(), FLOOR);
        assertEq(p.publicFeePerToken(), 0.003 ether);

        // Setting the same price again is allowed and changes nothing.
        _set(FLOOR);
        assertEq(p.publicPrice(), FLOOR);
        assertEq(p.feePerToken(), 0.0015 ether, "the early fee never moves");
    }

    function test_setPublicPrice_aBuyerNeverPaysAPriceTheyDidNotSend() public {
        _open(0.12 ether);
        vm.deal(buyer, 10 ether);

        // The buyer saw 0.12. The price goes up before their mint lands.
        _set(0.2 ether);
        vm.prank(buyer);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintPublic{value: 0.12 ether}(1);

        // It goes down instead. They are not left overpaying either.
        _set(FLOOR);
        vm.prank(buyer);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintPublic{value: 0.12 ether}(1);
        vm.prank(buyer);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintPublicTo{value: 0.12 ether}(1, stranger);

        assertEq(buyer.balance, 10 ether, "nothing was taken");
        assertEq(p.livePublic(), 0);
        vm.prank(buyer);
        p.mintPublic{value: FLOOR}(1);
        assertEq(p.ownerOf(13), buyer);
    }

    function test_setPublicPrice_eachCopyIsBookedAtThePriceItSoldAt() public {
        p.claim();
        p.claimFee();
        _open(0.12 ether);
        _mintPublic(p, buyer, 2);
        _set(0.3 ether);
        _mintPublic(p, buyer, 3);
        _set(FLOOR);
        _mintPublic(p, buyer, 1);

        uint256 fees = 2 * 0.0036 ether + 3 * 0.009 ether + 1 * 0.003 ether;
        uint256 taken = 2 * 0.12 ether + 3 * 0.3 ether + 1 * FLOOR;
        assertEq(p.feeOwed(), fees);
        assertEq(p.publicProceeds(), taken - fees);
        assertEq(p.livePublic(), 6);

        // A later change does not reprice what already sold.
        _set(1 ether);
        assertEq(p.feeOwed(), fees);
        assertEq(p.publicProceeds(), taken - fees);

        uint256 escrow = p.claimable() - p.publicProceeds();
        uint256 paidBefore = payout.balance;
        assertEq(p.claim(), escrow + taken - fees);
        assertEq(payout.balance - paidBefore, escrow + taken - fees);
        assertEq(p.claimFee(), fees);
        assertEq(address(p).balance, p.held());
    }

    function test_setPublicPrice_touchesNothingElse() public {
        vm.warp(t0 + 40 days);
        _open(0.12 ether);
        _mintPublic(p, buyer, 2);
        uint256 held = p.held();
        uint256 value = p.exitValue();
        uint256 claimable = p.claimable();
        uint256 feeOwed = p.feeOwed();
        uint64 end = p.streamEnd();

        _set(0.5 ether);

        assertEq(p.held(), held);
        assertEq(p.exitValue(), value);
        assertEq(p.claimable(), claimable);
        assertEq(p.feeOwed(), feeOwed);
        assertEq(p.streamEnd(), end);
        assertEq(p.firstPublicId(), 13, "early status is still by id");
        assertTrue(p.isEarly(12));
        assertFalse(p.isEarly(13));
        assertTrue(p.publicOpen());
        assertEq(p.minPublicPrice(), FLOOR, "the floor is a term and never moves");
        assertEq(p.openSpots(), 0, "remint stays closed");

        // The sale still opens only once.
        vm.prank(artist);
        vm.expectRevert(ITBD.PublicAlreadyOpen.selector);
        p.openPublic(0.5 ether);
    }

    function test_setPublicPrice_worksAfterTheArtistCompletesAndAfterTheStream() public {
        _open(0.12 ether);
        vm.warp(t0 + GUARANTEE);
        vm.prank(artist);
        p.complete();
        _set(0.15 ether);
        vm.warp(t0 + STREAM);
        _set(0.4 ether);
        _mintPublic(p, buyer, 1);
        assertEq(p.publicProceeds(), 0.4 ether - 0.012 ether);
    }

    function test_setPublicPrice_followsTheArtistRole() public {
        _open(0.12 ether);
        address next = makeAddr("next");
        vm.prank(artist);
        p.transferArtist(next);
        vm.prank(next);
        p.acceptArtist();
        vm.prank(artist);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.setPublicPrice(0.2 ether);
        vm.prank(next);
        p.setPublicPrice(0.2 ether);
        assertEq(p.publicPrice(), 0.2 ether);
    }

    function test_setPublicPrice_noFeeProjectBooksNoFeeAtAnyPrice() public {
        TBD q = _deploy(_terms(0));
        _fund(q, 12);
        vm.startPrank(artist);
        q.openPublic(0.12 ether);
        q.setPublicPrice(3 ether);
        vm.stopPrank();
        assertEq(q.publicFeePerToken(), 0);
        _mintPublic(q, buyer, 2);
        assertEq(q.feeOwed(), 0);
        assertEq(q.publicProceeds(), 6 ether);
    }

    function test_setPublicPrice_feeRoundsDownOnAnUglyPrice() public {
        ITBD.Terms memory t = _terms(250);
        t.earlyPrice = 10_001;
        t.minPublicPrice = 10_001;
        TBD q = _deploy(t);
        _fund(q, 12);
        vm.startPrank(artist);
        q.openPublic(10_001);
        assertEq(q.publicFeePerToken(), 250); // 250.025 rounds down
        q.setPublicPrice(10_039);
        assertEq(q.publicFeePerToken(), 250); // 250.975 rounds down
        q.setPublicPrice(10_040);
        assertEq(q.publicFeePerToken(), 251);
        vm.stopPrank();
    }

    function testFuzz_setPublicPrice(uint256 first, uint256 second, uint8 qty) public {
        first = bound(first, FLOOR, 1_000_000 ether);
        second = bound(second, 0, 1_000_000 ether);
        qty = uint8(bound(qty, 1, 18));
        _open(first);
        if (second < FLOOR) {
            vm.prank(artist);
            vm.expectRevert(ITBD.BelowFloor.selector);
            p.setPublicPrice(second);
            second = first;
        } else {
            _set(second);
        }
        assertEq(p.publicPrice(), second);
        assertEq(p.publicFeePerToken(), (second * 300) / 10_000);
        assertGe(p.publicPrice(), p.minPublicPrice());

        uint256 feeBefore = p.feeOwed();
        _mintPublic(p, buyer, qty);
        assertEq(p.feeOwed() - feeBefore, uint256(qty) * ((second * 300) / 10_000));
        assertEq(p.publicProceeds(), uint256(qty) * (second - (second * 300) / 10_000));
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed());
    }
}
