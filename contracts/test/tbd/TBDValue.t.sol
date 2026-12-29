// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IERC721Errors} from "openzeppelin-contracts/contracts/interfaces/draft-IERC6093.sol";

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {IERC721Value} from "../../src/tbd/interfaces/IERC721Value.sol";
import {TBDBase} from "./TBDBase.sol";
import {RejectingReceiver} from "./mocks/TBDMocks.sol";

/// @notice Draft ERC-8060 on TBD: `valueOf` and the holder only `burn`.
///         `burn` pays exactly `valueOf`, whatever state the project is in,
///         and destroys a copy worth nothing without moving ETH.
contract TBDValueTest is TBDBase {
    TBD internal p;
    address internal buyer = makeAddr("buyer");

    function setUp() public {
        p = _deploy(_terms(300));
    }

    function _missing(uint256 id) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, id);
    }

    // ── the interface ───────────────────────────────────────────────────────

    function test_interface_idIsTheDraftsAndIsAdvertised() public view {
        assertEq(type(IERC721Value).interfaceId, bytes4(0x88495fe7));
        assertEq(IERC721Value.valueOf.selector ^ IERC721Value.burn.selector, bytes4(0x88495fe7));
        assertTrue(p.supportsInterface(0x88495fe7));
        assertTrue(p.supportsInterface(0x01ffc9a7), "ERC165");
        assertTrue(p.supportsInterface(0x80ac58cd), "ERC721");
        assertTrue(p.supportsInterface(0x2a55205a), "ERC2981");
        assertFalse(p.supportsInterface(0xffffffff));
        assertFalse(p.supportsInterface(0x88495fe6), "one bit off is not the interface");
    }

    function test_interface_usableThroughTheInterfaceType() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 10 days);
        IERC721Value token = IERC721Value(address(p));
        uint256 value = token.valueOf(1);
        assertEq(value, p.exitValue());
        vm.prank(_holder(1));
        token.burn(1);
        assertEq(_holder(1).balance, value);
    }

    // ── who and when ────────────────────────────────────────────────────────

    function test_burn_refusesUntilTheRaiseIsSettled() public {
        _mintEach(p, 12);
        assertEq(p.valueOf(1), 0, "nothing is redeemable during the raise");
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NotFinalized.selector);
        p.burn(1);

        // Closed, but nobody has finalized yet.
        vm.warp(uint256(p.windowEnd()) + 1);
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NotFinalized.selector);
        p.burn(1);

        assertEq(p.ownerOf(1), _holder(1));
        assertEq(p.liveEarly(), 12);
        assertEq(p.held(), 12 * PRICE, "a copy burned now would have left its price behind");
    }

    function test_burn_onlyTheHolder() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 10 days);

        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.burn(1);

        // Approval is not ownership. An operator must take the copy first.
        vm.prank(_holder(1));
        p.approve(stranger, 1);
        vm.prank(_holder(2));
        p.setApprovalForAll(stranger, true);
        vm.startPrank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.burn(1);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.burn(2);
        p.transferFrom(_holder(1), stranger, 1);
        uint256 value = p.valueOf(1);
        p.burn(1);
        vm.stopPrank();
        assertEq(stranger.balance, value);

        vm.expectRevert(_missing(1));
        p.burn(1);
        vm.expectRevert(_missing(99));
        p.burn(99);
    }

    function test_burn_missingTokenRevertsBeforeAnythingElse() public {
        // Even during the raise, a missing id reports as missing.
        vm.expectRevert(_missing(1));
        p.burn(1);
        vm.expectRevert(_missing(1));
        p.valueOf(1);
    }

    // ── what it pays ────────────────────────────────────────────────────────

    function test_burn_whileStreamingIsAnExit() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 100 days);
        uint256 value = p.valueOf(1);
        assertEq(value, p.exitValue());
        assertGt(value, 0);
        uint256 heldBefore = p.held();

        vm.expectEmit();
        emit ITBD.Exited(1, _holder(1), value);
        vm.prank(_holder(1));
        p.burn(1);

        assertEq(_holder(1).balance, value, "paid exactly valueOf");
        assertEq(p.held(), heldBefore - value);
        assertEq(p.liveEarly(), 11);
        assertEq(p.openSpots(), 1, "the spot returns to the pool, as with exit");
        vm.expectRevert(_missing(1));
        p.ownerOf(1);

        // The strict form pays the same at the same moment.
        assertEq(_exit(p, 2), value);
    }

    function test_burn_afterAFailedRaiseIsARefund() public {
        _mintEach(p, 9);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertTrue(p.failed());
        assertEq(p.valueOf(1), PRICE);

        vm.expectEmit();
        emit ITBD.Refunded(1, _holder(1), PRICE);
        vm.prank(_holder(1));
        p.burn(1);
        assertEq(_holder(1).balance, PRICE);
        assertEq(p.held(), 8 * PRICE);
        assertEq(p.liveEarly(), 8);

        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.burn(2);
        // Long after, the full price is still there.
        vm.warp(block.timestamp + 3650 days);
        assertEq(p.valueOf(2), PRICE);
        vm.prank(_holder(2));
        p.burn(2);
        assertEq(_holder(2).balance, PRICE);
    }

    function test_burn_anEarlyCopyOnceExitsCloseIsDestroyedForNothing() public {
        _fund(p, 12);
        p.claim();
        _endStream(p);
        assertEq(p.valueOf(1), 0);
        uint256 heldBefore = p.held();
        uint256 claimableBefore = p.claimable();

        // The strict form refuses to burn for nothing.
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NothingToExit.selector);
        p.exit(1);

        vm.expectEmit();
        emit ITBD.Burned(1, _holder(1));
        vm.prank(_holder(1));
        p.burn(1);

        assertEq(_holder(1).balance, 0, "no ETH moved");
        assertEq(p.held(), heldBefore, "escrow untouched");
        assertEq(p.claimable(), claimableBefore, "the artist is owed the same");
        assertEq(p.liveEarly(), 11);
        assertEq(p.totalSupply(), 11);
        assertEq(p.openSpots(), 0, "remint stays closed after the stream");
        vm.expectRevert(_missing(1));
        p.ownerOf(1);
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed());
    }

    function test_burn_aPublicCopyIsDestroyedForNothingAndFreesItsSpot() public {
        uint256 t0 = _fund(p, 12);
        vm.prank(artist);
        p.openPublic(FLOOR);
        _mintPublic(p, buyer, 3); // ids 13..15
        vm.warp(t0 + 50 days);

        assertEq(p.valueOf(13), 0, "a public copy has no exit");
        assertGt(p.valueOf(1), 0, "while early copies still do");
        uint256 heldBefore = p.held();
        uint256 proceedsBefore = p.publicProceeds();
        uint256 feeBefore = p.feeOwed();
        uint256 valueBefore = p.exitValue();
        assertEq(p.publicCapacity(), 15);

        vm.expectEmit();
        emit ITBD.Burned(13, buyer);
        vm.prank(buyer);
        p.burn(13);

        assertEq(buyer.balance, 0, "no ETH moved");
        assertEq(p.livePublic(), 2);
        assertEq(p.liveEarly(), 12, "early copies are not touched");
        assertEq(p.held(), heldBefore);
        assertEq(p.publicProceeds(), proceedsBefore);
        assertEq(p.feeOwed(), feeBefore);
        assertEq(p.exitValue(), valueBefore);
        assertEq(p.publicCapacity(), 16, "the cap counts live copies");
        assertEq(p.openSpots(), 0, "a burned public copy is not an early spot");

        // The early copy beside it still burns for its full value.
        vm.prank(_holder(1));
        p.burn(1);
        assertEq(_holder(1).balance, valueBefore);
        assertEq(p.liveEarly(), 11);
        assertEq(p.livePublic(), 2);
    }

    function test_burn_lastSecondPaysThenNothing() public {
        _fund(p, 12);
        vm.warp(uint256(p.streamEnd()) - 1);
        uint256 last = p.valueOf(1);
        assertGt(last, 0);
        vm.prank(_holder(1));
        p.burn(1);
        assertEq(_holder(1).balance, last);

        vm.warp(uint256(p.streamEnd()));
        assertEq(p.valueOf(2), 0);
        vm.expectEmit();
        emit ITBD.Burned(2, _holder(2));
        vm.prank(_holder(2));
        p.burn(2);
        assertEq(_holder(2).balance, 0);
        assertEq(p.liveEarly(), 10);
    }

    function test_burn_paysThroughTheGraceThenNothing() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 100 days);
        uint256 value = p.valueOf(1);
        assertGt(value, 0);
        vm.prank(_holder(1));
        p.burn(1);
        assertEq(_holder(1).balance, value);

        // Same block: the artist marks the work complete. Burns still pay
        // through the grace, on the same curve.
        vm.prank(artist);
        p.complete();
        assertEq(p.valueOf(2), value, "the call changes no value");
        vm.warp(t0 + 100 days + GRACE - 1);
        uint256 late = p.valueOf(2);
        assertGt(late, 0);
        assertLt(late, value);
        vm.prank(_holder(2));
        p.burn(2);
        assertEq(_holder(2).balance, late);

        vm.warp(t0 + 100 days + GRACE);
        assertEq(p.valueOf(3), 0, "worth nothing once the grace is over");
        assertEq(p.openSpots(), 0);
        vm.expectEmit();
        emit ITBD.Burned(3, _holder(3));
        vm.prank(_holder(3));
        p.burn(3);
        assertEq(_holder(3).balance, 0);
    }

    function test_burn_reachesAReceiverThatRejectsEth() public {
        RejectingReceiver r = new RejectingReceiver();
        _mintEach(p, 11);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        p.mintTo{value: PRICE}(1, address(r)); // id 12
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256 value = p.valueOf(12);
        vm.prank(address(r));
        p.burn(12);
        assertEq(address(r).balance, value);
    }

    function test_valueOf_isWhatBurnPaysInEveryState() public {
        // raise
        _mintEach(p, 12);
        assertEq(p.valueOf(5), 0);
        // funded, stream start
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertEq(p.valueOf(5), p.lockedPerToken());
        // half way
        vm.warp(block.timestamp + STREAM / 2);
        assertEq(p.valueOf(5), p.lockedPerToken() / 2);
        // public sale open: early ids keep their value, public ids have none
        vm.prank(artist);
        p.openPublic(FLOOR);
        _mintPublic(p, buyer, 1);
        assertEq(p.valueOf(5), p.lockedPerToken() / 2);
        assertEq(p.valueOf(13), 0);
        // ended
        _endStream(p);
        assertEq(p.valueOf(5), 0);
        assertEq(p.valueOf(13), 0);
    }

    function testFuzz_burnPaysExactlyValueOf(uint256 dt, uint256 pick, bool openSale) public {
        uint256 t0 = _fund(p, 12);
        if (openSale) {
            vm.prank(artist);
            p.openPublic(FLOOR);
            _mintPublic(p, buyer, 6); // ids 13..18
        }
        dt = bound(dt, 0, 2 * uint256(STREAM));
        vm.warp(t0 + dt);
        uint256 id = bound(pick, 1, openSale ? 18 : 12);
        address holder = p.ownerOf(id);
        bool early = p.isEarly(id);

        uint256 value = p.valueOf(id);
        assertEq(value, early ? p.exitValue() : 0);
        uint256 before = holder.balance;
        uint256 heldBefore = p.held();
        uint256 liveEarly = p.liveEarly();
        uint256 livePublic = p.livePublic();

        vm.prank(holder);
        p.burn(id);

        assertEq(holder.balance - before, value, "burn pays exactly valueOf");
        assertEq(p.held(), heldBefore - value, "and takes exactly that from escrow");
        assertEq(p.liveEarly(), early ? liveEarly - 1 : liveEarly);
        assertEq(p.livePublic(), early ? livePublic : livePublic - 1);
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed(), "balance == ledgers");
        assertGe(p.held(), p.liveEarly() * p.exitValue(), "every other holder is still covered");
        vm.expectRevert(_missing(id));
        p.valueOf(id);
    }

    /// @dev Burning for nothing never changes what anyone else is owed.
    function testFuzz_zeroValueBurnsChangeNoBalance(uint8 earlyBurns, uint8 publicBurns) public {
        _fund(p, 12);
        vm.prank(artist);
        p.openPublic(FLOOR);
        _mintPublic(p, buyer, 10); // ids 13..22
        _endStream(p);
        earlyBurns = uint8(bound(earlyBurns, 0, 12));
        publicBurns = uint8(bound(publicBurns, 0, 10));
        uint256 claimableBefore = p.claimable();
        uint256 feeBefore = p.feeOwed();
        uint256 balanceBefore = address(p).balance;

        for (uint256 id = 1; id <= earlyBurns; id++) {
            vm.prank(_holder(id));
            p.burn(id);
        }
        vm.startPrank(buyer);
        for (uint256 id = 13; id < 13 + uint256(publicBurns); id++) {
            p.burn(id);
        }
        vm.stopPrank();

        assertEq(p.claimable(), claimableBefore);
        assertEq(p.feeOwed(), feeBefore);
        assertEq(address(p).balance, balanceBefore);
        assertEq(p.liveEarly(), 12 - earlyBurns);
        assertEq(p.livePublic(), 10 - publicBurns);
        assertEq(p.publicCapacity(), 8 + uint256(earlyBurns) + publicBurns);
        p.claim();
        p.claimFee();
        assertEq(address(p).balance, 0, "nothing stranded");
    }
}
