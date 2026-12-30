// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IERC721Errors} from "openzeppelin-contracts/contracts/interfaces/draft-IERC6093.sol";
import {IERC2981} from "openzeppelin-contracts/contracts/interfaces/IERC2981.sol";
import {IERC721} from "openzeppelin-contracts/contracts/token/ERC721/IERC721.sol";
import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";

import {Initializable} from "openzeppelin-contracts/contracts/proxy/utils/Initializable.sol";

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";
import {RejectingReceiver} from "./mocks/TBDMocks.sol";

contract TBDTest is TBDBase {
    TBD internal p;

    function setUp() public {
        p = _deploy(_terms(300));
    }

    // ── constructor ─────────────────────────────────────────────────────────

    function test_constructor_storesTerms() public view {
        assertEq(p.name(), "Future Work");
        assertEq(p.symbol(), "FUTURE");
        assertEq(p.artist(), artist);
        assertEq(p.owner(), artist);
        assertEq(p.payout(), payout);
        assertEq(p.feeRecipient(), feeTo);
        assertEq(p.earlyPrice(), PRICE);
        assertEq(p.advancePerToken(), 0.02 ether);
        assertEq(p.feePerToken(), 0.0015 ether);
        assertEq(p.lockedPerToken(), 0.0285 ether);
        assertEq(p.minPublicPrice(), FLOOR);
        assertEq(p.minCopies(), 10);
        assertEq(p.earlyLimit(), 20);
        assertEq(p.cap(), 30);
        assertEq(p.maxPerAddress(), 0);
        assertEq(p.scheduledStart(), 0);
        assertEq(p.windowLength(), WINDOW);
        assertEq(p.windowStart(), block.timestamp);
        assertEq(p.windowEnd(), block.timestamp + WINDOW);
        assertEq(p.streamLength(), STREAM);
        assertEq(p.advanceBps(), 4000);
        assertEq(p.feeBps(), 300);
        assertEq(p.royaltyBps(), 500);
        assertEq(p.nextId(), 1);
        assertEq(uint8(p.state()), uint8(ITBD.State.Open));
    }

    function test_initialize_payoutStartsAsTheArtist() public {
        TBD q = _deployInactive(_terms(300));
        assertEq(q.payout(), artist);
    }

    function test_constructor_futureWindowStartIsKept() public {
        ITBD.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 3 days);
        TBD q = _deploy(t);
        assertEq(q.windowStart(), block.timestamp + 3 days);
        assertEq(q.windowEnd(), block.timestamp + 3 days + WINDOW);
        assertEq(uint8(q.state()), uint8(ITBD.State.Pending));
    }

    function test_constructor_pastWindowStartClampsToNow() public {
        vm.warp(1_000_000);
        ITBD.Terms memory t = _terms(300);
        t.windowStart = 5;
        assertEq(_deploy(t).windowStart(), 1_000_000);
    }

    function test_constructor_perTokenPartsRoundDown() public {
        ITBD.Terms memory t = _terms(250);
        t.earlyPrice = 10_001;
        TBD q = _deploy(t);
        assertEq(q.advancePerToken(), 4000);
        assertEq(q.feePerToken(), 250);
        assertEq(q.lockedPerToken(), 5751);
    }

    function test_constructor_rejectsBadTerms() public {
        ITBD.Terms memory t = _terms(300);
        t.artist = address(0);
        TBD fresh = _clone();
        vm.expectRevert(ITBD.ZeroAddress.selector);
        fresh.initialize(t, address(0));

        t = _terms(300);
        t.earlyPrice = 0;
        _expectInvalid(t);

        t = _terms(300);
        t.minCopies = 0;
        _expectInvalid(t);

        t = _terms(300);
        t.windowLength = 0;
        _expectInvalid(t);

        t = _terms(300);
        t.streamLength = 0;
        _expectInvalid(t);

        t = _terms(300);
        t.royaltyBps = 5001;
        _expectInvalid(t);

        t = _terms(300);
        t.earlyPrice = uint256(type(uint128).max) + 1;
        t.minPublicPrice = t.earlyPrice;
        _expectInvalid(t);

        t = _terms(300);
        t.windowLength = 36_500 days + 1;
        _expectInvalid(t);

        t = _terms(300);
        t.streamLength = 36_500 days + 1;
        _expectInvalid(t);

        t = _terms(300);
        t.advanceBps = 9700; // 97% + 3% leaves nothing to stream
        _expectInvalid(t);

        t = _terms(300);
        t.feeRecipient = address(0);
        _expectInvalid(t);

        t = _terms(300);
        t.minCopies = 21; // above the early limit
        _expectInvalid(t);

        t = _terms(300);
        t.cap = 19; // below the early limit
        _expectInvalid(t);

        t = _terms(300);
        t.publicAllotment = 1; // capped mode takes no allotment
        _expectInvalid(t);

        t = _terms(300);
        t.earlyLimit = 0; // uncapped mode takes no cap
        _expectInvalid(t);

        t = _terms(300);
        t.earlyLimit = 0;
        t.cap = 0;
        t.publicAllotment = uint256(type(uint128).max) + 1; // could overflow the cap at finalize
        _expectInvalid(t);
    }

    function test_constructor_acceptsBoundaryTerms() public {
        ITBD.Terms memory t = _terms(300);
        t.advanceBps = 9699; // one bp left to stream
        t.royaltyBps = 5000;
        t.earlyPrice = type(uint128).max;
        t.minPublicPrice = type(uint128).max;
        t.windowLength = 36_500 days;
        t.streamLength = 36_500 days;
        t.minCopies = 20;
        t.cap = 20; // the edition can be entirely early
        TBD q = _deploy(t);
        assertGt(q.lockedPerToken(), 0);
        assertEq(q.cap(), 20);
    }

    function test_initialize_setsTheStartingRenderer() public {
        TBD q = _clone();
        address start = makeAddr("starting renderer");
        vm.expectEmit();
        emit ITBD.ArtistTransferred(address(0), artist);
        vm.expectEmit();
        emit ITBD.PayoutSet(artist);
        vm.expectEmit();
        emit ITBD.RendererSet(start);
        q.initialize(_terms(300), start);
        assertEq(q.renderer(), start);
        assertEq(q.nextId(), 1, "ids start at 1");
        assertFalse(q.rendererFrozen());
        // The artist can still change it.
        vm.prank(artist);
        q.setRenderer(address(0));
        assertEq(q.renderer(), address(0));
    }

    function test_initialize_onceOnly() public {
        TBD q = _clone();
        q.initialize(_terms(300), address(0));
        ITBD.Terms memory other = _terms(300);
        other.artist = stranger;
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        q.initialize(other, address(0));
        assertEq(q.artist(), artist);
    }

    function test_initialize_theImplementationIsLocked() public {
        _clone();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        tokenImpl.initialize(_terms(300), address(0));
    }

    function _expectInvalid(ITBD.Terms memory t) internal {
        TBD fresh = _clone();
        vm.expectRevert(ITBD.InvalidTerms.selector);
        fresh.initialize(t, address(0));
    }

    // ── mint ────────────────────────────────────────────────────────────────

    function test_mint_mintsSequentialIdsAndHoldsEth() public {
        address a = _holder(1);
        vm.deal(a, 1 ether);
        vm.expectEmit();
        emit ITBD.EarlyMinted(a, 1, 3);
        vm.prank(a);
        assertEq(p.mint{value: 3 * PRICE}(3), 1);
        assertEq(p.ownerOf(1), a);
        assertEq(p.ownerOf(3), a);
        assertEq(p.balanceOf(a), 3);
        assertEq(p.earlyMinted(), 3);
        assertEq(p.liveEarly(), 3);
        assertEq(p.totalSupply(), 3);
        assertEq(p.held(), 3 * PRICE);
        assertEq(address(p).balance, 3 * PRICE);
        assertEq(p.mintedBy(a), 3);
        assertEq(p.nextId(), 4);
        assertTrue(p.isEarly(2));
        assertEq(p.valueOf(2), 0, "no exit before finalize");
        assertEq(p.exitValue(), 0);
        assertEq(p.claimable(), 0);
    }

    function test_mint_rejectsWrongPaymentAndZeroQuantity() public {
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mint{value: PRICE - 1}(1);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mint{value: PRICE + 1}(1);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mint{value: PRICE}(2);
        vm.expectRevert(ITBD.ZeroQuantity.selector);
        p.mint{value: 0}(0);
        vm.stopPrank();
    }

    function test_mint_respectsEarlyLimit() public {
        _mintEach(p, 19);
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);
        vm.expectRevert(ITBD.EarlyLimitReached.selector);
        p.mint{value: 2 * PRICE}(2);
        p.mint{value: PRICE}(1);
        vm.expectRevert(ITBD.EarlyLimitReached.selector);
        p.mint{value: PRICE}(1);
        vm.stopPrank();
        assertEq(uint8(p.state()), uint8(ITBD.State.Closed), "sold out closes the window");
    }

    function test_mint_windowEdges() public {
        ITBD.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 100);
        TBD q = _deploy(t);
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);

        vm.warp(q.windowStart() - 1);
        vm.expectRevert(ITBD.WindowNotOpen.selector);
        q.mint{value: PRICE}(1);

        vm.warp(q.windowStart());
        q.mint{value: PRICE}(1);

        vm.warp(q.windowEnd());
        assertEq(uint8(q.state()), uint8(ITBD.State.Open));
        q.mint{value: PRICE}(1);

        vm.warp(uint256(q.windowEnd()) + 1);
        assertEq(uint8(q.state()), uint8(ITBD.State.Closed));
        vm.expectRevert(ITBD.WindowNotOpen.selector);
        q.mint{value: PRICE}(1);
        vm.stopPrank();
    }

    function test_mint_closedOnceFinalizedEvenInsideWindow() public {
        _mintEach(p, 20);
        p.finalize(); // sold out: finalize is allowed inside the window
        assertLe(block.timestamp, p.windowEnd());
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(ITBD.WindowNotOpen.selector);
        p.mint{value: PRICE}(1);
    }

    // ── wallet limit ────────────────────────────────────────────────────────

    function test_walletLimit_countsAcrossAllThreeMintPaths() public {
        ITBD.Terms memory t = _terms(300);
        t.maxPerAddress = 3;
        TBD q = _deploy(t);
        address a = _holder(1);
        vm.deal(a, 10 ether);

        vm.startPrank(a);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mint{value: 4 * PRICE}(4);
        q.mint{value: PRICE}(1); // id 1
        vm.stopPrank();
        for (uint256 i = 2; i <= 10; i++) {
            address h = _holder(i);
            vm.deal(h, PRICE);
            vm.prank(h);
            q.mint{value: PRICE}(1);
        }
        vm.warp(uint256(q.windowEnd()) + 1);
        q.finalize();

        _exit(q, 2);
        vm.prank(a);
        q.remint{value: PRICE}(); // second lifetime mint
        assertEq(q.mintedBy(a), 2);

        vm.prank(artist);
        q.openPublic(FLOOR);
        vm.startPrank(a);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mintPublic{value: 2 * FLOOR}(2);
        q.mintPublic{value: FLOOR}(1); // third
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mintPublic{value: FLOOR}(1);
        vm.stopPrank();
        assertEq(q.mintedBy(a), 3);
    }

    function test_walletLimit_remintBlockedAtLimit() public {
        ITBD.Terms memory t = _terms(300);
        t.maxPerAddress = 1;
        TBD q = _deploy(t);
        _fund(q, 10);
        _exit(q, 2);
        address a = _holder(1);
        vm.deal(a, PRICE);
        vm.prank(a);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.remint{value: PRICE}();
    }

    // ── finalize ────────────────────────────────────────────────────────────

    function test_finalize_revertsWhileWindowOpen() public {
        _mintEach(p, 12);
        vm.expectRevert(ITBD.WindowStillOpen.selector);
        p.finalize();
        vm.warp(p.windowEnd());
        vm.expectRevert(ITBD.WindowStillOpen.selector);
        p.finalize();
    }

    function test_finalize_successStartsStreamAndBooksFee() public {
        _mintEach(p, 12);
        vm.warp(uint256(p.windowEnd()) + 1);
        uint64 nowTs = uint64(block.timestamp);
        vm.expectEmit();
        emit ITBD.Finalized(true, 12, 30, nowTs, nowTs + STREAM);
        vm.prank(stranger);
        p.finalize();

        assertTrue(p.finalized());
        assertFalse(p.failed());
        assertEq(p.streamStart(), nowTs);
        assertEq(p.streamEnd(), nowTs + STREAM);
        assertEq(p.feeOwed(), 12 * 0.0015 ether);
        assertEq(p.held(), 12 * (PRICE - 0.0015 ether));
        assertEq(p.exitValue(), 0.0285 ether);
        assertEq(p.claimable(), 12 * 0.02 ether, "the advance is claimable at once");
        assertEq(payout.balance, 0, "nothing is pushed");
        assertEq(feeTo.balance, 0);
        assertEq(uint8(p.state()), uint8(ITBD.State.Streaming));
        assertEq(p.cap(), 30);
    }

    function test_finalize_exactlyAtMinimumSucceeds() public {
        _fund(p, 10);
        assertFalse(p.failed());
    }

    function test_finalize_oneBelowMinimumFails() public {
        _mintEach(p, 9);
        vm.warp(uint256(p.windowEnd()) + 1);
        vm.expectEmit();
        emit ITBD.Finalized(false, 9, 30, 0, 0);
        p.finalize();
        assertTrue(p.failed());
        assertEq(uint8(p.state()), uint8(ITBD.State.Failed));
        assertEq(p.held(), 9 * PRICE);
        assertEq(p.feeOwed(), 0);
        assertEq(p.streamStart(), 0);
    }

    function test_finalize_noMintsFails() public {
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertTrue(p.failed());
    }

    function test_finalize_onlyOnce() public {
        _fund(p, 12);
        vm.expectRevert(ITBD.AlreadyFinalized.selector);
        p.finalize();
    }

    function test_finalize_selloutAllowsEarlyFinalize() public {
        _mintEach(p, 20);
        assertLt(block.timestamp, p.windowEnd());
        p.finalize();
        assertEq(p.streamStart(), block.timestamp);
    }

    // ── failed raise ────────────────────────────────────────────────────────

    function test_refund_paysFullPriceAndBurns() public {
        _fund(p, 9);
        address h = _holder(4);
        assertEq(p.valueOf(4), PRICE);
        vm.expectEmit();
        emit ITBD.Refunded(4, h, PRICE);
        vm.prank(h);
        p.refund(4);
        assertEq(h.balance, PRICE);
        assertEq(p.liveEarly(), 8);
        assertEq(p.held(), 8 * PRICE);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 4));
        p.ownerOf(4);
        vm.prank(h);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 4));
        p.refund(4);
    }

    function test_refund_onlyOwnerAndOnlyWhenFailed() public {
        _mintEach(p, 9);
        address h = _holder(1);
        vm.prank(h);
        vm.expectRevert(ITBD.NotFailed.selector);
        p.refund(1);
        vm.expectRevert(ITBD.NotFailed.selector);
        p.refundBatch(new uint256[](0));

        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refund(1);
    }

    function test_refund_notAvailableAfterSuccess() public {
        _fund(p, 12);
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NotFailed.selector);
        p.refund(1);
    }

    function test_refund_transferredTokenRefundsCurrentOwner() public {
        _mintEach(p, 9);
        address h = _holder(1);
        vm.prank(h);
        p.transferFrom(h, stranger, 1); // transfers are free before finalize
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(h);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refund(1);
        vm.prank(stranger);
        p.refund(1);
        assertEq(stranger.balance, PRICE);
    }

    function test_refundBatch_holderCanRefundOwnCopiesAndBurnedIdsAreSkipped() public {
        _fund(p, 9);
        address holder = _holder(1);
        address other = _holder(3);
        vm.prank(other);
        p.transferFrom(other, holder, 3);
        vm.prank(_holder(2));
        p.refund(2);

        uint256[] memory ids = new uint256[](5);
        ids[0] = 1;
        ids[1] = 2; // already refunded
        ids[2] = 3;
        ids[3] = 999; // never existed
        ids[4] = 1; // duplicate
        vm.prank(holder);
        p.refundBatch(ids);
        assertEq(holder.balance, 2 * PRICE);
        assertEq(_holder(2).balance, PRICE);
        assertEq(other.balance, 0, "refund follows the transferred copy");
        assertEq(p.liveEarly(), 6);
        assertEq(p.held(), 6 * PRICE);
    }

    function test_failedRaise_paysArtistAndFeeNothingEver() public {
        _fund(p, 9);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claim();
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claimFee();
        vm.warp(block.timestamp + 10 * STREAM);
        assertEq(p.claimable(), 0);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claim();

        uint256[] memory ids = new uint256[](1);
        for (uint256 i = 0; i < 9; i++) {
            ids[0] = i + 1;
            vm.prank(_holder(i + 1));
            p.refundBatch(ids);
        }
        assertEq(address(p).balance, 0);
        assertEq(p.held(), 0);
        assertEq(payout.balance, 0);
        assertEq(feeTo.balance, 0);
    }

    function test_failedRaise_blocksEverythingElse() public {
        _fund(p, 9);
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NotFunded.selector);
        p.exit(1);
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.remint{value: PRICE}();
        vm.startPrank(artist);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.complete();
        vm.expectRevert(ITBD.NotFunded.selector);
        p.openPublic(FLOOR);
        vm.stopPrank();
        assertEq(p.openSpots(), 0);
        assertEq(p.publicCapacity(), 0);
    }

    function test_refund_reachesReceiverThatRejectsEth() public {
        RejectingReceiver r = new RejectingReceiver();
        _mintEach(p, 8);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        p.mintTo{value: PRICE}(1, address(r)); // id 9
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256[] memory ids = new uint256[](1);
        ids[0] = 9;
        r.refundBatch(p, ids);
        assertEq(address(r).balance, PRICE, "refund is forced through");
    }

    // ── exit ────────────────────────────────────────────────────────────────

    function test_exit_notBeforeFinalize() public {
        _mintEach(p, 12);
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NotFunded.selector);
        p.exit(1);
    }

    function test_exit_onlyHolderNotApproved() public {
        _fund(p, 12);
        address h = _holder(1);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.exit(1);
        vm.prank(h);
        p.approve(stranger, 1);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.exit(1);
    }

    function test_exit_paysUnstreamedAndBurns() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM / 2);
        address h = _holder(5);
        vm.expectEmit();
        emit ITBD.Exited(5, h, 0.01425 ether);
        vm.prank(h);
        assertEq(p.exit(5), 0.01425 ether);
        assertEq(h.balance, 0.01425 ether);
        assertEq(p.liveEarly(), 11);
        assertEq(p.balanceOf(h), 0);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 5));
        p.ownerOf(5);
        vm.prank(h);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 5));
        p.exit(5);
        assertFalse(p.isEarly(5), "a burned id is not an early copy");
    }

    function test_exit_firstAndLastSecondOfStream() public {
        uint256 t0 = _fund(p, 12);
        assertEq(_exit(p, 1), 0.0285 ether, "the first second pays the whole locked part");

        vm.warp(t0 + STREAM - 1);
        uint256 last = p.exitValue();
        assertGt(last, 0);
        assertEq(last, 0.0285 ether - (uint256(0.0285 ether) * (STREAM - 1)) / STREAM);
        assertEq(_exit(p, 2), last);

        vm.warp(t0 + STREAM);
        assertEq(p.exitValue(), 0);
        assertEq(p.valueOf(3), 0);
        vm.prank(_holder(3));
        vm.expectRevert(ITBD.NothingToExit.selector);
        p.exit(3);
        assertEq(uint8(p.state()), uint8(ITBD.State.Ended));
    }

    function test_exit_valueFollowsTheToken() public {
        uint256 t0 = _fund(p, 12);
        address h = _holder(1);
        vm.prank(h);
        p.safeTransferFrom(h, stranger, 1);
        vm.warp(t0 + STREAM / 4);
        vm.prank(h);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.exit(1);
        uint256 heldBefore = p.held();
        vm.prank(stranger);
        uint256 got = p.exit(1);
        assertEq(stranger.balance, got);
        assertEq(p.held(), heldBefore - got);
    }

    function test_exit_publicCopyHasNoExit() public {
        _fund(p, 12);
        vm.prank(artist);
        p.openPublic(FLOOR);
        uint256 id = _mintPublic(p, stranger, 1);
        assertFalse(p.isEarly(id));
        assertEq(p.valueOf(id), 0);
        assertGt(p.exitValue(), 0);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotEarly.selector);
        p.exit(id);
        assertTrue(p.isEarly(1), "early copies stay early after the sale opens");
        assertEq(p.valueOf(1), p.exitValue());
    }

    function test_exit_reachesReceiverThatRejectsEth() public {
        RejectingReceiver r = new RejectingReceiver();
        _mintEach(p, 11);
        vm.deal(address(r), PRICE);
        vm.prank(address(r));
        p.mint{value: PRICE}(1); // id 12
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(address(r));
        uint256 got = p.exit(12);
        assertEq(address(r).balance, got);
    }

    function test_transfer_changesNoLedgerValue() public {
        _fund(p, 12);
        uint256 held = p.held();
        uint256 claimable = p.claimable();
        address h = _holder(1);
        vm.prank(h);
        p.transferFrom(h, stranger, 1);
        assertEq(p.held(), held);
        assertEq(p.claimable(), claimable);
        assertEq(p.liveEarly(), 12);
        assertEq(p.valueOf(1), p.exitValue());
    }

    // ── remint ──────────────────────────────────────────────────────────────

    function test_remint_needsAnOpenSpot() public {
        _fund(p, 12);
        assertEq(p.openSpots(), 0);
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NoOpenSpot.selector);
        p.remint{value: PRICE}();
    }

    function test_remint_unsoldEarlyCapacityIsNotRemintable() public {
        _fund(p, 12); // 8 of the 20 early spots never sold
        assertEq(p.earlyMinted(), 12);
        assertEq(p.openSpots(), 0);
        _exit(p, 1);
        assertEq(p.openSpots(), 1);
        _remint(p, stranger);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NoOpenSpot.selector);
        p.remint{value: PRICE}();
    }

    function test_remint_sameMathAsFoundingPatron() public {
        uint256 t0 = _fund(p, 12);
        p.claim();
        vm.warp(t0 + STREAM / 2);
        _exit(p, 1);
        p.claim();
        uint256 artistBefore = payout.balance;
        uint256 feeBefore = p.feeOwed();
        uint256 heldBefore = p.held();

        vm.deal(stranger, PRICE);
        vm.expectEmit();
        emit ITBD.Reminted(13, stranger, 0.01425 ether);
        vm.prank(stranger);
        assertEq(p.remint{value: PRICE}(), 13);

        // 0.05 in: 0.0015 fee, 0.01425 stays in the token, 0.03425 to the artist
        assertEq(p.feeOwed() - feeBefore, 0.0015 ether);
        assertEq(p.held() - heldBefore, PRICE - 0.0015 ether);
        assertEq(p.valueOf(13), 0.01425 ether);
        assertEq(p.claimable(), 0.03425 ether, "advance plus the share already streamed");
        p.claim();
        assertEq(payout.balance - artistBefore, 0.03425 ether);
        assertEq(p.held(), 12 * 0.01425 ether);
        assertTrue(p.isEarly(13));
        assertEq(p.ownerOf(13), stranger);
    }

    function test_remint_rejectsWrongPayment() public {
        _fund(p, 12);
        _exit(p, 1);
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.remint{value: PRICE - 1}();
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.remint{value: PRICE + 1}();
        vm.stopPrank();
    }

    function test_remint_notBeforeFinalize() public {
        _mintEach(p, 12);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.remint{value: PRICE}();
    }

    function test_remint_closesWhenPublicSaleOpens() public {
        _fund(p, 12);
        _exit(p, 1);
        vm.prank(artist);
        p.openPublic(FLOOR);
        assertEq(p.openSpots(), 0);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(ITBD.RemintClosed.selector);
        p.remint{value: PRICE}();
    }

    function test_remint_staysOpenThroughTheGraceThenCloses() public {
        uint256 t0 = _fund(p, 12);
        _exit(p, 1);
        vm.warp(t0 + 50 days);
        vm.prank(artist);
        p.complete();
        assertEq(p.openSpots(), 1, "open through the grace");
        vm.warp(t0 + 50 days + GRACE - 1);
        uint256 id = _remint(p, stranger);
        assertEq(p.ownerOf(id), stranger);
        _exit(p, 2);
        assertEq(p.openSpots(), 1);

        vm.warp(t0 + 50 days + GRACE);
        assertEq(p.openSpots(), 0, "closed with the exits");
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(ITBD.RemintClosed.selector);
        p.remint{value: PRICE}();
    }

    function test_remint_lastSecondThenClosedAtStreamEnd() public {
        uint256 t0 = _fund(p, 12);
        _exit(p, 1);
        _exit(p, 2);
        vm.warp(t0 + STREAM - 1);
        uint256 id = _remint(p, stranger);
        assertEq(p.valueOf(id), p.exitValue());
        vm.warp(t0 + STREAM);
        assertEq(p.openSpots(), 0);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(ITBD.RemintClosed.selector);
        p.remint{value: PRICE}();
    }

    // ── claim ───────────────────────────────────────────────────────────────

    function test_claim_anyoneCanCallFundsGoToPayout() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM / 2);
        uint256 expected = 12 * 0.02 ether + 12 * 0.01425 ether;
        assertEq(p.claimable(), expected);
        vm.expectEmit();
        emit ITBD.Claimed(payout, expected, 0);
        vm.prank(stranger);
        assertEq(p.claim(), expected);
        assertEq(payout.balance, expected);
        assertEq(stranger.balance, 0);
        assertEq(p.claimable(), 0);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claim();
    }

    function test_claim_noEthBeforeFinalize() public {
        _mintEach(p, 12);
        assertEq(p.claimable(), 0);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claim();
    }

    function test_claim_followsPayoutChanges() public {
        _fund(p, 12);
        address newPayout = makeAddr("newPayout");
        vm.prank(artist);
        p.setPayout(newPayout);
        p.claim();
        assertEq(newPayout.balance, 12 * 0.02 ether);
        assertEq(payout.balance, 0);
    }

    function test_claim_revertsIfPayoutRejectsEthUntilChanged() public {
        _fund(p, 12);
        RejectingReceiver r = new RejectingReceiver();
        vm.prank(artist);
        p.setPayout(address(r));
        vm.expectRevert(SafeTransferLib.ETHTransferFailed.selector);
        p.claim();
        assertEq(p.claimable(), 12 * 0.02 ether, "nothing was lost");
        vm.prank(artist);
        p.setPayout(payout);
        p.claim();
        assertEq(payout.balance, 12 * 0.02 ether);
    }

    function test_claim_totalsEverythingAtStreamEndWhenNobodyExits() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 100 days);
        p.claim();
        vm.warp(t0 + 222 days);
        p.claim();
        vm.warp(t0 + STREAM + 1);
        p.claim();
        assertEq(payout.balance, 12 * (PRICE - 0.0015 ether));
        assertEq(p.held(), 0);
        p.claimFee();
        assertEq(address(p).balance, 0);
    }

    function test_claimFee_anyoneCanCallFundsGoToRecipient() public {
        _fund(p, 12);
        vm.expectEmit();
        emit ITBD.FeeClaimed(feeTo, 12 * 0.0015 ether);
        vm.prank(stranger);
        assertEq(p.claimFee(), 12 * 0.0015 ether);
        assertEq(feeTo.balance, 12 * 0.0015 ether);
        assertEq(p.feeOwed(), 0);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claimFee();
    }

    function test_claimFee_brokenRecipientCannotBlockAnything() public {
        RejectingReceiver r = new RejectingReceiver();
        ITBD.Terms memory t = _terms(300);
        t.feeRecipient = address(r);
        TBD q = _deploy(t);
        _fund(q, 12); // finalize makes no external call
        _exit(q, 1);
        _remint(q, stranger); // nor does remint
        q.claimFee();
        assertEq(address(r).balance, 13 * 0.0015 ether, "the fee is forced through");
    }

    function test_feeZero_booksNothing() public {
        TBD q = _deploy(_terms(0));
        _fund(q, 12);
        assertEq(q.feePerToken(), 0);
        assertEq(q.feeOwed(), 0);
        assertEq(q.lockedPerToken(), 0.03 ether);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        q.claimFee();
    }

    // ── complete: the artist marks the work as done ─────────────────────────

    function test_complete_onlyTheArtistOnceAndOnlyWhenFunded() public {
        _mintEach(p, 12);
        vm.prank(artist);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.complete();

        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256 t0 = block.timestamp;
        vm.warp(t0 + 40 days);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.complete();
        vm.prank(payout);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.complete();
        assertEq(p.completedAt(), 0);

        vm.startPrank(artist);
        p.complete();
        assertEq(p.completedAt(), t0 + 40 days);
        vm.warp(t0 + 41 days);
        vm.expectRevert(ITBD.AlreadyCompleted.selector);
        p.complete();
        vm.stopPrank();
        assertEq(p.completedAt(), t0 + 40 days, "the first call stands");
    }

    function test_complete_notAfterAFailedRaise() public {
        _mintEach(p, 3);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.warp(block.timestamp + 400 days);
        vm.prank(artist);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.complete();
        assertEq(p.completedAt(), 0);
        assertEq(p.valueOf(1), PRICE, "refunds are untouched");
    }

    function test_exitGrace_isATermWithACeilingAndNoFloor() public {
        assertEq(p.exitGrace(), 3 days);
        assertEq(p.MAX_EXIT_GRACE(), 30 days);

        ITBD.Terms memory t = _terms(300);
        t.exitGrace = 30 days + 1;
        _expectInvalidTerms(t);
        t.exitGrace = type(uint64).max;
        _expectInvalidTerms(t);
        t.exitGrace = 30 days;
        assertEq(_deploy(t).exitGrace(), 30 days);
        t.exitGrace = 1;
        assertEq(_deploy(t).exitGrace(), 1);
        t.exitGrace = 0;
        assertEq(_deploy(t).exitGrace(), 0);
    }

    /// @dev A project created with no grace. `complete` ends exits in its
    ///      own block, from the block the raise is funded, and everything
    ///      but the fee is the artist's. The factory owner can choose this
    ///      for later projects, and a project shows it in `exitGrace`.
    function test_complete_withAZeroGraceEndsExitsInTheSameBlock() public {
        ITBD.Terms memory t = _terms(300);
        t.exitGrace = 0;
        TBD q = _deploy(t);
        _mintEach(q, 12);
        vm.warp(uint256(q.windowEnd()) + 1);
        q.finalize();
        uint256 t0 = block.timestamp;
        assertEq(q.exitValue(), 0.0285 ether);

        vm.expectEmit();
        emit ITBD.Completed(uint64(t0), uint64(t0));
        vm.prank(artist);
        q.complete();

        assertEq(q.streamEnd(), t0);
        assertEq(uint8(q.state()), uint8(ITBD.State.Ended));
        assertEq(q.exitValue(), 0, "nobody can leave");
        vm.prank(_holder(1));
        vm.expectRevert(ITBD.NothingToExit.selector);
        q.exit(1);
        assertEq(q.openSpots(), 0);
        assertEq(q.claim(), 0.582 ether, "0.6 raised, less the 0.018 fee");
        assertEq(q.held(), 0);
        assertEq(q.liveEarly(), 12, "the copies remain");
    }

    function _expectInvalidTerms(ITBD.Terms memory t) internal {
        TBD q = _clone();
        vm.expectRevert(ITBD.InvalidTerms.selector);
        q.initialize(t, address(0));
    }

    /// @dev Each project ends its exits on the grace it was created with.
    function testFuzz_complete_usesTheProjectsOwnGrace(uint64 grace, uint256 when) public {
        grace = uint64(bound(grace, 0, 30 days));
        ITBD.Terms memory t = _terms(300);
        t.exitGrace = grace;
        TBD q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        when = bound(when, 0, uint256(STREAM) + 10 days);
        vm.warp(t0 + when);
        vm.prank(artist);
        q.complete();
        uint256 end = when + grace < STREAM ? t0 + when + grace : t0 + STREAM;
        assertEq(q.streamEnd(), end);
        if (end > block.timestamp) {
            vm.warp(end - 1);
            assertGt(q.exitValue(), 0, "open to the last second of its own grace");
        }
        vm.warp(end);
        assertEq(q.exitValue(), 0);
    }

    function test_complete_midStreamKeepsExitsOpenForTheGraceThenSettles() public {
        uint256 t0 = _fund(p, 12);
        p.claim();
        vm.warp(t0 + 100 days);
        _exit(p, 1);
        uint256 locked = p.lockedPerToken();
        assertEq(locked, 0.0285 ether);
        uint256 before = p.exitValue();
        uint256 claimableBefore = p.claimable();

        vm.expectEmit();
        emit ITBD.Completed(uint64(t0 + 100 days), uint64(t0 + 100 days + GRACE));
        vm.prank(artist);
        p.complete();

        assertEq(p.streamEnd(), t0 + 100 days + GRACE);
        assertEq(p.completedAt(), t0 + 100 days);
        assertEq(uint8(p.state()), uint8(ITBD.State.Streaming), "still streaming through the grace");
        assertEq(p.exitValue(), before, "the call itself changes no value");
        assertEq(p.claimable(), claimableBefore, "and hands the artist nothing early");

        // Two days in, a holder leaves on the same curve as before the call.
        vm.warp(t0 + 102 days);
        assertEq(p.exitValue(), 20535616438356165, "0.0285 less 102 of 365 days");
        assertEq(p.valueOf(2), 20535616438356165);
        assertEq(_exit(p, 2), 20535616438356165);

        // The last second of the grace still pays, and the artist cannot
        // take what holders can still leave with.
        vm.warp(t0 + 100 days + GRACE - 1);
        assertEq(p.exitValue(), locked - (locked * (103 days - 1)) / STREAM);
        assertEq(p.claimable(), p.held() - 10 * p.exitValue());
        assertEq(p.openSpots(), 2, "remint is open through the grace");

        vm.warp(t0 + 100 days + GRACE);
        assertEq(uint8(p.state()), uint8(ITBD.State.Ended));
        assertEq(p.exitValue(), 0, "exits end with the grace");
        assertEq(p.valueOf(3), 0);
        vm.prank(_holder(3));
        vm.expectRevert(ITBD.NothingToExit.selector);
        p.exit(3);
        assertEq(p.openSpots(), 0, "remint is closed");
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(ITBD.RemintClosed.selector);
        p.remint{value: PRICE}();

        // Everything left in escrow is the artist's.
        assertEq(p.claimable(), p.held());
        uint256 paidBefore = payout.balance;
        uint256 left = p.held();
        p.claim();
        assertEq(payout.balance - paidBefore, left);
        assertEq(p.held(), 0);
        assertEq(p.ownerOf(3), _holder(3), "the copy stays as the artwork");
    }

    /// @dev The earliest the artist can call it. Holders still get the
    ///      whole grace, and the call hands the artist nothing but the
    ///      advance until the grace has passed.
    function test_complete_inTheBlockTheRaiseIsFundedStillLeavesTheGrace() public {
        _mintEach(p, 12);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256 t0 = block.timestamp;
        assertEq(p.exitValue(), 0.0285 ether, "every holder can leave for the whole locked part");

        vm.prank(artist);
        p.complete();

        assertEq(p.streamEnd(), t0 + GRACE);
        assertEq(p.completedAt(), t0);
        assertEq(p.exitValue(), 0.0285 ether, "and still can");
        assertEq(p.claimable(), 0.24 ether, "the artist has the advance and no more");

        vm.warp(t0 + 2 days);
        uint256 out = _exit(p, 1);
        assertEq(out, 28343835616438357, "0.0285 less 2 of 365 days");

        vm.warp(t0 + GRACE);
        assertEq(p.exitValue(), 0, "the grace is over");
        vm.prank(_holder(2));
        vm.expectRevert(ITBD.NothingToExit.selector);
        p.exit(2);
        assertEq(p.claim(), 0.582 ether - out, "0.6 raised, less the 0.018 fee and the one exit");
        assertEq(payout.balance, 0.582 ether - out);
        assertEq(p.held(), 0);
        assertEq(p.liveEarly(), 11, "the copies remain");
    }

    function testFuzz_complete_exitsEndAfterTheGraceWheneverItIsCalled(uint256 when, uint256 into) public {
        uint256 t0 = _fund(p, 12);
        when = bound(when, 0, 2 * uint256(STREAM));
        vm.warp(t0 + when);
        uint256 before = p.exitValue();

        vm.prank(artist);
        p.complete();

        uint256 end = when + GRACE < STREAM ? t0 + when + GRACE : t0 + STREAM;
        assertEq(p.completedAt(), t0 + when);
        assertEq(p.streamEnd(), end, "the grace, or the stream's own end if sooner");
        assertEq(p.exitValue(), before, "the call changes no value");

        if (block.timestamp < end) {
            into = bound(into, block.timestamp, end - 1);
            vm.warp(into);
            uint256 locked = p.lockedPerToken();
            assertEq(p.exitValue(), locked - (locked * (into - t0)) / STREAM, "the same curve");
            assertGt(p.exitValue(), 0, "open until the end");
        }

        vm.warp(end);
        assertEq(p.exitValue(), 0);
        assertEq(p.openSpots(), 0);
        assertEq(p.claimable(), p.held(), "everything left is the artist's");
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed());
    }

    /// @dev After the stream has run out it is only a marker.
    function test_complete_afterTheStreamRanOutOnlyRecordsTheMoment() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM + 10 days);
        vm.expectEmit();
        emit ITBD.Completed(uint64(t0 + STREAM + 10 days), uint64(t0 + STREAM));
        vm.prank(artist);
        p.complete();
        assertEq(p.streamEnd(), t0 + STREAM, "the end did not move");
        assertEq(p.completedAt(), t0 + STREAM + 10 days);
    }

    function test_complete_withLessThanTheGraceLeftTheStreamEndsOnItsOwnDate() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM - 1 days);
        vm.expectEmit();
        emit ITBD.Completed(uint64(t0 + STREAM - 1 days), uint64(t0 + STREAM));
        vm.prank(artist);
        p.complete();
        assertEq(p.streamEnd(), t0 + STREAM, "the end did not move");
        assertGt(p.exitValue(), 0);
        vm.warp(t0 + STREAM);
        assertEq(p.exitValue(), 0);
    }

    function test_complete_edgesOfTheGrace() public {
        uint256 t0 = _fund(p, 12);
        uint256 snap = vm.snapshotState();

        // Exactly the grace left: the end is where it already was.
        vm.warp(t0 + STREAM - GRACE);
        vm.prank(artist);
        p.complete();
        assertEq(p.streamEnd(), t0 + STREAM);

        // One second more than the grace left: the end comes one second sooner.
        vm.revertToState(snap);
        vm.warp(t0 + STREAM - GRACE - 1);
        vm.prank(artist);
        p.complete();
        assertEq(p.streamEnd(), t0 + STREAM - 1);
        vm.warp(t0 + STREAM - 2);
        assertGt(p.exitValue(), 0);
        vm.warp(t0 + STREAM - 1);
        assertEq(p.exitValue(), 0);
    }

    function test_complete_neverExtendsTheStream() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 200 days);
        vm.prank(artist);
        p.complete();
        vm.warp(t0 + STREAM + 1);
        assertEq(p.streamEnd(), t0 + 200 days + GRACE);
        assertEq(p.exitValue(), 0);
    }

    function test_complete_touchesNoArtAndNoPublicSale() public {
        uint256 t0 = _fund(p, 12);
        vm.prank(artist);
        p.openPublic(FLOOR);
        address rendererBefore = p.renderer();
        vm.warp(t0 + 20 days);
        vm.prank(artist);
        p.complete();
        assertEq(p.renderer(), rendererBefore);
        assertFalse(p.rendererFrozen(), "the art is still the artist's to set");
        assertTrue(p.publicOpen());
        assertEq(p.publicPrice(), FLOOR);
        // The artist can still point the renderer and sell public copies.
        vm.prank(artist);
        p.setRenderer(address(0));
        _mintPublic(p, stranger, 2);
        assertEq(p.livePublic(), 2);
    }

    function test_complete_followsTheArtistRole() public {
        uint256 t0 = _fund(p, 12);
        address next = makeAddr("next");
        vm.prank(artist);
        p.transferArtist(next);
        vm.prank(next);
        p.acceptArtist();
        vm.warp(t0 + 20 days);
        vm.prank(artist);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.complete();
        vm.prank(next);
        p.complete();
        assertEq(p.completedAt(), t0 + 20 days);
    }

    function test_constructor_publicFloorCannotUndercutTheEarlyPrice() public {
        ITBD.Terms memory t = _terms(300);
        t.minPublicPrice = PRICE - 1;
        _expectInvalid(t);
        t.minPublicPrice = 0;
        _expectInvalid(t);
        t.minPublicPrice = PRICE;
        TBD q = _deploy(t);
        assertEq(q.minPublicPrice(), PRICE, "equal is allowed");
        _fund(q, 12);
        vm.startPrank(artist);
        vm.expectRevert(ITBD.BelowFloor.selector);
        q.openPublic(PRICE - 1);
        q.openPublic(PRICE);
        vm.stopPrank();
        assertEq(q.publicPrice(), PRICE);
        t.minPublicPrice = PRICE + 1;
        assertEq(_deploy(t).minPublicPrice(), PRICE + 1, "above promises a discount");
    }

    function test_constructor_scheduledStartIsBounded() public {
        ITBD.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 36_500 days + 1);
        _expectInvalid(t);
        t.windowStart = uint64(block.timestamp + 36_500 days);
        TBD q = _deploy(t);
        assertEq(q.windowStart(), block.timestamp + 36_500 days);
    }

    function test_finalize_longestTermsStillFinalizeAndStream() public {
        ITBD.Terms memory t = _terms(300);
        t.windowLength = 36_500 days;
        t.streamLength = 36_500 days;
        TBD q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        assertEq(q.streamEnd(), t0 + 36_500 days);
        vm.warp(t0 + 36_500 days - 1);
        assertGt(_exit(q, 1), 0);
        vm.warp(t0 + 36_500 days);
        q.claim();
        assertEq(q.held(), 0);
    }

    // ── public sale ─────────────────────────────────────────────────────────

    function test_openPublic_onlyArtistOnceAtOrAboveFloor() public {
        _mintEach(p, 12);
        vm.prank(artist);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.openPublic(FLOOR);

        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.openPublic(FLOOR);

        vm.startPrank(artist);
        vm.expectRevert(ITBD.BelowFloor.selector);
        p.openPublic(FLOOR - 1);
        vm.expectEmit();
        emit ITBD.PublicOpened(FLOOR, 13);
        p.openPublic(FLOOR);
        assertTrue(p.publicOpen());
        assertEq(p.publicPrice(), FLOOR);
        assertEq(p.firstPublicId(), 13);
        vm.expectRevert(ITBD.PublicAlreadyOpen.selector);
        p.openPublic(FLOOR + 1);
        vm.stopPrank();
    }

    function test_openPublic_movesNoEscrowAndWorksAfterTheStream() public {
        uint256 t0 = _fund(p, 12);
        uint256 held = p.held();
        uint256 value = p.exitValue();
        vm.prank(artist);
        p.openPublic(0.2 ether);
        assertEq(p.held(), held);
        assertEq(p.exitValue(), value);

        TBD q = _deploy(_terms(300));
        t0 = _fund(q, 12);
        vm.warp(t0 + 2 * STREAM);
        vm.prank(artist);
        q.openPublic(FLOOR);
        _mintPublic(q, stranger, 1);
        assertEq(q.livePublic(), 1);
    }

    function test_mintPublic_requiresOpenSaleExactPaymentAndCap() public {
        _fund(p, 12);
        vm.deal(stranger, 100 ether);
        vm.prank(stranger);
        vm.expectRevert(ITBD.PublicNotOpen.selector);
        p.mintPublic{value: FLOOR}(1);

        vm.prank(artist);
        p.openPublic(0.12 ether);
        assertEq(p.publicCapacity(), 18);
        vm.startPrank(stranger);
        vm.expectRevert(ITBD.ZeroQuantity.selector);
        p.mintPublic{value: 0}(0);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintPublic{value: 0.12 ether - 1}(1);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintPublic{value: FLOOR}(1);
        vm.expectRevert(ITBD.CapReached.selector);
        p.mintPublic{value: 19 * 0.12 ether}(19);

        vm.expectEmit();
        emit ITBD.PublicMinted(stranger, 13, 18);
        assertEq(p.mintPublic{value: 18 * 0.12 ether}(18), 13);
        vm.expectRevert(ITBD.CapReached.selector);
        p.mintPublic{value: 0.12 ether}(1);
        vm.stopPrank();

        assertEq(p.totalSupply(), 30);
        assertEq(p.publicCapacity(), 0);
        assertEq(p.livePublic(), 18);
    }

    function test_mintPublic_proceedsStayApartFromEscrow() public {
        _fund(p, 12);
        p.claim();
        uint256 held = p.held();
        vm.prank(artist);
        p.openPublic(0.12 ether);
        uint256 feeBefore = p.feeOwed();
        uint256 value = p.exitValue();
        _mintPublic(p, stranger, 4);
        // 3% of each 0.12 public copy is the fee. The rest waits for the artist.
        uint256 net = 4 * (0.12 ether - 0.0036 ether);
        assertEq(p.held(), held, "public money never enters the escrow");
        assertEq(p.exitValue(), value, "and never changes what a holder can exit for");
        assertEq(p.publicProceeds(), net);
        assertEq(p.feeOwed(), feeBefore + 4 * 0.0036 ether);
        assertEq(p.claimable(), net);
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed(), "every wei is accounted for");
        vm.expectEmit();
        emit ITBD.Claimed(payout, 0, net);
        p.claim();
        assertEq(p.publicProceeds(), 0);
        assertEq(p.held(), held);
    }

    // ── the fee on the public sale ──────────────────────────────────────────

    function test_constructor_feeHasACap() public {
        assertEq(p.MAX_FEE_BPS(), 1000);
        ITBD.Terms memory t = _terms(1001);
        _expectInvalid(t);
        t = _terms(1000);
        TBD q = _deploy(t);
        assertEq(q.feeBps(), 1000);
        assertEq(q.feePerToken(), PRICE / 10);
    }

    function test_publicFee_isSetWhenTheSaleOpens() public {
        _fund(p, 12);
        assertEq(p.publicFeePerToken(), 0, "no public fee before the sale opens");
        vm.prank(artist);
        p.openPublic(0.12 ether);
        assertEq(p.publicFeePerToken(), 0.0036 ether, "3% of the public price, not of the early price");
        assertEq(p.feePerToken(), 0.0015 ether, "the early fee is untouched");
        assertEq(p.feeOwed(), 12 * 0.0015 ether, "opening the sale books nothing");
    }

    function test_publicFee_isBookedOnEveryPublicCopyAndPaidToTheRecipient() public {
        _fund(p, 12);
        p.claim();
        p.claimFee();
        assertEq(feeTo.balance, 12 * 0.0015 ether);
        uint256 artistBefore = payout.balance;

        vm.prank(artist);
        p.openPublic(0.12 ether);
        _mintPublic(p, stranger, 1);
        assertEq(p.feeOwed(), 0.0036 ether);
        assertEq(p.publicProceeds(), 0.1164 ether);
        _mintPublic(p, makeAddr("second buyer"), 3);
        assertEq(p.feeOwed(), 4 * 0.0036 ether);
        assertEq(p.publicProceeds(), 4 * 0.1164 ether);

        p.claimFee();
        assertEq(feeTo.balance, 12 * 0.0015 ether + 4 * 0.0036 ether, "the recipient gets the public fee");
        assertEq(p.feeOwed(), 0);
        // The artist's escrow share keeps streaming, so compare the public part alone.
        uint256 fromEscrow = p.claimable() - p.publicProceeds();
        p.claim();
        assertEq(payout.balance - artistBefore, fromEscrow + 4 * 0.1164 ether, "the artist gets the rest");
        assertEq(address(p).balance, p.held(), "only holder escrow is left");
    }

    function test_publicFee_isZeroWhenTheProjectHasNoFee() public {
        TBD q = _deploy(_terms(0));
        _fund(q, 12);
        vm.prank(artist);
        q.openPublic(0.12 ether);
        assertEq(q.publicFeePerToken(), 0);
        _mintPublic(q, stranger, 5);
        assertEq(q.publicProceeds(), 5 * 0.12 ether, "the whole price is the artist's");
        assertEq(q.feeOwed(), 0);
        vm.expectRevert(ITBD.NothingToClaim.selector);
        q.claimFee();
    }

    function test_publicFee_roundsDownPerCopy() public {
        _fund(p, 12);
        uint256 price = 0.1 ether + 33; // 3% is 3_000_000_000_000_000.99
        vm.prank(artist);
        p.openPublic(price);
        assertEq(p.publicFeePerToken(), 0.003 ether, "rounds toward the artist, never above the rate");
        uint256 feeBefore = p.feeOwed();
        _mintPublic(p, stranger, 3);
        assertEq(p.feeOwed() - feeBefore, 3 * 0.003 ether, "per copy, then times the quantity");
        assertEq(p.publicProceeds(), 3 * (price - 0.003 ether));
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed());
    }

    function test_publicFee_atTheCapOnATinyPrice() public {
        ITBD.Terms memory t = _terms(1000);
        t.earlyPrice = 19;
        t.minPublicPrice = 19;
        TBD q = _deploy(t);
        _fund(q, 12);
        vm.prank(artist);
        q.openPublic(19);
        assertEq(q.publicFeePerToken(), 1, "10% of 19 wei rounds down to 1");
        uint256 feeBefore = q.feeOwed();
        _mintPublic(q, stranger, 7);
        assertEq(q.feeOwed() - feeBefore, 7);
        assertEq(q.publicProceeds(), 7 * 18);
    }

    function test_mintPublic_exitAfterTheSaleOpensFreesAPublicSlot() public {
        _fund(p, 12);
        vm.prank(artist);
        p.openPublic(FLOOR);
        _mintPublic(p, stranger, 18);
        assertEq(p.publicCapacity(), 0);
        _exit(p, 1);
        assertEq(p.publicCapacity(), 1, "the burned spot returns to the pool");
        assertEq(p.openSpots(), 0, "but not to remint");
        uint256 id = _mintPublic(p, stranger, 1);
        assertEq(id, 31, "ids run past the cap and are never reused");
        assertEq(p.totalSupply(), 30);
    }

    function test_edition_canBeEntirelyEarly() public {
        ITBD.Terms memory t = _terms(300);
        t.cap = 20;
        TBD q = _deploy(t);
        _mintEach(q, 20);
        q.finalize();
        vm.prank(artist);
        q.openPublic(FLOOR);
        assertEq(q.publicCapacity(), 0);
        vm.deal(stranger, FLOOR);
        vm.prank(stranger);
        vm.expectRevert(ITBD.CapReached.selector);
        q.mintPublic{value: FLOOR}(1);
    }

    // ── uncapped window ─────────────────────────────────────────────────────

    function _uncapped(uint256 allotment) internal view returns (ITBD.Terms memory t) {
        t = _terms(300);
        t.earlyLimit = 0;
        t.cap = 0;
        t.publicAllotment = allotment;
    }

    function test_uncapped_capIsFixedAtFinalize() public {
        TBD q = _deploy(_uncapped(5));
        assertEq(q.cap(), 0);
        _mintEach(q, 37);
        assertEq(uint8(q.state()), uint8(ITBD.State.Open), "an uncapped window cannot sell out");
        vm.expectRevert(ITBD.WindowStillOpen.selector);
        q.finalize();
        vm.warp(uint256(q.windowEnd()) + 1);
        q.finalize();
        assertEq(q.cap(), 42);
        vm.prank(artist);
        q.openPublic(FLOOR);
        assertEq(q.publicCapacity(), 5);
        _mintPublic(q, stranger, 5);
        vm.deal(stranger, FLOOR);
        vm.prank(stranger);
        vm.expectRevert(ITBD.CapReached.selector);
        q.mintPublic{value: FLOOR}(1);
    }

    function test_uncapped_noAllotmentMeansTheEditionIsWhoeverFundedIt() public {
        TBD q = _deploy(_uncapped(0));
        _fund(q, 15);
        assertEq(q.cap(), 15);
        assertEq(q.publicCapacity(), 0);
    }

    function test_uncapped_largestAllotmentStillFinalizes() public {
        TBD q = _deploy(_uncapped(type(uint128).max));
        _fund(q, 12);
        assertFalse(q.failed());
        assertEq(q.cap(), uint256(type(uint128).max) + 12);
        vm.prank(artist);
        q.openPublic(FLOOR);
        assertEq(q.publicCapacity(), type(uint128).max);
    }

    function test_uncapped_failedRaiseLeavesCapUnset() public {
        TBD q = _deploy(_uncapped(5));
        _fund(q, 9);
        assertTrue(q.failed());
        assertEq(q.cap(), 0);
    }

    // ── art, notes, roles ───────────────────────────────────────────────────

    function _fallbackJSON(string memory uri) internal pure returns (string memory) {
        string memory prefix = "data:application/json;base64,";
        assertTrue(LibString.startsWith(uri, prefix));
        return string(Base64.decode(LibString.slice(uri, bytes(prefix).length)));
    }

    function test_tokenURI_fallbackWhenNoRenderer() public {
        _mintEach(p, 1);
        assertEq(_fallbackJSON(p.tokenURI(1)), '{"name":"Future Work #1"}');
        assertEq(_fallbackJSON(p.contractURI()), '{"name":"Future Work"}');
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 2));
        p.tokenURI(2);
    }

    function test_tokenURI_fallbackEscapesTheName() public {
        ITBD.Terms memory t = _terms(300);
        t.name = 'a "quoted" \\ name';
        TBD q = _deploy(t);
        _mintEach(q, 1);
        assertEq(_fallbackJSON(q.tokenURI(1)), '{"name":"a \\"quoted\\" \\\\ name #1"}');
        assertEq(_fallbackJSON(q.contractURI()), '{"name":"a \\"quoted\\" \\\\ name"}');
    }

    function test_note_onlyArtistCountsAndTimestamps() public {
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.note("hi", "");

        vm.warp(block.timestamp + 5 days);
        vm.expectEmit();
        emit ITBD.Note(0, artist, "still drawing", "ipfs://cid");
        vm.prank(artist);
        p.note("still drawing", "ipfs://cid");
        assertEq(p.noteCount(), 1);
        assertEq(p.lastNoteAt(), block.timestamp);

        vm.warp(block.timestamp + 1 days);
        vm.expectEmit();
        emit ITBD.Note(1, artist, "", "");
        vm.prank(artist);
        p.note("", "");
        assertEq(p.noteCount(), 2);
        assertEq(p.lastNoteAt(), block.timestamp);
    }

    function test_setPayout_onlyArtistNonZero() public {
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.setPayout(stranger);
        vm.startPrank(artist);
        vm.expectRevert(ITBD.ZeroAddress.selector);
        p.setPayout(address(0));
        vm.expectEmit();
        emit ITBD.PayoutSet(stranger);
        p.setPayout(stranger);
        vm.stopPrank();
        assertEq(p.payout(), stranger);
    }

    function test_artistTransfer_isTwoStep() public {
        address next = makeAddr("next");
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.transferArtist(next);

        vm.expectEmit();
        emit ITBD.ArtistTransferStarted(artist, next);
        vm.prank(artist);
        p.transferArtist(next);
        assertEq(p.pendingArtist(), next);
        assertEq(p.artist(), artist, "nothing changes until accepted");

        vm.prank(stranger);
        vm.expectRevert(ITBD.NotPendingArtist.selector);
        p.acceptArtist();

        vm.expectEmit();
        emit ITBD.ArtistTransferred(artist, next);
        vm.prank(next);
        p.acceptArtist();
        assertEq(p.artist(), next);
        assertEq(p.owner(), next);
        assertEq(p.pendingArtist(), address(0));
        assertEq(p.payout(), payout, "the payout address does not follow the role");

        vm.prank(artist);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.note("old artist", "");
    }

    function test_artistTransfer_canBeCancelled() public {
        address next = makeAddr("next");
        vm.startPrank(artist);
        p.transferArtist(next);
        p.transferArtist(address(0));
        vm.stopPrank();
        vm.prank(next);
        vm.expectRevert(ITBD.NotPendingArtist.selector);
        p.acceptArtist();
    }

    function test_royalty_fixedRateToPayout() public {
        (address to, uint256 amount) = p.royaltyInfo(1, 1 ether);
        assertEq(to, payout);
        assertEq(amount, 0.05 ether);
        vm.prank(artist);
        p.setPayout(stranger);
        (to,) = p.royaltyInfo(1, 1 ether);
        assertEq(to, stranger);
    }

    function test_supportsInterface() public view {
        assertTrue(p.supportsInterface(type(IERC721).interfaceId));
        assertTrue(p.supportsInterface(type(IERC2981).interfaceId));
        assertTrue(p.supportsInterface(0x49064906)); // ERC4906
        assertTrue(p.supportsInterface(0x01ffc9a7)); // ERC165
        assertTrue(p.supportsInterface(0x5b5e139f)); // ERC721Metadata
        assertTrue(p.supportsInterface(0x88495fe7)); // draft ERC-8060, IERC721Value
        assertFalse(p.supportsInterface(0xffffffff));
    }

    function test_views_areZeroBeforeFinalizeAndAfterFailure() public {
        _mintEach(p, 9);
        assertEq(p.exitValue(), 0);
        assertEq(p.openSpots(), 0);
        assertEq(p.publicCapacity(), 0);
        assertEq(p.claimable(), 0);
        vm.warp(uint256(p.windowEnd()) + 1);
        assertEq(p.exitValue(), 0, "closed but not finalized");
        assertEq(p.openSpots(), 0);
        p.finalize();
        assertTrue(p.failed());
        vm.prank(_holder(1));
        p.refund(1);
        assertEq(p.exitValue(), 0, "failed");
        assertEq(p.openSpots(), 0, "a refunded copy is not a remint spot");
        assertEq(p.publicCapacity(), 0);
        assertEq(p.streamEnd(), 0);
    }

    function test_valueOf_revertsForMissingToken() public {
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        p.valueOf(1);
        assertFalse(p.isEarly(1));
    }

    function test_plainEthIsRejected() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(p).call{value: 1}("");
        assertFalse(ok);
    }

    // ── stateless fuzz ──────────────────────────────────────────────────────

    /// @dev The exit value never rises, never exceeds the locked part, and
    ///      is zero from the end of the stream on.
    function testFuzz_exitValueOnlyFalls(uint256 a, uint256 b) public {
        uint256 t0 = _fund(p, 12);
        a = bound(a, 0, 2 * uint256(STREAM));
        b = bound(b, a, 2 * uint256(STREAM));
        vm.warp(t0 + a);
        uint256 va = p.exitValue();
        vm.warp(t0 + b);
        uint256 vb = p.exitValue();
        assertLe(vb, va);
        assertLe(va, p.lockedPerToken());
        if (a >= STREAM) assertEq(va, 0);
        else assertGt(va, 0);
    }

    /// @dev Any mix of exits and claims at any times conserves the early
    ///      money to the wei and leaves nothing stranded after the end.
    function testFuzz_exitsAndClaimsConserve(uint256 seed, uint8 exits, uint16 feeBps, uint256 price) public {
        feeBps = uint16(bound(feeBps, 0, 1000));
        price = bound(price, 1, 100 ether);
        ITBD.Terms memory t = _terms(feeBps);
        t.feeRecipient = feeTo;
        t.earlyPrice = price;
        t.minPublicPrice = price;
        TBD q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        uint256 n = bound(exits, 0, 12);

        uint256 holdersOut;
        uint256 at = t0;
        for (uint256 i = 1; i <= n; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            at += seed % (uint256(STREAM) / 8);
            vm.warp(at);
            if (seed & 1 == 1 && q.claimable() != 0) q.claim();
            if (q.exitValue() == 0) break;
            holdersOut += _exit(q, i);
            assertGe(q.held(), q.liveEarly() * q.exitValue(), "solvent");
        }
        vm.warp(t0 + STREAM);
        if (q.claimable() != 0) q.claim();
        if (q.feeOwed() != 0) q.claimFee();

        assertEq(q.held(), 0, "nothing stranded");
        assertEq(address(q).balance, 0);
        assertEq(12 * price, payout.balance + feeTo.balance + holdersOut, "conserved");
        assertEq(feeTo.balance, 12 * q.feePerToken());
    }
}
