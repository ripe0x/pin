// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IERC721Errors} from "openzeppelin-contracts/contracts/interfaces/draft-IERC6093.sol";

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";

/// @dev Stands in for anything that buys on someone's behalf: a market
///      action account, a relayer, a checkout contract. It cannot receive
///      ETH and has no way to move a token it ends up holding.
contract Router {
    function early(TBD p, uint256 quantity, address to) external payable returns (uint256) {
        return p.mintTo{value: msg.value}(quantity, to);
    }

    function earlyToSelf(TBD p, uint256 quantity) external payable returns (uint256) {
        return p.mint{value: msg.value}(quantity);
    }

    function fill(TBD p, address to) external payable returns (uint256) {
        return p.remintTo{value: msg.value}(to);
    }

    function publicSale(TBD p, uint256 quantity, address to) external payable returns (uint256) {
        return p.mintPublicTo{value: msg.value}(quantity, to);
    }
}

/// @notice The recipient forms of every mint path: `mintTo`, `remintTo`
///         and `mintPublicTo`. The caller pays, the recipient gets the copy
///         and the wallet limit counts against the recipient.
contract TBDRecipientTest is TBDBase {
    TBD internal p;
    address internal payer = makeAddr("payer");
    address internal friend = makeAddr("friend");

    function setUp() public {
        p = _deploy(_terms(300));
        vm.deal(payer, 100 ether);
    }

    // ── mintTo ──────────────────────────────────────────────────────────────

    function test_mintTo_copiesGoToTheRecipientAndThePayerHoldsNothing() public {
        vm.expectEmit();
        emit ITBD.EarlyMinted(friend, 1, 3);
        vm.prank(payer);
        uint256 firstId = p.mintTo{value: 3 * PRICE}(3, friend);

        assertEq(firstId, 1);
        for (uint256 id = 1; id <= 3; id++) {
            assertEq(p.ownerOf(id), friend);
        }
        assertEq(p.balanceOf(friend), 3);
        assertEq(p.balanceOf(payer), 0);
        assertEq(p.mintedBy(friend), 3, "counted against the recipient");
        assertEq(p.mintedBy(payer), 0, "not against the payer");
        assertEq(p.held(), 3 * PRICE);
        assertEq(p.earlyMinted(), 3);
        assertEq(p.liveEarly(), 3);
        assertEq(p.nextId(), 4);
        assertEq(payer.balance, 100 ether - 3 * PRICE);
    }

    function test_mintTo_toYourselfIsMint() public {
        vm.prank(payer);
        assertEq(p.mintTo{value: PRICE}(1, payer), 1);
        vm.prank(payer);
        assertEq(p.mint{value: PRICE}(1), 2);
        assertEq(p.balanceOf(payer), 2);
        assertEq(p.mintedBy(payer), 2);
    }

    function test_mintTo_hasEveryPreconditionOfMint() public {
        TBD inactive = _deployInactive(_terms(300));
        vm.startPrank(payer);
        vm.expectRevert(ITBD.NotActivated.selector);
        inactive.mintTo{value: PRICE}(1, friend);

        vm.expectRevert(ITBD.ZeroQuantity.selector);
        p.mintTo(0, friend);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintTo{value: PRICE - 1}(1, friend);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintTo{value: PRICE}(2, friend);
        vm.expectRevert(ITBD.EarlyLimitReached.selector);
        p.mintTo{value: 21 * PRICE}(21, friend);
        p.mintTo{value: 20 * PRICE}(20, friend);
        vm.stopPrank();

        ITBD.Terms memory t = _terms(300);
        t.windowStart = uint64(block.timestamp + 1 days);
        TBD later = _deploy(t);
        vm.startPrank(payer);
        vm.expectRevert(ITBD.WindowNotOpen.selector);
        later.mintTo{value: PRICE}(1, friend);
        vm.warp(uint256(later.windowEnd()) + 1);
        vm.expectRevert(ITBD.WindowNotOpen.selector);
        later.mintTo{value: PRICE}(1, friend);
        vm.stopPrank();
    }

    function test_mintTo_zeroRecipientReverts() public {
        vm.startPrank(payer);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        p.mintTo{value: PRICE}(1, address(0));
        vm.stopPrank();
        assertEq(p.held(), 0);
        assertEq(p.nextId(), 1);
        assertEq(address(p).balance, 0);
    }

    function test_mintTo_walletLimitCountsTheRecipient() public {
        ITBD.Terms memory t = _terms(300);
        t.maxPerAddress = 2;
        TBD q = _deploy(t);
        vm.deal(friend, 1 ether);

        vm.prank(payer);
        q.mintTo{value: 2 * PRICE}(2, friend);

        // The recipient is full, whoever pays.
        vm.prank(payer);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mintTo{value: PRICE}(1, friend);
        vm.prank(friend);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mint{value: PRICE}(1);

        // The payer's own allowance is untouched by what they gave away.
        vm.startPrank(payer);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mint{value: 3 * PRICE}(3);
        q.mint{value: 2 * PRICE}(2);
        // Full themselves, they can still buy for someone with room.
        q.mintTo{value: PRICE}(1, stranger);
        vm.stopPrank();
        assertEq(q.mintedBy(friend), 2);
        assertEq(q.mintedBy(payer), 2);
        assertEq(q.mintedBy(stranger), 1);
    }

    function test_mintTo_theRecipientOwnsTheExitNotThePayer() public {
        vm.prank(payer);
        p.mintTo{value: 12 * PRICE}(12, friend);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        vm.warp(block.timestamp + 100 days);

        vm.prank(payer);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.exit(1);

        uint256 value = p.exitValue();
        vm.prank(friend);
        assertEq(p.exit(1), value);
        assertEq(friend.balance, value);
    }

    function test_mintTo_aFailedRaiseRefundsTheHolderNotThePayer() public {
        vm.prank(payer);
        p.mintTo{value: 3 * PRICE}(3, friend);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertTrue(p.failed());

        vm.prank(payer);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refund(1);
        vm.prank(friend);
        p.refund(1);
        assertEq(friend.balance, PRICE);
        assertEq(payer.balance, 100 ether - 3 * PRICE, "paying for a copy gives no claim on it");
    }

    // ── remintTo ────────────────────────────────────────────────────────────

    function test_remintTo_fillsTheSpotForTheRecipient() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 100 days);
        _exit(p, 3);
        uint256 heldBefore = p.held();
        uint256 feeBefore = p.feeOwed();

        vm.expectEmit();
        emit ITBD.Reminted(13, friend, p.exitValue());
        vm.prank(payer);
        uint256 id = p.remintTo{value: PRICE}(friend);

        assertEq(id, 13);
        assertEq(p.ownerOf(13), friend);
        assertEq(p.balanceOf(payer), 0);
        assertEq(p.mintedBy(friend), 1);
        assertEq(p.mintedBy(payer), 0);
        assertEq(p.liveEarly(), 12);
        assertEq(p.openSpots(), 0);
        assertEq(p.feeOwed(), feeBefore + p.feePerToken(), "the same fee as remint");
        assertEq(p.held(), heldBefore + PRICE - p.feePerToken(), "the same escrow as remint");
        assertEq(p.valueOf(13), p.valueOf(1), "worth what every early copy is worth");
    }

    function test_remintTo_hasEveryPreconditionOfRemint() public {
        _mintEach(p, 12);
        vm.startPrank(payer);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.remintTo{value: PRICE}(friend);
        vm.stopPrank();
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();

        vm.startPrank(payer);
        vm.expectRevert(ITBD.NoOpenSpot.selector);
        p.remintTo{value: PRICE}(friend);
        vm.stopPrank();

        _exit(p, 1);
        _exit(p, 2);
        vm.startPrank(payer);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.remintTo{value: PRICE + 1}(friend);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        p.remintTo{value: PRICE}(address(0));
        p.remintTo{value: PRICE}(friend);
        vm.stopPrank();

        vm.prank(artist);
        p.openPublic(FLOOR);
        vm.prank(payer);
        vm.expectRevert(ITBD.RemintClosed.selector);
        p.remintTo{value: PRICE}(friend);
    }

    function test_remintTo_walletLimitCountsTheRecipient() public {
        ITBD.Terms memory t = _terms(300);
        t.maxPerAddress = 1;
        TBD q = _deploy(t);
        _fund(q, 10);
        _exit(q, 2);
        _exit(q, 3);

        // Holder 1 already has their one. Nobody can buy them another.
        vm.prank(payer);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.remintTo{value: PRICE}(_holder(1));

        vm.startPrank(payer);
        q.remintTo{value: PRICE}(friend);
        // The payer has spent none of their own allowance.
        q.remint{value: PRICE}();
        vm.stopPrank();
        assertEq(q.mintedBy(friend), 1);
        assertEq(q.mintedBy(payer), 1);
    }

    // ── mintPublicTo ────────────────────────────────────────────────────────

    function test_mintPublicTo_copiesGoToTheRecipient() public {
        _fund(p, 12);
        vm.prank(artist);
        p.openPublic(0.12 ether);
        uint256 feeBefore = p.feeOwed();

        vm.expectEmit();
        emit ITBD.PublicMinted(friend, 13, 4);
        vm.prank(payer);
        uint256 firstId = p.mintPublicTo{value: 4 * 0.12 ether}(4, friend);

        assertEq(firstId, 13);
        assertEq(p.balanceOf(friend), 4);
        assertEq(p.balanceOf(payer), 0);
        assertEq(p.mintedBy(friend), 4);
        assertEq(p.mintedBy(payer), 0);
        assertEq(p.livePublic(), 4);
        assertEq(p.feeOwed(), feeBefore + 4 * 0.0036 ether);
        assertEq(p.publicProceeds(), 4 * (0.12 ether - 0.0036 ether));
        assertFalse(p.isEarly(13), "a public copy, whoever paid");
        assertEq(p.valueOf(13), 0);
    }

    function test_mintPublicTo_hasEveryPreconditionOfMintPublic() public {
        _fund(p, 12);
        vm.startPrank(payer);
        vm.expectRevert(ITBD.PublicNotOpen.selector);
        p.mintPublicTo{value: FLOOR}(1, friend);
        vm.stopPrank();

        vm.prank(artist);
        p.openPublic(FLOOR);
        vm.startPrank(payer);
        vm.expectRevert(ITBD.ZeroQuantity.selector);
        p.mintPublicTo(0, friend);
        vm.expectRevert(ITBD.WrongPayment.selector);
        p.mintPublicTo{value: FLOOR - 1}(1, friend);
        vm.expectRevert(ITBD.CapReached.selector);
        p.mintPublicTo{value: 19 * FLOOR}(19, friend);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(0)));
        p.mintPublicTo{value: FLOOR}(1, address(0));
        p.mintPublicTo{value: 18 * FLOOR}(18, friend);
        vm.stopPrank();
        assertEq(p.totalSupply(), 30);
    }

    function test_mintPublicTo_walletLimitCountsTheRecipient() public {
        ITBD.Terms memory t = _terms(300);
        t.maxPerAddress = 2;
        TBD q = _deploy(t);
        _fund(q, 12);
        vm.prank(artist);
        q.openPublic(FLOOR);

        vm.startPrank(payer);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mintPublicTo{value: 3 * FLOOR}(3, friend);
        q.mintPublicTo{value: 2 * FLOOR}(2, friend);
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mintPublicTo{value: FLOOR}(1, friend);
        // An early holder's lifetime count already includes their early copy.
        vm.expectRevert(ITBD.WalletLimitReached.selector);
        q.mintPublicTo{value: 2 * FLOOR}(2, _holder(1));
        q.mintPublicTo{value: FLOOR}(1, _holder(1));
        q.mintPublic{value: 2 * FLOOR}(2);
        vm.stopPrank();
        assertEq(q.mintedBy(friend), 2);
        assertEq(q.mintedBy(_holder(1)), 2);
        assertEq(q.mintedBy(payer), 2);
    }

    // ── a contract buying for someone ───────────────────────────────────────

    /// @dev The case the recipient forms exist for. A contract that buys
    ///      through `mint` keeps the copy and, if it cannot move tokens,
    ///      strands it. Through `mintTo` the copy reaches the person.
    function test_router_buysForABeneficiaryOnEveryPath() public {
        Router router = new Router();

        // Without a recipient the copy is stuck in the contract that paid.
        vm.prank(payer);
        router.earlyToSelf{value: PRICE}(p, 1);
        assertEq(p.ownerOf(1), address(router), "stranded");

        vm.prank(payer);
        assertEq(router.early{value: 11 * PRICE}(p, 11, friend), 2);
        assertEq(p.balanceOf(friend), 11);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();

        vm.warp(block.timestamp + 30 days);
        vm.prank(friend);
        p.exit(2);
        vm.prank(payer);
        assertEq(router.fill{value: PRICE}(p, friend), 13);
        assertEq(p.ownerOf(13), friend);

        vm.prank(artist);
        p.openPublic(FLOOR);
        vm.prank(payer);
        assertEq(router.publicSale{value: 2 * FLOOR}(p, 2, friend), 14);
        assertEq(p.ownerOf(14), friend);
        assertEq(p.ownerOf(15), friend);

        assertEq(p.balanceOf(address(router)), 1, "only the copy bought without a recipient");
        assertEq(p.mintedBy(address(router)), 1);
        assertEq(p.mintedBy(friend), 14);
        assertEq(address(router).balance, 0);

        // The beneficiary holds real, exitable copies.
        uint256 value = p.exitValue();
        vm.prank(friend);
        assertEq(p.exit(13), value);
    }

    // ── the recipient forms book exactly what the caller forms book ─────────

    function testFuzz_recipientFormsBookTheSameMoney(uint8 early, uint8 exits, uint8 sold, uint256 dt) public {
        early = uint8(bound(early, 10, 20));
        exits = uint8(bound(exits, 0, 5));
        sold = uint8(bound(sold, 0, 10));
        dt = bound(dt, 1, STREAM - 1);
        TBD a = _deploy(_terms(300));
        TBD b = _deploy(_terms(300));
        vm.deal(friend, 100 ether);

        vm.prank(friend);
        a.mint{value: early * PRICE}(early);
        vm.prank(payer);
        b.mintTo{value: early * PRICE}(early, friend);
        vm.warp(uint256(a.windowEnd()) + 1);
        a.finalize();
        b.finalize();

        vm.warp(block.timestamp + dt);
        for (uint256 id = 1; id <= exits; id++) {
            vm.startPrank(friend);
            a.exit(id);
            b.exit(id);
            a.remint{value: PRICE}();
            vm.stopPrank();
            vm.prank(payer);
            b.remintTo{value: PRICE}(friend);
        }
        vm.startPrank(artist);
        a.openPublic(0.13 ether);
        b.openPublic(0.13 ether);
        vm.stopPrank();
        if (sold != 0) {
            vm.prank(friend);
            a.mintPublic{value: uint256(sold) * 0.13 ether}(sold);
            vm.prank(payer);
            b.mintPublicTo{value: uint256(sold) * 0.13 ether}(sold, friend);
        }

        assertEq(a.held(), b.held(), "held");
        assertEq(a.feeOwed(), b.feeOwed(), "feeOwed");
        assertEq(a.publicProceeds(), b.publicProceeds(), "publicProceeds");
        assertEq(a.claimable(), b.claimable(), "claimable");
        assertEq(a.liveEarly(), b.liveEarly(), "liveEarly");
        assertEq(a.livePublic(), b.livePublic(), "livePublic");
        assertEq(a.nextId(), b.nextId(), "nextId");
        assertEq(a.balanceOf(friend), b.balanceOf(friend), "the same person holds the same copies");
        assertEq(a.mintedBy(friend), b.mintedBy(friend), "and the same count");
        assertEq(b.balanceOf(payer), 0);
        assertEq(b.mintedBy(payer), 0);
        assertEq(address(a).balance, address(b).balance, "balance");
    }
}
