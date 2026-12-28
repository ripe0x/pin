// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IERC721Errors} from "openzeppelin-contracts/contracts/interfaces/draft-IERC6093.sol";
import {IERC2981} from "openzeppelin-contracts/contracts/interfaces/IERC2981.sol";
import {IERC721} from "openzeppelin-contracts/contracts/token/ERC721/IERC721.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";

import {Initializable} from "openzeppelin-contracts/contracts/proxy/utils/Initializable.sol";

import {Premint} from "../../src/premint/Premint.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";
import {RejectingReceiver} from "./mocks/PremintMocks.sol";

contract PremintTest is PremintBase {
    Premint internal p;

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
        assertEq(p.noticeLength(), NOTICE);
        assertEq(p.advanceBps(), 4000);
        assertEq(p.feeBps(), 300);
        assertEq(p.royaltyBps(), 500);
        assertEq(p.nextId(), 1);
        assertEq(uint8(p.state()), uint8(IPremint.State.Open));
    }

    function test_constructor_payoutDefaultsToArtist() public {
        IPremint.Terms memory t = _terms(300);
        t.payout = address(0);
        assertEq(_deploy(t).payout(), artist);
    }

    function test_constructor_futureWindowStartIsKept() public {
        IPremint.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 3 days);
        Premint q = _deploy(t);
        assertEq(q.windowStart(), block.timestamp + 3 days);
        assertEq(q.windowEnd(), block.timestamp + 3 days + WINDOW);
        assertEq(uint8(q.state()), uint8(IPremint.State.Pending));
    }

    function test_constructor_pastWindowStartClampsToNow() public {
        vm.warp(1_000_000);
        IPremint.Terms memory t = _terms(300);
        t.windowStart = 5;
        assertEq(_deploy(t).windowStart(), 1_000_000);
    }

    function test_constructor_perTokenPartsRoundDown() public {
        IPremint.Terms memory t = _terms(250);
        t.earlyPrice = 10_001;
        Premint q = _deploy(t);
        assertEq(q.advancePerToken(), 4000);
        assertEq(q.feePerToken(), 250);
        assertEq(q.lockedPerToken(), 5751);
    }

    function test_constructor_rejectsBadTerms() public {
        IPremint.Terms memory t = _terms(300);
        t.artist = address(0);
        Premint fresh = _clone();
        vm.expectRevert(IPremint.ZeroAddress.selector);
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
        IPremint.Terms memory t = _terms(300);
        t.advanceBps = 9699; // one bp left to stream
        t.royaltyBps = 5000;
        t.earlyPrice = type(uint128).max;
        t.minPublicPrice = type(uint128).max;
        t.windowLength = 36_500 days;
        t.streamLength = 36_500 days;
        t.noticeLength = type(uint64).max;
        t.minCopies = 20;
        t.cap = 20; // the edition can be entirely early
        Premint q = _deploy(t);
        assertGt(q.lockedPerToken(), 0);
        assertEq(q.cap(), 20);
    }

    function test_initialize_setsTheStartingRenderer() public {
        Premint q = _clone();
        address start = makeAddr("starting renderer");
        vm.expectEmit();
        emit IPremint.ArtistTransferred(address(0), artist);
        vm.expectEmit();
        emit IPremint.PayoutSet(payout);
        vm.expectEmit();
        emit IPremint.RendererSet(start);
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
        Premint q = _clone();
        q.initialize(_terms(300), address(0));
        IPremint.Terms memory other = _terms(300);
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

    function _expectInvalid(IPremint.Terms memory t) internal {
        Premint fresh = _clone();
        vm.expectRevert(IPremint.InvalidTerms.selector);
        fresh.initialize(t, address(0));
    }

    // ── mint ────────────────────────────────────────────────────────────────

    function test_mint_mintsSequentialIdsAndHoldsEth() public {
        address a = _holder(1);
        vm.deal(a, 1 ether);
        vm.expectEmit();
        emit IPremint.EarlyMinted(a, 1, 3);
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
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.mint{value: PRICE - 1}(1);
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.mint{value: PRICE + 1}(1);
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.mint{value: PRICE}(2);
        vm.expectRevert(IPremint.ZeroQuantity.selector);
        p.mint{value: 0}(0);
        vm.stopPrank();
    }

    function test_mint_respectsEarlyLimit() public {
        _mintEach(p, 19);
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);
        vm.expectRevert(IPremint.EarlyLimitReached.selector);
        p.mint{value: 2 * PRICE}(2);
        p.mint{value: PRICE}(1);
        vm.expectRevert(IPremint.EarlyLimitReached.selector);
        p.mint{value: PRICE}(1);
        vm.stopPrank();
        assertEq(uint8(p.state()), uint8(IPremint.State.Closed), "sold out closes the window");
    }

    function test_mint_windowEdges() public {
        IPremint.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 100);
        Premint q = _deploy(t);
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);

        vm.warp(q.windowStart() - 1);
        vm.expectRevert(IPremint.WindowNotOpen.selector);
        q.mint{value: PRICE}(1);

        vm.warp(q.windowStart());
        q.mint{value: PRICE}(1);

        vm.warp(q.windowEnd());
        assertEq(uint8(q.state()), uint8(IPremint.State.Open));
        q.mint{value: PRICE}(1);

        vm.warp(uint256(q.windowEnd()) + 1);
        assertEq(uint8(q.state()), uint8(IPremint.State.Closed));
        vm.expectRevert(IPremint.WindowNotOpen.selector);
        q.mint{value: PRICE}(1);
        vm.stopPrank();
    }

    function test_mint_closedOnceFinalizedEvenInsideWindow() public {
        _mintEach(p, 20);
        p.finalize(); // sold out: finalize is allowed inside the window
        assertLe(block.timestamp, p.windowEnd());
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(IPremint.WindowNotOpen.selector);
        p.mint{value: PRICE}(1);
    }

    // ── wallet limit ────────────────────────────────────────────────────────

    function test_walletLimit_countsAcrossAllThreeMintPaths() public {
        IPremint.Terms memory t = _terms(300);
        t.maxPerAddress = 3;
        Premint q = _deploy(t);
        address a = _holder(1);
        vm.deal(a, 10 ether);

        vm.startPrank(a);
        vm.expectRevert(IPremint.WalletLimitReached.selector);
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
        vm.expectRevert(IPremint.WalletLimitReached.selector);
        q.mintPublic{value: 2 * FLOOR}(2);
        q.mintPublic{value: FLOOR}(1); // third
        vm.expectRevert(IPremint.WalletLimitReached.selector);
        q.mintPublic{value: FLOOR}(1);
        vm.stopPrank();
        assertEq(q.mintedBy(a), 3);
    }

    function test_walletLimit_remintBlockedAtLimit() public {
        IPremint.Terms memory t = _terms(300);
        t.maxPerAddress = 1;
        Premint q = _deploy(t);
        _fund(q, 10);
        _exit(q, 2);
        address a = _holder(1);
        vm.deal(a, PRICE);
        vm.prank(a);
        vm.expectRevert(IPremint.WalletLimitReached.selector);
        q.remint{value: PRICE}();
    }

    // ── finalize ────────────────────────────────────────────────────────────

    function test_finalize_revertsWhileWindowOpen() public {
        _mintEach(p, 12);
        vm.expectRevert(IPremint.WindowStillOpen.selector);
        p.finalize();
        vm.warp(p.windowEnd());
        vm.expectRevert(IPremint.WindowStillOpen.selector);
        p.finalize();
    }

    function test_finalize_successStartsStreamAndBooksFee() public {
        _mintEach(p, 12);
        vm.warp(uint256(p.windowEnd()) + 1);
        uint64 nowTs = uint64(block.timestamp);
        vm.expectEmit();
        emit IPremint.Finalized(true, 12, 30, nowTs, nowTs + STREAM);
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
        assertEq(uint8(p.state()), uint8(IPremint.State.Streaming));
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
        emit IPremint.Finalized(false, 9, 30, 0, 0);
        p.finalize();
        assertTrue(p.failed());
        assertEq(uint8(p.state()), uint8(IPremint.State.Failed));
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
        vm.expectRevert(IPremint.AlreadyFinalized.selector);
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
        emit IPremint.Refunded(4, h, PRICE);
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
        vm.expectRevert(IPremint.NotFailed.selector);
        p.refund(1);
        vm.expectRevert(IPremint.NotFailed.selector);
        p.refundBatch(new uint256[](0));

        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotTokenOwner.selector);
        p.refund(1);
    }

    function test_refund_notAvailableAfterSuccess() public {
        _fund(p, 12);
        vm.prank(_holder(1));
        vm.expectRevert(IPremint.NotFailed.selector);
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
        vm.expectRevert(IPremint.NotTokenOwner.selector);
        p.refund(1);
        vm.prank(stranger);
        p.refund(1);
        assertEq(stranger.balance, PRICE);
    }

    function test_refundBatch_anyoneCanPushRefundsAndBurnedIdsAreSkipped() public {
        _fund(p, 9);
        vm.prank(_holder(2));
        p.refund(2);

        uint256[] memory ids = new uint256[](5);
        ids[0] = 1;
        ids[1] = 2; // already refunded
        ids[2] = 3;
        ids[3] = 999; // never existed
        ids[4] = 1; // duplicate
        vm.prank(stranger);
        p.refundBatch(ids);
        assertEq(_holder(1).balance, PRICE);
        assertEq(_holder(2).balance, PRICE);
        assertEq(_holder(3).balance, PRICE);
        assertEq(p.liveEarly(), 6);
        assertEq(p.held(), 6 * PRICE);
    }

    function test_failedRaise_paysArtistAndFeeNothingEver() public {
        _fund(p, 9);
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claim();
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claimFee();
        vm.warp(block.timestamp + 10 * STREAM);
        assertEq(p.claimable(), 0);
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claim();

        uint256[] memory ids = new uint256[](9);
        for (uint256 i = 0; i < 9; i++) {
            ids[i] = i + 1;
        }
        p.refundBatch(ids);
        assertEq(address(p).balance, 0);
        assertEq(p.held(), 0);
        assertEq(payout.balance, 0);
        assertEq(feeTo.balance, 0);
    }

    function test_failedRaise_blocksEverythingElse() public {
        _fund(p, 9);
        vm.prank(_holder(1));
        vm.expectRevert(IPremint.NotFunded.selector);
        p.exit(1);
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotFunded.selector);
        p.remint{value: PRICE}();
        vm.startPrank(artist);
        vm.expectRevert(IPremint.NotFunded.selector);
        p.lastCall();
        vm.expectRevert(IPremint.NotFunded.selector);
        p.openPublic(FLOOR);
        vm.stopPrank();
        assertEq(p.openSpots(), 0);
        assertEq(p.publicCapacity(), 0);
    }

    function test_refund_reachesReceiverThatRejectsEth() public {
        RejectingReceiver r = new RejectingReceiver();
        _mintEach(p, 8);
        vm.deal(address(r), PRICE);
        vm.prank(address(r));
        p.mint{value: PRICE}(1); // id 9
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256[] memory ids = new uint256[](1);
        ids[0] = 9;
        p.refundBatch(ids);
        assertEq(address(r).balance, PRICE, "refund is forced through");
    }

    // ── exit ────────────────────────────────────────────────────────────────

    function test_exit_notBeforeFinalize() public {
        _mintEach(p, 12);
        vm.prank(_holder(1));
        vm.expectRevert(IPremint.NotFunded.selector);
        p.exit(1);
    }

    function test_exit_onlyHolderNotApproved() public {
        _fund(p, 12);
        address h = _holder(1);
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotTokenOwner.selector);
        p.exit(1);
        vm.prank(h);
        p.approve(stranger, 1);
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotTokenOwner.selector);
        p.exit(1);
    }

    function test_exit_paysUnstreamedAndBurns() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM / 2);
        address h = _holder(5);
        vm.expectEmit();
        emit IPremint.Exited(5, h, 0.01425 ether);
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
        vm.expectRevert(IPremint.NothingToExit.selector);
        p.exit(3);
        assertEq(uint8(p.state()), uint8(IPremint.State.Ended));
    }

    function test_exit_valueFollowsTheToken() public {
        uint256 t0 = _fund(p, 12);
        address h = _holder(1);
        vm.prank(h);
        p.safeTransferFrom(h, stranger, 1);
        vm.warp(t0 + STREAM / 4);
        vm.prank(h);
        vm.expectRevert(IPremint.NotTokenOwner.selector);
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
        vm.expectRevert(IPremint.NotEarly.selector);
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
        vm.expectRevert(IPremint.NoOpenSpot.selector);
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
        vm.expectRevert(IPremint.NoOpenSpot.selector);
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
        emit IPremint.Reminted(13, stranger, 0.01425 ether);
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
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.remint{value: PRICE - 1}();
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.remint{value: PRICE + 1}();
        vm.stopPrank();
    }

    function test_remint_notBeforeFinalize() public {
        _mintEach(p, 12);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotFunded.selector);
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
        vm.expectRevert(IPremint.RemintClosed.selector);
        p.remint{value: PRICE}();
    }

    function test_remint_closesAtLastCall() public {
        _fund(p, 12);
        _exit(p, 1);
        vm.prank(artist);
        p.lastCall();
        assertGt(p.exitValue(), 0, "exits are still open inside the notice");
        assertEq(p.openSpots(), 0);
        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(IPremint.RemintClosed.selector);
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
        vm.expectRevert(IPremint.RemintClosed.selector);
        p.remint{value: PRICE}();
    }

    // ── claim ───────────────────────────────────────────────────────────────

    function test_claim_anyoneCanCallFundsGoToPayout() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM / 2);
        uint256 expected = 12 * 0.02 ether + 12 * 0.01425 ether;
        assertEq(p.claimable(), expected);
        vm.expectEmit();
        emit IPremint.Claimed(payout, expected, 0);
        vm.prank(stranger);
        assertEq(p.claim(), expected);
        assertEq(payout.balance, expected);
        assertEq(stranger.balance, 0);
        assertEq(p.claimable(), 0);
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claim();
    }

    function test_claim_noEthBeforeFinalize() public {
        _mintEach(p, 12);
        assertEq(p.claimable(), 0);
        vm.expectRevert(IPremint.NothingToClaim.selector);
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
        emit IPremint.FeeClaimed(feeTo, 12 * 0.0015 ether);
        vm.prank(stranger);
        assertEq(p.claimFee(), 12 * 0.0015 ether);
        assertEq(feeTo.balance, 12 * 0.0015 ether);
        assertEq(p.feeOwed(), 0);
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claimFee();
    }

    function test_claimFee_brokenRecipientCannotBlockAnything() public {
        RejectingReceiver r = new RejectingReceiver();
        IPremint.Terms memory t = _terms(300);
        t.feeRecipient = address(r);
        Premint q = _deploy(t);
        _fund(q, 12); // finalize makes no external call
        _exit(q, 1);
        _remint(q, stranger); // nor does remint
        q.claimFee();
        assertEq(address(r).balance, 13 * 0.0015 ether, "the fee is forced through");
    }

    function test_feeZero_booksNothing() public {
        Premint q = _deploy(_terms(0));
        _fund(q, 12);
        assertEq(q.feePerToken(), 0);
        assertEq(q.feeOwed(), 0);
        assertEq(q.lockedPerToken(), 0.03 ether);
        vm.expectRevert(IPremint.NothingToClaim.selector);
        q.claimFee();
    }

    // ── last call ───────────────────────────────────────────────────────────

    function test_lastCall_onlyArtistOnceWhileStreaming() public {
        _mintEach(p, 12);
        vm.prank(artist);
        vm.expectRevert(IPremint.NotFunded.selector);
        p.lastCall();

        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.lastCall();

        vm.startPrank(artist);
        p.lastCall();
        assertTrue(p.lastCalled());
        vm.expectRevert(IPremint.AlreadyCalled.selector);
        p.lastCall();
        vm.stopPrank();
    }

    function test_lastCall_notAfterTheStreamEnded() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM);
        vm.prank(artist);
        vm.expectRevert(IPremint.StreamOver.selector);
        p.lastCall();
    }

    function test_lastCall_noticeMidStreamKeepsTheCurveThenSettles() public {
        uint256 t0 = _fund(p, 12);
        p.claim();
        vm.warp(t0 + 100 days);
        vm.expectEmit();
        emit IPremint.LastCall(uint64(t0 + 100 days + NOTICE));
        vm.prank(artist);
        p.lastCall();
        assertEq(p.streamEnd(), t0 + 100 days + NOTICE);

        // inside the notice the exit value keeps falling on the original curve
        vm.warp(t0 + 107 days);
        uint256 onCurve = 0.0285 ether - (uint256(0.0285 ether) * 107 days) / STREAM;
        assertEq(p.exitValue(), onCurve);
        assertEq(_exit(p, 1), onCurve);

        // last second of the notice still pays
        vm.warp(t0 + 100 days + NOTICE - 1);
        assertGt(p.exitValue(), 0);
        _exit(p, 2);

        // notice over: exits closed, everything left is claimable
        vm.warp(t0 + 100 days + NOTICE);
        assertEq(p.exitValue(), 0);
        vm.prank(_holder(3));
        vm.expectRevert(IPremint.NothingToExit.selector);
        p.exit(3);
        assertEq(p.claimable(), p.held());
        p.claim();
        assertEq(p.held(), 0);
        assertEq(p.ownerOf(3), _holder(3), "the copy stays as the artwork");
    }

    function test_constructor_noticeHasAFloor() public {
        assertEq(p.MIN_NOTICE(), 7 days);
        IPremint.Terms memory t = _terms(300);
        t.noticeLength = 0;
        _expectInvalid(t);
        t.noticeLength = 7 days - 1;
        _expectInvalid(t);
        t.noticeLength = 7 days;
        assertEq(_deploy(t).noticeLength(), 7 days);
    }

    /// @dev The worst case for holders: last call in the very block the
    ///      raise is funded, with the shortest notice the contract allows.
    function test_lastCall_atOnceStillLeavesTheFullNotice() public {
        IPremint.Terms memory t = _terms(300);
        t.noticeLength = 7 days;
        Premint q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        uint256 locked = q.lockedPerToken();

        vm.prank(artist);
        q.lastCall();
        assertEq(q.streamEnd(), t0 + 7 days, "exits stay open the full notice");
        assertEq(q.earliestEnd(), t0 + 7 days);
        assertEq(uint8(q.state()), uint8(IPremint.State.Streaming));
        // Nothing jumped to the artist: still only the advance.
        assertEq(q.claimable(), 12 * 0.02 ether);
        assertEq(q.exitValue(), locked);

        // One second before the cutoff an exit still pays the curve value.
        vm.warp(t0 + 7 days - 1);
        uint256 value = locked - (locked * (7 days - 1)) / STREAM;
        assertEq(q.exitValue(), value);
        assertEq(_exit(q, 1), value);

        // At the cutoff exits are closed and the rest is the artist's.
        vm.warp(t0 + 7 days);
        assertEq(q.exitValue(), 0);
        assertEq(uint8(q.state()), uint8(IPremint.State.Ended));
        vm.prank(_holder(2));
        vm.expectRevert(IPremint.NothingToExit.selector);
        q.exit(2);
        q.claim();
        assertEq(payout.balance, 12 * (PRICE - 0.0015 ether) - value);
    }

    function test_lastCall_streamShorterThanTheNoticeJustRunsOut() public {
        IPremint.Terms memory t = _terms(300);
        t.streamLength = 3 days;
        t.noticeLength = 7 days;
        Premint q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        assertEq(q.earliestEnd(), t0 + 3 days);
        vm.prank(artist);
        q.lastCall();
        assertEq(q.streamEnd(), t0 + 3 days, "never extended, never cut short");
        vm.warp(t0 + 3 days - 1);
        assertGt(_exit(q, 1), 0);
        vm.warp(t0 + 3 days);
        vm.prank(_holder(2));
        vm.expectRevert(IPremint.NothingToExit.selector);
        q.exit(2);
    }

    function test_lastCall_withLessThanTheNoticeLeftChangesNothing() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM - NOTICE + 1);
        assertEq(p.earliestEnd(), t0 + STREAM);
        vm.prank(artist);
        p.lastCall();
        assertEq(p.streamEnd(), t0 + STREAM);
        assertEq(p.earliestEnd(), t0 + STREAM);
    }

    function test_lastCall_withExactlyTheNoticeLeftChangesNothing() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM - NOTICE);
        vm.prank(artist);
        p.lastCall();
        assertEq(p.streamEnd(), t0 + STREAM);
    }

    function test_earliestEnd_tracksTheSoonestPossibleCutoff() public {
        assertEq(p.earliestEnd(), 0, "nothing to end before the raise is funded");
        uint256 t0 = _fund(p, 12);
        assertEq(p.earliestEnd(), t0 + NOTICE, "a last call right now");
        vm.warp(t0 + 100 days);
        assertEq(p.earliestEnd(), t0 + 100 days + NOTICE);
        vm.prank(artist);
        p.lastCall();
        uint256 end = t0 + 100 days + NOTICE;
        assertEq(p.streamEnd(), end);
        vm.warp(t0 + 105 days);
        assertEq(p.earliestEnd(), end, "fixed once called");
        vm.warp(end + 30 days);
        assertEq(p.earliestEnd(), end);
    }

    function test_earliestEnd_zeroAfterAFailedRaise() public {
        _mintEach(p, 3);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertEq(p.earliestEnd(), 0);
    }

    function test_constructor_publicFloorCannotUndercutTheEarlyPrice() public {
        IPremint.Terms memory t = _terms(300);
        t.minPublicPrice = PRICE - 1;
        _expectInvalid(t);
        t.minPublicPrice = 0;
        _expectInvalid(t);
        t.minPublicPrice = PRICE;
        Premint q = _deploy(t);
        assertEq(q.minPublicPrice(), PRICE, "equal is allowed");
        _fund(q, 12);
        vm.startPrank(artist);
        vm.expectRevert(IPremint.BelowFloor.selector);
        q.openPublic(PRICE - 1);
        q.openPublic(PRICE);
        vm.stopPrank();
        assertEq(q.publicPrice(), PRICE);
        t.minPublicPrice = PRICE + 1;
        assertEq(_deploy(t).minPublicPrice(), PRICE + 1, "above promises a discount");
    }

    function test_constructor_scheduledStartIsBounded() public {
        IPremint.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 36_500 days + 1);
        _expectInvalid(t);
        t.windowStart = uint64(block.timestamp + 36_500 days);
        Premint q = _deploy(t);
        assertEq(q.windowStart(), block.timestamp + 36_500 days);
    }

    function test_lastCall_hugeNoticeCannotOverflow() public {
        IPremint.Terms memory t = _terms(300);
        t.noticeLength = type(uint64).max;
        Premint q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        vm.prank(artist);
        q.lastCall();
        assertEq(q.streamEnd(), t0 + STREAM);
        assertGt(q.exitValue(), 0);
    }

    function test_finalize_longestTermsStillFinalizeAndStream() public {
        IPremint.Terms memory t = _terms(300);
        t.windowLength = 36_500 days;
        t.streamLength = 36_500 days;
        Premint q = _deploy(t);
        uint256 t0 = _fund(q, 12);
        assertEq(q.streamEnd(), t0 + 36_500 days);
        vm.warp(t0 + 36_500 days - 1);
        assertGt(_exit(q, 1), 0);
        vm.warp(t0 + 36_500 days);
        q.claim();
        assertEq(q.held(), 0);
    }

    function test_lastCall_neverExtendsTheStream() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + STREAM - 3 days); // 3 days left, notice is 14
        vm.prank(artist);
        p.lastCall();
        assertEq(p.streamEnd(), t0 + STREAM, "the end did not move");
        vm.warp(t0 + STREAM);
        assertEq(p.exitValue(), 0);
    }

    // ── public sale ─────────────────────────────────────────────────────────

    function test_openPublic_onlyArtistOnceAtOrAboveFloor() public {
        _mintEach(p, 12);
        vm.prank(artist);
        vm.expectRevert(IPremint.NotFunded.selector);
        p.openPublic(FLOOR);

        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.openPublic(FLOOR);

        vm.startPrank(artist);
        vm.expectRevert(IPremint.BelowFloor.selector);
        p.openPublic(FLOOR - 1);
        vm.expectEmit();
        emit IPremint.PublicOpened(FLOOR, 13);
        p.openPublic(FLOOR);
        assertTrue(p.publicOpen());
        assertEq(p.publicPrice(), FLOOR);
        assertEq(p.firstPublicId(), 13);
        vm.expectRevert(IPremint.PublicAlreadyOpen.selector);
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

        Premint q = _deploy(_terms(300));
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
        vm.expectRevert(IPremint.PublicNotOpen.selector);
        p.mintPublic{value: FLOOR}(1);

        vm.prank(artist);
        p.openPublic(0.12 ether);
        assertEq(p.publicCapacity(), 18);
        vm.startPrank(stranger);
        vm.expectRevert(IPremint.ZeroQuantity.selector);
        p.mintPublic{value: 0}(0);
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.mintPublic{value: 0.12 ether - 1}(1);
        vm.expectRevert(IPremint.WrongPayment.selector);
        p.mintPublic{value: FLOOR}(1);
        vm.expectRevert(IPremint.CapReached.selector);
        p.mintPublic{value: 19 * 0.12 ether}(19);

        vm.expectEmit();
        emit IPremint.PublicMinted(stranger, 13, 18);
        assertEq(p.mintPublic{value: 18 * 0.12 ether}(18), 13);
        vm.expectRevert(IPremint.CapReached.selector);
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
        emit IPremint.Claimed(payout, 0, net);
        p.claim();
        assertEq(p.publicProceeds(), 0);
        assertEq(p.held(), held);
    }

    // ── the fee on the public sale ──────────────────────────────────────────

    function test_constructor_feeHasACap() public {
        assertEq(p.MAX_FEE_BPS(), 1000);
        IPremint.Terms memory t = _terms(1001);
        _expectInvalid(t);
        t = _terms(1000);
        Premint q = _deploy(t);
        assertEq(q.feeBps(), 1000);
        assertEq(q.feePerToken(), PRICE / 10);
    }

    function test_publicFee_isFixedWhenTheSaleOpens() public {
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
        Premint q = _deploy(_terms(0));
        _fund(q, 12);
        vm.prank(artist);
        q.openPublic(0.12 ether);
        assertEq(q.publicFeePerToken(), 0);
        _mintPublic(q, stranger, 5);
        assertEq(q.publicProceeds(), 5 * 0.12 ether, "the whole price is the artist's");
        assertEq(q.feeOwed(), 0);
        vm.expectRevert(IPremint.NothingToClaim.selector);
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
        IPremint.Terms memory t = _terms(1000);
        t.earlyPrice = 19;
        t.minPublicPrice = 19;
        Premint q = _deploy(t);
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
        IPremint.Terms memory t = _terms(300);
        t.cap = 20;
        Premint q = _deploy(t);
        _mintEach(q, 20);
        q.finalize();
        vm.prank(artist);
        q.openPublic(FLOOR);
        assertEq(q.publicCapacity(), 0);
        vm.deal(stranger, FLOOR);
        vm.prank(stranger);
        vm.expectRevert(IPremint.CapReached.selector);
        q.mintPublic{value: FLOOR}(1);
    }

    // ── uncapped window ─────────────────────────────────────────────────────

    function _uncapped(uint256 allotment) internal view returns (IPremint.Terms memory t) {
        t = _terms(300);
        t.earlyLimit = 0;
        t.cap = 0;
        t.publicAllotment = allotment;
    }

    function test_uncapped_capIsFixedAtFinalize() public {
        Premint q = _deploy(_uncapped(5));
        assertEq(q.cap(), 0);
        _mintEach(q, 37);
        assertEq(uint8(q.state()), uint8(IPremint.State.Open), "an uncapped window cannot sell out");
        vm.expectRevert(IPremint.WindowStillOpen.selector);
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
        vm.expectRevert(IPremint.CapReached.selector);
        q.mintPublic{value: FLOOR}(1);
    }

    function test_uncapped_noAllotmentMeansTheEditionIsWhoeverFundedIt() public {
        Premint q = _deploy(_uncapped(0));
        _fund(q, 15);
        assertEq(q.cap(), 15);
        assertEq(q.publicCapacity(), 0);
    }

    function test_uncapped_largestAllotmentStillFinalizes() public {
        Premint q = _deploy(_uncapped(type(uint128).max));
        _fund(q, 12);
        assertFalse(q.failed());
        assertEq(q.cap(), uint256(type(uint128).max) + 12);
        vm.prank(artist);
        q.openPublic(FLOOR);
        assertEq(q.publicCapacity(), type(uint128).max);
    }

    function test_uncapped_failedRaiseLeavesCapUnset() public {
        Premint q = _deploy(_uncapped(5));
        _fund(q, 9);
        assertTrue(q.failed());
        assertEq(q.cap(), 0);
    }

    // ── art, notes, roles ───────────────────────────────────────────────────

    function test_tokenURI_fallbackWhenNoRenderer() public {
        _mintEach(p, 1);
        assertEq(p.tokenURI(1), 'data:application/json;utf8,{"name":"Future Work #1"}');
        assertEq(p.contractURI(), 'data:application/json;utf8,{"name":"Future Work"}');
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 2));
        p.tokenURI(2);
    }

    function test_tokenURI_fallbackEscapesTheName() public {
        IPremint.Terms memory t = _terms(300);
        t.name = 'a "quoted" \\ name';
        Premint q = _deploy(t);
        _mintEach(q, 1);
        assertEq(q.tokenURI(1), 'data:application/json;utf8,{"name":"a \\"quoted\\" \\\\ name #1"}');
    }

    function test_note_onlyArtistCountsAndTimestamps() public {
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.note("hi", "");

        vm.warp(block.timestamp + 5 days);
        vm.expectEmit();
        emit IPremint.Note(0, artist, "still drawing", "ipfs://cid");
        vm.prank(artist);
        p.note("still drawing", "ipfs://cid");
        assertEq(p.noteCount(), 1);
        assertEq(p.lastNoteAt(), block.timestamp);

        vm.warp(block.timestamp + 1 days);
        vm.expectEmit();
        emit IPremint.Note(1, artist, "", "");
        vm.prank(artist);
        p.note("", "");
        assertEq(p.noteCount(), 2);
        assertEq(p.lastNoteAt(), block.timestamp);
    }

    function test_setPayout_onlyArtistNonZero() public {
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.setPayout(stranger);
        vm.startPrank(artist);
        vm.expectRevert(IPremint.ZeroAddress.selector);
        p.setPayout(address(0));
        vm.expectEmit();
        emit IPremint.PayoutSet(stranger);
        p.setPayout(stranger);
        vm.stopPrank();
        assertEq(p.payout(), stranger);
    }

    function test_artistTransfer_isTwoStep() public {
        address next = makeAddr("next");
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.transferArtist(next);

        vm.expectEmit();
        emit IPremint.ArtistTransferStarted(artist, next);
        vm.prank(artist);
        p.transferArtist(next);
        assertEq(p.pendingArtist(), next);
        assertEq(p.artist(), artist, "nothing changes until accepted");

        vm.prank(stranger);
        vm.expectRevert(IPremint.NotPendingArtist.selector);
        p.acceptArtist();

        vm.expectEmit();
        emit IPremint.ArtistTransferred(artist, next);
        vm.prank(next);
        p.acceptArtist();
        assertEq(p.artist(), next);
        assertEq(p.owner(), next);
        assertEq(p.pendingArtist(), address(0));
        assertEq(p.payout(), payout, "the payout address does not follow the role");

        vm.prank(artist);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.note("old artist", "");
    }

    function test_artistTransfer_canBeCancelled() public {
        address next = makeAddr("next");
        vm.startPrank(artist);
        p.transferArtist(next);
        p.transferArtist(address(0));
        vm.stopPrank();
        vm.prank(next);
        vm.expectRevert(IPremint.NotPendingArtist.selector);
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
        IPremint.Terms memory t = _terms(feeBps);
        t.feeRecipient = feeTo;
        t.earlyPrice = price;
        t.minPublicPrice = price;
        Premint q = _deploy(t);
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
