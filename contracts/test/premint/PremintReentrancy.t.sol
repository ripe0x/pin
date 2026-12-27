// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Premint} from "../../src/premint/Premint.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";
import {Reenterer} from "./mocks/PremintMocks.sol";

/// @notice Every function that sends ETH hands control to the receiver.
///         These tests reenter from that callback and check the guard holds
///         and the ledger is untouched by the attempt.
contract PremintReentrancyTest is PremintBase {
    Premint internal p;
    Reenterer internal bad;
    bytes4 internal constant GUARD = bytes4(keccak256("ReentrancyGuardReentrantCall()"));

    function setUp() public {
        p = _deploy(_terms(300));
        bad = new Reenterer(address(p));
        vm.deal(address(bad), 10 ether);
    }

    /// @dev The attacker mints ids 1 and 2, ten holders mint the rest.
    function _fundWithAttacker() internal returns (uint256 t0) {
        bad.run{value: 2 * PRICE}(abi.encodeCall(Premint.mint, (2)));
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
        bad.run{value: PRICE}(abi.encodeCall(Premint.mint, (1)));
        assertEq(p.ownerOf(1), address(bad));
        assertFalse(bad.tried());
    }

    function test_exit_cannotReenterExit() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);
        uint256 value = p.exitValue();
        uint256 heldBefore = p.held();
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(Premint.exit, (2)), 0);
        bad.run(abi.encodeCall(Premint.exit, (1)));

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

        bad.arm(abi.encodeCall(Premint.claim, ()), 0);
        bad.run(abi.encodeCall(Premint.exit, (1)));
        _assertBlocked();

        bad.arm(abi.encodeCall(Premint.remint, ()), PRICE);
        bad.run(abi.encodeCall(Premint.exit, (2)));
        _assertBlocked();
        assertEq(p.liveEarly(), 10, "no remint slipped through");
    }

    function test_exit_cannotReenterPublicMint() public {
        uint256 t0 = _fundWithAttacker();
        vm.prank(artist);
        p.openPublic(FLOOR);
        vm.warp(t0 + 30 days);
        bad.arm(abi.encodeCall(Premint.mintPublic, (1)), FLOOR);
        bad.run(abi.encodeCall(Premint.exit, (1)));
        _assertBlocked();
        assertEq(p.livePublic(), 0, "no public mint slipped through");
    }

    function test_refund_cannotReenterRefundBatch() public {
        bad.run{value: 2 * PRICE}(abi.encodeCall(Premint.mint, (2)));
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        uint256 balBefore = address(bad).balance;

        uint256[] memory ids = new uint256[](1);
        ids[0] = 2;
        bad.arm(abi.encodeCall(Premint.refundBatch, (ids)), 0);
        bad.run(abi.encodeCall(Premint.refund, (1)));

        _assertBlocked();
        assertEq(address(bad).balance - balBefore, PRICE, "one refund, not two");
        assertEq(p.ownerOf(2), address(bad));
    }

    function test_refundBatch_cannotReenterRefund() public {
        bad.run{value: 2 * PRICE}(abi.encodeCall(Premint.mint, (2)));
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        assertTrue(p.failed());
        uint256 balBefore = address(bad).balance;

        bad.arm(abi.encodeCall(Premint.refund, (2)), 0);
        uint256[] memory ids = new uint256[](1);
        ids[0] = 1;
        p.refundBatch(ids);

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

        bad.arm(abi.encodeCall(Premint.claim, ()), 0);
        p.claim();
        _assertBlocked();
        assertEq(address(bad).balance - balBefore, owed, "claimed once");
        assertEq(p.claimable(), 0);

        vm.warp(t0 + 60 days);
        bad.arm(abi.encodeCall(Premint.exit, (1)), 0);
        p.claim();
        _assertBlocked();
        assertEq(p.ownerOf(1), address(bad));
    }

    function test_claimFee_cannotReenter() public {
        // the fee recipient must know the token it will call back into, so
        // predict the token address: the reenterer deploys first, the token next
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        Reenterer r = new Reenterer(predicted);
        IPremint.Terms memory t = _terms(300);
        t.feeRecipient = address(r);
        Premint q = _deploy(t);
        assertEq(address(q), predicted);
        _fund(q, 12);

        r.arm(abi.encodeCall(Premint.claimFee, ()), 0);
        q.claimFee();
        assertTrue(r.tried());
        assertFalse(r.innerOk());
        assertEq(r.innerError(), GUARD);
        assertEq(address(r).balance, 12 * 0.0015 ether, "fee paid once");
        assertEq(q.feeOwed(), 0);
    }

    function test_exit_callbackMayMoveOtherTokensWithoutBreakingTheLedger() public {
        uint256 t0 = _fundWithAttacker();
        vm.warp(t0 + 30 days);
        uint256 value = p.exitValue();
        uint256 heldBefore = p.held();

        // transfers are not guarded and need not be: they change no ledger value
        bad.arm(abi.encodeWithSignature("transferFrom(address,address,uint256)", address(bad), stranger, 2), 0);
        bad.run(abi.encodeCall(Premint.exit, (1)));
        assertTrue(bad.innerOk());
        assertEq(p.ownerOf(2), stranger);
        assertEq(p.held(), heldBefore - value);
        assertEq(p.liveEarly(), 11);
        vm.prank(stranger);
        assertEq(p.exit(2), value, "the moved copy still exits for the same value");
    }
}
