// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";
import {Reenterer} from "./mocks/TBDMocks.sol";

/// @notice Every function that sends ETH hands control to the receiver.
///         These tests reenter from that callback and check the guard holds
///         and the ledger is untouched by the attempt.
contract TBDReentrancyTest is TBDBase {
    TBD internal p;
    Reenterer internal bad;
    bytes4 internal constant GUARD = bytes4(keccak256("ReentrancyGuardReentrantCall()"));

    function setUp() public {
        p = _deploy(_terms(300));
        bad = new Reenterer(address(p));
        vm.deal(address(bad), 10 ether);
    }

    /// @dev The attacker mints ids 1 and 2, ten holders mint the rest.
    function _fundWithAttacker() internal returns (uint256 t0) {
        bad.run{value: 2 * PRICE}(abi.encodeCall(TBD.mint, (2)));
        for (uint256 i = 3; i <= 12; i++) {
            address h = _holder(i);
            vm.deal(h, PRICE);
            vm.prank(h);
            p.mint{value: PRICE}(1);
        }
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        t0 = block.timestamp;
    }

    function _assertBlocked() internal view {
        assertTrue(bad.tried(), "callback ran");
        assertFalse(bad.innerOk(), "inner call must fail");
        assertEq(bad.innerError(), GUARD, "failed on the reentrancy guard");
    }

    function test_mint_makesNoCallback() public {
        // a contract with no ERC721 receiver hook can mint: _mint is used on purpose
        bad.run{value: PRICE}(abi.encodeCall(TBD.mint, (1)));
        assertEq(p.ownerOf(1), address(bad));
        assertFalse(bad.tried());
    }

    function test_exit_cannotReenterExit() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);
        uint256 value = p.exitValue();
        uint256 heldBefore = p.held();
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(TBD.exit, (2)), 0);
        bad.run(abi.encodeCall(TBD.exit, (1)));

        _assertBlocked();
        assertEq(address(bad).balance - balBefore, value, "paid exactly once");
        assertEq(p.held(), heldBefore - value);
        assertEq(p.ownerOf(2), address(bad), "second copy untouched");
        assertEq(p.liveEarly(), 11);
    }

    function test_exit_cannotReenterClaimOrRemint() public {
        uint256 t0 = _fundWithAttacker();
        vm.prank(artist);
        p.setPayout(address(bad));
        vm.warp(t0 + 30 days);

        bad.arm(abi.encodeCall(TBD.claim, ()), 0);
        bad.run(abi.encodeCall(TBD.exit, (1)));
        _assertBlocked();

        bad.arm(abi.encodeCall(TBD.remint, ()), PRICE);
        bad.run(abi.encodeCall(TBD.exit, (2)));
        _assertBlocked();
        assertEq(p.liveEarly(), 10, "no remint slipped through");
    }

    function test_exit_cannotReenterPublicMint() public {
        uint256 t0 = _fundWithAttacker();
        vm.prank(artist);
        p.openPublic(FLOOR);
        vm.warp(t0 + 30 days);
        bad.arm(abi.encodeCall(TBD.mintPublic, (1)), FLOOR);
        bad.run(abi.encodeCall(TBD.exit, (1)));
        _assertBlocked();
        assertEq(p.livePublic(), 0, "no public mint slipped through");
    }

    function test_refund_cannotReenterRefundBatch() public {
        bad.run{value: 2 * PRICE}(abi.encodeCall(TBD.mint, (2)));
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256 balBefore = address(bad).balance;

        uint256[] memory ids = new uint256[](1);
        ids[0] = 2;
        bad.arm(abi.encodeCall(TBD.refundBatch, (ids)), 0);
        bad.run(abi.encodeCall(TBD.refund, (1)));

        _assertBlocked();
        assertEq(address(bad).balance - balBefore, PRICE, "one refund, not two");
        assertEq(p.ownerOf(2), address(bad));
    }

    function test_refundBatch_cannotReenterRefund() public {
        bad.run{value: 2 * PRICE}(abi.encodeCall(TBD.mint, (2)));
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertTrue(p.failed());
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(TBD.refund, (2)), 0);
        uint256[] memory ids = new uint256[](1);
        ids[0] = 1;
        bad.run(abi.encodeCall(TBD.refundBatch, (ids)));

        _assertBlocked();
        assertEq(address(bad).balance - balBefore, PRICE, "one refund, not two");
        assertEq(p.ownerOf(2), address(bad));
        assertEq(p.held(), PRICE);
    }

    function test_claim_cannotReenterClaimOrExit() public {
        uint256 t0 = _fundWithAttacker();
        vm.prank(artist);
        p.setPayout(address(bad));
        vm.warp(t0 + 30 days);
        uint256 owed = p.claimable();
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(TBD.claim, ()), 0);
        p.claim();
        _assertBlocked();
        assertEq(address(bad).balance - balBefore, owed, "claimed once");
        assertEq(p.claimable(), 0);

        vm.warp(t0 + 60 days);
        bad.arm(abi.encodeCall(TBD.exit, (1)), 0);
        p.claim();
        _assertBlocked();
        assertEq(p.ownerOf(1), address(bad));
    }

    function test_claimFee_cannotReenter() public {
        // the fee recipient is fixed at deploy, so it exists before the token
        Reenterer r = new Reenterer(address(0));
        ITBD.Terms memory t = _terms(300);
        t.feeRecipient = address(r);
        TBD q = _deploy(t);
        r.retarget(address(q));
        _fund(q, 12);

        r.arm(abi.encodeCall(TBD.claimFee, ()), 0);
        q.claimFee();
        assertTrue(r.tried());
        assertFalse(r.innerOk());
        assertEq(r.innerError(), GUARD);
        assertEq(address(r).balance, 12 * 0.0015 ether, "fee paid once");
        assertEq(q.feeOwed(), 0);
    }

    function test_burn_cannotReenterBurn() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);
        uint256 value = p.exitValue();
        uint256 heldBefore = p.held();
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(TBD.burn, (2)), 0);
        bad.run(abi.encodeCall(TBD.burn, (1)));
        _assertBlocked();
        assertEq(address(bad).balance - balBefore, value, "paid exactly once");
        assertEq(p.held(), heldBefore - value);
        assertEq(p.ownerOf(2), address(bad), "second copy untouched");
    }

    function test_exit_cannotReenterBurn() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);
        uint256 value = p.exitValue();
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(TBD.burn, (2)), 0);
        bad.run(abi.encodeCall(TBD.exit, (1)));
        _assertBlocked();
        assertEq(address(bad).balance - balBefore, value, "exit paid once, the inner burn failed");
        assertEq(p.ownerOf(2), address(bad));
        assertEq(p.liveEarly(), 11);
    }

    function test_exit_cannotReenterTheRecipientForms() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);

        bad.arm(abi.encodeCall(TBD.remintTo, (stranger)), PRICE);
        bad.run(abi.encodeCall(TBD.exit, (1)));
        _assertBlocked();

        vm.prank(artist);
        p.openPublic(FLOOR);
        bad.arm(abi.encodeCall(TBD.mintPublicTo, (1, stranger)), FLOOR);
        bad.run(abi.encodeCall(TBD.exit, (2)));
        _assertBlocked();
        assertEq(p.balanceOf(stranger), 0, "nothing was minted from inside a payout");
        assertEq(p.livePublic(), 0);
        assertEq(p.liveEarly(), 10);
    }

    function test_burn_cannotReenterClaimOrRemint() public {
        uint256 t0 = _fundWithAttacker();
        vm.prank(artist);
        p.setPayout(address(bad));
        vm.warp(t0 + 30 days);

        bad.arm(abi.encodeCall(TBD.claim, ()), 0);
        bad.run(abi.encodeCall(TBD.burn, (1)));
        _assertBlocked();

        bad.arm(abi.encodeCall(TBD.remintTo, (stranger)), PRICE);
        bad.run(abi.encodeCall(TBD.burn, (2)));
        _assertBlocked();
        assertEq(p.liveEarly(), 10, "no remint slipped through");
        assertEq(p.balanceOf(stranger), 0);
    }

    function test_burn_refundCannotReenterBurnOrRefundBatch() public {
        bad.run{value: 3 * PRICE}(abi.encodeCall(TBD.mint, (3)));
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertTrue(p.failed());
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(TBD.burn, (2)), 0);
        bad.run(abi.encodeCall(TBD.burn, (1)));
        _assertBlocked();

        uint256[] memory ids = new uint256[](1);
        ids[0] = 3;
        bad.arm(abi.encodeCall(TBD.refundBatch, (ids)), 0);
        bad.run(abi.encodeCall(TBD.burn, (2)));
        _assertBlocked();

        assertEq(address(bad).balance - balBefore, 2 * PRICE, "two refunds, each paid once");
        assertEq(p.ownerOf(3), address(bad));
        assertEq(p.held(), PRICE);
    }

    function test_mintTo_makesNoCallbackToTheRecipient() public {
        // `_mint`, not `_safeMint`: a recipient gets no chance to run code.
        vm.deal(stranger, PRICE);
        bad.arm(abi.encodeCall(TBD.mint, (1)), PRICE);
        vm.prank(stranger);
        p.mintTo{value: PRICE}(1, address(bad));
        assertEq(p.ownerOf(1), address(bad));
        assertFalse(bad.tried());
    }

    function test_exit_callbackMayMoveOtherTokensWithoutBreakingTheLedger() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);
        uint256 value = p.exitValue();
        uint256 heldBefore = p.held();

        // transfers are not guarded and need not be: they change no ledger value
        bad.arm(abi.encodeWithSignature("transferFrom(address,address,uint256)", address(bad), stranger, 2), 0);
        bad.run(abi.encodeCall(TBD.exit, (1)));
        assertTrue(bad.innerOk());
        assertEq(p.ownerOf(2), stranger);
        assertEq(p.held(), heldBefore - value);
        assertEq(p.liveEarly(), 11);
        vm.prank(stranger);
        assertEq(p.exit(2), value, "the moved copy still exits for the same value");
    }
}
