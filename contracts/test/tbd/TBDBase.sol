// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

import {Clones} from "openzeppelin-contracts/contracts/proxy/Clones.sol";

import {TBD} from "../../src/tbd/TBD.sol";
import {TBDRenderer} from "../../src/tbd/TBDRenderer.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";

/// @dev Shared setup: the issue #448 fixture terms and a few helpers.
abstract contract TBDBase is Test {
    uint256 internal constant PRICE = 0.05 ether;
    uint256 internal constant FLOOR = 0.1 ether;
    uint64 internal constant WINDOW = 7 days;
    uint64 internal constant STREAM = 365 days;
    /// @dev The exit grace every test project is created with unless it sets its own.
    uint64 internal constant GRACE = 3 days;

    address internal artist = makeAddr("artist");
    address internal payout = makeAddr("payout");
    address internal feeTo = makeAddr("feeTo");
    address internal stranger = makeAddr("stranger");

    /// @dev Capped fixture: early 20 of cap 30, minimum 10, advance 40%.
    function _terms(uint16 feeBps) internal view returns (ITBD.Terms memory t) {
        t.name = "Future Work";
        t.symbol = "FUTURE";
        t.artist = artist;
        t.feeRecipient = feeBps == 0 ? address(0) : feeTo;
        t.earlyPrice = PRICE;
        t.minPublicPrice = FLOOR;
        t.minCopies = 10;
        t.earlyLimit = 20;
        t.cap = 30;
        t.windowLength = WINDOW;
        t.streamLength = STREAM;
        t.exitGrace = GRACE;
        t.advanceBps = 4000;
        t.feeBps = feeBps;
        t.royaltyBps = 500;
    }

    /// @dev The shared implementations every test project is cloned from,
    ///      the same way the factory clones them.
    TBD internal tokenImpl;
    TBDRenderer internal rendererImpl;

    /// @dev A fresh, uninitialized token clone.
    function _clone() internal returns (TBD) {
        if (address(tokenImpl) == address(0)) tokenImpl = new TBD();
        return TBD(Clones.clone(address(tokenImpl)));
    }

    /// @dev A fresh, uninitialized renderer clone.
    function _rendererClone() internal returns (TBDRenderer) {
        if (address(rendererImpl) == address(0)) rendererImpl = new TBDRenderer();
        return TBDRenderer(Clones.clone(address(rendererImpl)));
    }

    /// @dev A stock renderer bound to `token`. Not wired: the artist does that.
    function _renderer(address token) internal returns (TBDRenderer r) {
        r = _rendererClone();
        r.initialize(token);
    }

    /// @dev Create and activate as the artist: the state most tests start from.
    function _deploy(ITBD.Terms memory t) internal returns (TBD p) {
        p = _deployInactive(t);
        vm.prank(t.artist);
        p.activate(payout);
    }

    /// @dev Create only, with no renderer. Nothing can be minted until the artist activates.
    function _deployInactive(ITBD.Terms memory t) internal returns (TBD p) {
        p = _clone();
        p.initialize(t, address(0));
    }

    function _holder(uint256 i) internal returns (address a) {
        a = makeAddr(string.concat("holder", vm.toString(i)));
    }

    /// @dev `n` distinct holders mint one copy each. Holder i owns id i.
    function _mintEach(TBD p, uint256 n) internal {
        uint256 price = p.earlyPrice();
        for (uint256 i = 1; i <= n; i++) {
            address h = _holder(i);
            vm.deal(h, h.balance + price);
            vm.prank(h);
            p.mint{value: price}(1);
        }
    }

    /// @dev Mint `n`, let the window pass, finalize. Returns the finalize time.
    function _fund(TBD p, uint256 n) internal returns (uint256 t0) {
        _mintEach(p, n);
        vm.warp(uint256(p.windowEnd()) + 1);
        p.finalize();
        t0 = block.timestamp;
    }

    function _exit(TBD p, uint256 id) internal returns (uint256 amount) {
        vm.prank(p.ownerOf(id));
        amount = p.exit(id);
    }

    function _mintPublic(TBD p, address to, uint256 qty) internal returns (uint256 firstId) {
        uint256 cost = p.publicPrice() * qty;
        vm.deal(to, to.balance + cost);
        vm.prank(to);
        firstId = p.mintPublic{value: cost}(qty);
    }

    /// @dev Let the stream run out, so every copy is worth nothing.
    function _endStream(TBD p) internal {
        vm.warp(uint256(p.streamEnd()));
    }

    function _remint(TBD p, address to) internal returns (uint256 id) {
        uint256 price = p.earlyPrice();
        vm.deal(to, to.balance + price);
        vm.prank(to);
        id = p.remint{value: price}();
    }
}
