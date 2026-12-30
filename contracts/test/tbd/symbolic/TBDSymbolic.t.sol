// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Clones} from "openzeppelin-contracts/contracts/proxy/Clones.sol";
import {TBD} from "../../../src/tbd/TBD.sol";
import {ITBD} from "../../../src/tbd/interfaces/ITBD.sol";

/// @dev Halmos checks a funded one-copy project with the launch fee and grace.
///      All times are seconds since funding. These are gross amounts before gas.
contract SymbolicTBDTest is Test {
    TBD private token;
    uint256 private constant START = 1_800_000_000;
    address private constant BUYER = address(0xB0B);

    function setUp() public {
        vm.warp(START);
        ITBD.Terms memory terms;
        terms.artist = address(this);
        terms.earlyPrice = 0.05 ether;
        terms.minPublicPrice = 0.1 ether;
        terms.minCopies = 1;
        terms.earlyLimit = 1;
        terms.cap = 2;
        terms.advanceBps = 4000;
        terms.feeBps = 300;
        terms.feeRecipient = address(0xFEE);
        terms.windowLength = 7 days;
        terms.streamLength = 365 days;
        terms.exitGrace = 3 days;

        token = TBD(Clones.clone(address(new TBD())));
        token.initialize(terms, address(0));
        token.activate(address(0xCAFE));
        vm.deal(BUYER, 0.05 ether);
        vm.prank(BUYER);
        token.mint{value: 0.05 ether}(1);
        token.finalize();
        assertEq(token.claimable(), 0.02 ether);
        assertEq(token.valueOf(1), 0.0285 ether);
        assertEq(token.feeOwed(), 0.0015 ether);
    }

    function check_completionDeadline(uint32 elapsed) public {
        uint256 now_ = START + elapsed;
        vm.warp(now_);
        token.complete();
        uint256 naturalEnd = START + 365 days;
        uint256 deadline = now_ + 3 days;
        assertEq(token.streamEnd(), deadline < naturalEnd ? deadline : naturalEnd);
    }

    function check_holderReserve(uint32 elapsed) public {
        token.complete();
        vm.warp(START + elapsed);
        uint256 holder = token.valueOf(1);
        if (elapsed >= 3 days) {
            assertEq(holder, 0);
        } else {
            assertEq(holder, 0.0285 ether - (uint256(0.0285 ether) * elapsed) / 365 days);
        }
        assertEq(token.claimable() + holder, 0.0485 ether);
    }

    function check_repricedSale(uint64 extraWei) public {
        uint256 price = 0.1 ether + uint256(extraWei);
        token.openPublic(0.1 ether);
        token.setPublicPrice(price);
        vm.deal(BUYER, price);
        vm.prank(BUYER);
        token.mintPublic{value: price}(1);
        uint256 fee = price * 300 / 10_000;
        assertEq(token.feeOwed(), 0.0015 ether + fee);
        assertEq(token.publicProceeds(), price - fee);
        assertEq(token.valueOf(2), 0);
        assertEq(token.valueOf(1), 0.0285 ether);
        assertEq(token.claimable() + token.valueOf(1) + token.feeOwed(), address(token).balance);
    }
}
