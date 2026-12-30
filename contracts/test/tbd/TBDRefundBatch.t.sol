// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IERC721Receiver} from "openzeppelin-contracts/contracts/token/ERC721/IERC721Receiver.sol";

import {TBD} from "../../src/tbd/TBD.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";

/// @dev NFT custody with depositor-authorized withdrawals and no ETH recovery.
contract NFTOnlyCustody is IERC721Receiver {
    TBD public immutable token;
    mapping(uint256 => address) public depositor;

    constructor(TBD token_) {
        token = token_;
    }

    function onERC721Received(address, address from, uint256 tokenId, bytes calldata) external returns (bytes4) {
        require(msg.sender == address(token), "wrong token");
        depositor[tokenId] = from;
        return IERC721Receiver.onERC721Received.selector;
    }

    function withdraw(uint256 tokenId) external {
        require(msg.sender == depositor[tokenId], "not depositor");
        delete depositor[tokenId];
        token.safeTransferFrom(address(this), msg.sender, tokenId);
    }
}

contract TBDRefundBatchTest is TBDBase {
    TBD internal p;

    function setUp() public {
        p = _deploy(_terms(300));
    }

    function test_refundBatch_refusesStrangersAndApprovedOperators() public {
        _fund(p, 9);
        address holder = _holder(1);
        uint256[] memory ids = new uint256[](1);
        ids[0] = 1;

        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refundBatch(ids);

        vm.prank(holder);
        p.approve(stranger, 1);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refundBatch(ids);

        vm.prank(holder);
        p.setApprovalForAll(stranger, true);
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refundBatch(ids);

        assertEq(p.ownerOf(1), holder);
        assertEq(p.valueOf(1), PRICE);
        assertEq(p.liveEarly(), 9);
        assertEq(p.held(), 0.45 ether);
        assertEq(address(p).balance, 0.45 ether);
        assertEq(stranger.balance, 0);
    }

    function test_refundBatch_revertsTheWholeMixedOwnerBatch() public {
        _fund(p, 9);
        address holder = _holder(1);
        address other = _holder(2);
        uint256 holderBefore = holder.balance;
        uint256 otherBefore = other.balance;
        uint256[] memory ids = new uint256[](2);
        ids[0] = 1;
        ids[1] = 2;

        vm.prank(holder);
        vm.expectRevert(ITBD.NotTokenOwner.selector);
        p.refundBatch(ids);

        assertEq(p.ownerOf(1), holder, "the earlier burn rolled back");
        assertEq(p.ownerOf(2), other);
        assertEq(holder.balance, holderBefore, "the earlier payment rolled back");
        assertEq(other.balance, otherBefore);
        assertEq(p.liveEarly(), 9);
        assertEq(p.held(), 0.45 ether);
        assertEq(address(p).balance, 0.45 ether);
        assertEq(p.feeOwed(), 0);
        assertEq(p.claimable(), 0);
    }

    function test_refundBatch_cannotForceRefundOfCustodiedCopy() public {
        _mintEach(p, 9);
        address holder = _holder(1);
        NFTOnlyCustody custody = new NFTOnlyCustody(p);
        vm.prank(holder);
        p.safeTransferFrom(holder, address(custody), 1);
        assertEq(custody.depositor(1), holder);

        vm.warp(uint256(p.windowEnd()) + 1);
        vm.prank(stranger);
        p.finalize();
        assertTrue(p.failed());

        uint256[] memory ids = new uint256[](1);
        ids[0] = 1;
        address[5] memory callers = [stranger, artist, payout, feeTo, holder];
        for (uint256 i = 0; i < callers.length; i++) {
            vm.prank(callers[i]);
            vm.expectRevert(ITBD.NotTokenOwner.selector);
            p.refundBatch(ids);
        }

        assertEq(p.ownerOf(1), address(custody), "custody still holds the NFT");
        assertEq(p.valueOf(1), 0.05 ether);
        assertEq(custody.depositor(1), holder);
        assertEq(address(custody).balance, 0, "no refund stranded in custody");
        assertEq(p.liveEarly(), 9);
        assertEq(p.held(), 0.45 ether);
        assertEq(address(p).balance, 0.45 ether);

        vm.warp(block.timestamp + 30 days);
        vm.prank(holder);
        custody.withdraw(1);
        assertEq(p.ownerOf(1), holder, "the depositor can recover the NFT");
        uint256 holderBefore = holder.balance;
        vm.prank(holder);
        p.refundBatch(ids);

        assertEq(holder.balance - holderBefore, 0.05 ether, "full refund after recovery");
        assertEq(address(custody).balance, 0);
        assertEq(p.liveEarly(), 8);
        assertEq(p.held(), 0.4 ether);
        assertEq(address(p).balance, 0.4 ether);
        assertEq(p.feeOwed(), 0);
        assertEq(p.claimable(), 0);
        assertEq(payout.balance, 0);
        assertEq(feeTo.balance, 0);
    }
}
