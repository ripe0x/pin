// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

import {TBD} from "../../../src/tbd/TBD.sol";

/// @dev Drives a TBD through random sequences of every action and keeps
///      an independent copy of the ledger (the ghost model, a port of
///      `reference/tbd_model.py`). The invariant suite compares the two.
contract TBDHandler is Test {
    TBD public immutable p;
    address public immutable artist;
    address public immutable payout;
    address public immutable feeTo;
    address[] public actors;
    address internal immutable deployer;

    // terms, copied once so the ghost math does not read the contract's
    uint256 internal immutable price;
    uint256 internal immutable fee;
    uint256 internal immutable locked;
    uint256 internal immutable streamLength;
    uint256 internal immutable exitGuarantee;
    uint256 internal immutable earlyLimit;
    uint256 internal immutable minCopies;
    uint256 internal immutable allotment;
    uint256 internal immutable maxPerAddress;
    uint256 internal immutable floorPrice;
    uint256 internal immutable feeBps;

    // ghost ledger
    uint256 public gHeld;
    uint256 public gFeeOwed;
    uint256 public gPublicProceeds;
    uint256 public gLiveEarly;
    uint256 public gLivePublic;
    uint256 public gEarlyMinted;
    uint256 public gCap;
    uint256 public gStart;
    uint256 public gEnd;
    uint256 public gPublicPrice;
    bool public gFinalized;
    bool public gFailed;
    bool public gCompleted;
    /// @dev Set if `complete` ever went through before the guarantee had passed.
    bool public guaranteeBreach;
    bool public gPublicOpen;

    // ghost flows
    uint256 public gEarlyIn;
    uint256 public gPublicIn;
    uint256 public gArtistFromEscrow;
    uint256 public gArtistFromPublic;
    uint256 public gFeeOut;
    /// @dev Fees booked, split by where the money came from.
    uint256 public gEarlyFees;
    uint256 public gPublicFees;
    uint256 public gPublicFeePerToken;
    uint256 public gHoldersOut;

    // observations
    uint256 public endMoves;
    uint256 public lastExitValue = type(uint256).max;
    bool public exitValueRose;
    bool public endMovedLater;

    uint256[] public ids;
    mapping(uint256 => bool) public gIsEarly;
    mapping(address => uint256) public gMintedBy;
    mapping(bytes32 => uint256) public calls;
    /// @dev Actions that got past their preconditions and changed state.
    mapping(bytes32 => uint256) public done;
    /// @dev Set if anything got into, or closed, a project the artist had not activated.
    bool public inactiveBreach;

    constructor(TBD p_, address feeTo_, address payout_) {
        p = p_;
        deployer = msg.sender;
        artist = p_.artist();
        payout = payout_;
        feeTo = feeTo_;
        price = p_.earlyPrice();
        fee = p_.feePerToken();
        locked = p_.lockedPerToken();
        streamLength = p_.streamLength();
        exitGuarantee = p_.exitGuarantee();
        earlyLimit = p_.earlyLimit();
        minCopies = p_.minCopies();
        allotment = p_.publicAllotment();
        maxPerAddress = p_.maxPerAddress();
        floorPrice = p_.minPublicPrice();
        feeBps = p_.feeBps();
        gCap = p_.cap();
        for (uint256 i = 0; i < 6; i++) {
            actors.push(makeAddr(string.concat("actor", vm.toString(i))));
        }
    }

    // ── ghost math ──────────────────────────────────────────────────────────

    function ghostExitValue() public view returns (uint256) {
        if (!gFinalized || gFailed || block.timestamp >= gEnd) return 0;
        return locked - (locked * (block.timestamp - gStart)) / streamLength;
    }

    function ghostClaimable() public view returns (uint256 fromEscrow, uint256 fromPublic) {
        if (gFinalized && !gFailed) fromEscrow = gHeld - gLiveEarly * ghostExitValue();
        fromPublic = gPublicProceeds;
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _funded() internal view returns (bool) {
        return gFinalized && !gFailed;
    }

    function _roomFor(address a, uint256 qty) internal view returns (bool) {
        return maxPerAddress == 0 || gMintedBy[a] + qty <= maxPerAddress;
    }

    function _record(address to, uint256 firstId, uint256 qty, bool early) internal {
        for (uint256 i = 0; i < qty; i++) {
            ids.push(firstId + i);
            gIsEarly[firstId + i] = early;
        }
        gMintedBy[to] += qty;
    }

    /// @dev Find a live token matching `early`, starting from a random spot.
    function _pick(uint256 seed, bool early) internal view returns (uint256 id, address holder) {
        uint256 n = ids.length;
        if (n == 0) return (0, address(0));
        uint256 start = seed % n;
        for (uint256 i = 0; i < n; i++) {
            uint256 candidate = ids[(start + i) % n];
            if (gIsEarly[candidate] != early) continue;
            try p.ownerOf(candidate) returns (address o) {
                return (candidate, o);
            } catch {}
        }
    }

    modifier observed(bytes32 name) {
        calls[name]++;
        _;
        uint256 v = p.exitValue();
        if (_funded()) {
            if (v > lastExitValue) exitValueRose = true;
            lastExitValue = v;
        }
    }

    // ── actions ─────────────────────────────────────────────────────────────

    function warp(uint256 dt) external observed("warp") {
        dt = bound(dt, 0, streamLength / 5 + 1);
        vm.warp(block.timestamp + dt);
    }

    /// @dev Jump to one second before the end, or exactly onto it.
    function warpToEnd(bool onto) external observed("warpToEnd") {
        if (!_funded() || block.timestamp >= gEnd) return;
        uint256 target = onto ? gEnd : gEnd - 1;
        if (target > block.timestamp) vm.warp(target);
    }

    /// @dev The artist's consent. Fires on one draw in three, so a run that
    ///      starts inactive spends real time there first.
    function activate(uint256 draw) external observed("activate") {
        if (draw % 3 != 0 || p.activated()) return;
        vm.prank(artist);
        p.activate(payout);
        done["activate"]++;
    }

    /// @dev While inactive, try to put money in and to close the raise, as a
    ///      stranger and as the artist. Any success is recorded as a breach.
    function probeInactive(uint256 actorSeed, bool asArtist) external observed("probeInactive") {
        if (p.activated()) return;
        address a = asArtist ? artist : actors[actorSeed % actors.length];
        vm.deal(a, a.balance + price);
        vm.prank(a);
        try p.mint{value: price}(1) {
            inactiveBreach = true;
        } catch {}
        vm.prank(a);
        try p.mintTo{value: price}(1, artist) {
            inactiveBreach = true;
        } catch {}
        vm.prank(a);
        try p.finalize() {
            inactiveBreach = true;
        } catch {}
        vm.prank(a);
        (bool sent,) = address(p).call{value: price}("");
        if (sent) inactiveBreach = true;
        done["probeInactive"]++;
    }

    /// @dev Let the window pass and finalize, whatever was minted.
    function closeWindow() external observed("closeWindow") {
        if (gFinalized || !p.activated()) return;
        if (block.timestamp <= p.windowEnd()) vm.warp(uint256(p.windowEnd()) + 1);
        _finalize();
    }

    /// @dev Setup only: `n` early mints spread over the actors, then finalize.
    function prefund(uint256 n) external {
        require(msg.sender == deployer, "setup only");
        for (uint256 i = 0; i < n; i++) {
            address a = actors[i % actors.length];
            vm.deal(a, a.balance + price);
            vm.prank(a);
            uint256 id = p.mint{value: price}(1);
            _record(a, id, 1, true);
        }
        gEarlyMinted += n;
        gLiveEarly += n;
        gHeld += price * n;
        gEarlyIn += price * n;
        vm.warp(uint256(p.windowEnd()) + 1);
        _finalize();
    }

    function warpWindow(uint256 dt) external observed("warpWindow") {
        if (gFinalized || !p.activated()) return;
        dt = bound(dt, 0, uint256(p.windowEnd()) - uint256(p.windowStart()) + 2);
        vm.warp(block.timestamp + dt);
    }

    /// @dev The payer and the recipient are drawn apart. When they differ
    ///      the recipient form is used, and the count goes to the recipient.
    function mint(uint256 actorSeed, uint256 toSeed, uint256 qty) external observed("mint") {
        if (gFinalized || !p.activated()) return;
        // Activated ahead of a scheduled start: the window is not open yet.
        if (block.timestamp < p.windowStart() || block.timestamp > p.windowEnd()) return;
        address payer = actors[actorSeed % actors.length];
        address a = actors[toSeed % actors.length];
        qty = bound(qty, 1, 3);
        if (earlyLimit != 0 && gEarlyMinted + qty > earlyLimit) return;
        if (!_roomFor(a, qty)) return;
        vm.deal(payer, payer.balance + price * qty);
        vm.prank(payer);
        uint256 firstId;
        if (payer == a) {
            firstId = p.mint{value: price * qty}(qty);
        } else {
            firstId = p.mintTo{value: price * qty}(qty, a);
            done["mintTo"]++;
        }
        assertEq(p.ownerOf(firstId), a, "minted to the recipient");
        _record(a, firstId, qty, true);
        gEarlyMinted += qty;
        gLiveEarly += qty;
        gHeld += price * qty;
        gEarlyIn += price * qty;
        done["mint"]++;
    }

    function finalize() external observed("finalize") {
        if (gFinalized || !p.activated()) return;
        bool soldOut = earlyLimit != 0 && gEarlyMinted == earlyLimit;
        if (block.timestamp <= p.windowEnd() && !soldOut) return;
        _finalize();
    }

    function _finalize() internal {
        p.finalize();
        gFinalized = true;
        done["finalize"]++;
        if (gEarlyMinted < minCopies) {
            gFailed = true;
            return;
        }
        if (earlyLimit == 0) gCap = gEarlyMinted + allotment;
        gHeld -= fee * gEarlyMinted;
        gFeeOwed += fee * gEarlyMinted;
        gEarlyFees += fee * gEarlyMinted;
        gStart = block.timestamp;
        gEnd = block.timestamp + streamLength;
    }

    function refund(uint256 seed, bool batch) external observed("refund") {
        if (!gFailed) return;
        (uint256 id, address holder) = _pick(seed, true);
        if (holder == address(0)) return;
        uint256 before = holder.balance;
        if (batch) {
            uint256[] memory one = new uint256[](1);
            one[0] = id;
            p.refundBatch(one);
        } else {
            vm.prank(holder);
            p.refund(id);
        }
        assertEq(holder.balance - before, price, "refund amount");
        gLiveEarly -= 1;
        gHeld -= price;
        gHoldersOut += price;
        done["refund"]++;
    }

    function exit(uint256 seed) external observed("exit") {
        if (!_funded()) return;
        uint256 v = ghostExitValue();
        if (v == 0) return;
        (uint256 id, address holder) = _pick(seed, true);
        if (holder == address(0)) return;
        uint256 before = holder.balance;
        vm.prank(holder);
        uint256 got = p.exit(id);
        assertEq(got, v, "exit pays the model's value");
        assertEq(holder.balance - before, v, "exit transfer");
        gLiveEarly -= 1;
        gHeld -= v;
        gHoldersOut += v;
        done["exit"]++;
    }

    /// @dev Burn through the draft ERC-8060 path, whatever the copy is
    ///      worth. It must pay exactly `valueOf`, and nothing when that is
    ///      zero. Before the raise is settled it must refuse.
    function burn(uint256 seed, bool early) external observed("burn") {
        (uint256 id, address holder) = _pick(seed, early);
        if (holder == address(0)) return;
        if (!gFinalized) {
            vm.prank(holder);
            try p.burn(id) {
                inactiveBreach = true;
            } catch {}
            return;
        }
        uint256 v = gFailed ? price : (early ? ghostExitValue() : 0);
        assertEq(p.valueOf(id), v, "valueOf matches the model");
        uint256 before = holder.balance;
        vm.prank(holder);
        p.burn(id);
        assertEq(holder.balance - before, v, "burn pays exactly valueOf");
        if (early) gLiveEarly -= 1;
        else gLivePublic -= 1;
        gHeld -= v;
        gHoldersOut += v;
        done[v == 0 ? bytes32("burnZero") : bytes32("burnPaid")]++;
    }

    function remint(uint256 actorSeed, uint256 toSeed) external observed("remint") {
        if (!_funded() || gPublicOpen || block.timestamp >= gEnd) return;
        if (gLiveEarly >= gEarlyMinted) return;
        address payer = actors[actorSeed % actors.length];
        address a = actors[toSeed % actors.length];
        if (!_roomFor(a, 1)) return;
        vm.deal(payer, payer.balance + price);
        vm.prank(payer);
        uint256 id = payer == a ? p.remint{value: price}() : p.remintTo{value: price}(a);
        assertEq(p.ownerOf(id), a, "reminted to the recipient");
        _record(a, id, 1, true);
        gLiveEarly += 1;
        gFeeOwed += fee;
        gEarlyFees += fee;
        gHeld += price - fee;
        gEarlyIn += price;
        done["remint"]++;
    }

    function claim() external observed("claim") {
        (uint256 fromEscrow, uint256 fromPublic) = ghostClaimable();
        if (fromEscrow + fromPublic == 0) return;
        uint256 before = payout.balance;
        uint256 got = p.claim();
        assertEq(got, fromEscrow + fromPublic, "claim pays the model's amount");
        assertEq(payout.balance - before, got, "claim transfer");
        gHeld -= fromEscrow;
        gPublicProceeds = 0;
        gArtistFromEscrow += fromEscrow;
        gArtistFromPublic += fromPublic;
        done["claim"]++;
    }

    function claimFee() external observed("claimFee") {
        if (gFeeOwed == 0) return;
        uint256 got = p.claimFee();
        assertEq(got, gFeeOwed, "fee amount");
        gFeeOut += got;
        gFeeOwed = 0;
        done["claimFee"]++;
    }

    /// @dev The artist marks the work complete. Inside the guaranteed
    ///      window it must be refused, and that is tried every time. Outside
    ///      it, it ends the stream on the spot. `complete` and `openPublic`
    ///      both close remint for good, so the call that can succeed fires
    ///      on one draw in four to leave the remint phase room to run.
    function complete(uint256 draw) external observed("complete") {
        if (!_funded() || gCompleted) return;
        if (block.timestamp < gStart + exitGuarantee) {
            vm.prank(artist);
            try p.complete() {
                guaranteeBreach = true;
            } catch {}
            done["completeRefused"]++;
            return;
        }
        if (draw % 4 != 0) return;
        vm.prank(artist);
        p.complete();
        gCompleted = true;
        if (block.timestamp < gEnd) {
            gEnd = block.timestamp;
            endMoves++;
        }
        if (p.streamEnd() > gStart + streamLength) endMovedLater = true;
        done["complete"]++;
    }

    function openPublic(uint256 draw, uint256 extra) external observed("openPublic") {
        if (draw % 4 != 0) return;
        if (!_funded() || gPublicOpen) return;
        uint256 publicPrice = floorPrice + bound(extra, 0, floorPrice + 1 ether);
        vm.prank(artist);
        p.openPublic(publicPrice);
        gPublicOpen = true;
        gPublicPrice = publicPrice;
        gPublicFeePerToken = (publicPrice * feeBps) / 10_000;
        done["openPublic"]++;
    }

    /// @dev The artist moves the public price, anywhere at or above the floor.
    function setPublicPrice(uint256 extra) external observed("setPublicPrice") {
        if (!gPublicOpen) return;
        uint256 publicPrice = floorPrice + bound(extra, 0, floorPrice + 1 ether);
        vm.prank(artist);
        p.setPublicPrice(publicPrice);
        gPublicPrice = publicPrice;
        gPublicFeePerToken = (publicPrice * feeBps) / 10_000;
        done["setPublicPrice"]++;
    }

    function mintPublic(uint256 actorSeed, uint256 toSeed, uint256 qty) external observed("mintPublic") {
        if (!gPublicOpen) return;
        address payer = actors[actorSeed % actors.length];
        address a = actors[toSeed % actors.length];
        qty = bound(qty, 1, 3);
        if (gLiveEarly + gLivePublic + qty > gCap) return;
        if (!_roomFor(a, qty)) return;
        uint256 cost = gPublicPrice * qty;
        vm.deal(payer, payer.balance + cost);
        vm.prank(payer);
        uint256 firstId = payer == a ? p.mintPublic{value: cost}(qty) : p.mintPublicTo{value: cost}(qty, a);
        assertEq(p.ownerOf(firstId), a, "public copy minted to the recipient");
        _record(a, firstId, qty, false);
        gLivePublic += qty;
        uint256 publicFee = gPublicFeePerToken * qty;
        gFeeOwed += publicFee;
        gPublicFees += publicFee;
        gPublicProceeds += cost - publicFee;
        gPublicIn += cost;
        done["mintPublic"]++;
    }

    function transfer(uint256 seed, uint256 toSeed, bool early) external observed("transfer") {
        (uint256 id, address holder) = _pick(seed, early);
        if (holder == address(0)) return;
        address to = actors[toSeed % actors.length];
        vm.prank(holder);
        p.transferFrom(holder, to, id);
        done["transfer"]++;
    }

    function note() external observed("note") {
        vm.prank(artist);
        p.note("update", "");
    }
}
