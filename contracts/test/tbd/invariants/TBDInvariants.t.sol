// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {console2} from "forge-std/console2.sol";

import {TBD} from "../../../src/tbd/TBD.sol";
import {TBDFactory} from "../../../src/tbd/TBDFactory.sol";
import {TBDRenderer} from "../../../src/tbd/TBDRenderer.sol";
import {ITBD} from "../../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "../TBDBase.sol";
import {TBDHandler} from "./TBDHandler.sol";

/// @notice The invariants from issue #448, checked after every step of
///         random action sequences, against an independent ledger model.
///         Three concrete suites below run it under different terms.
abstract contract TBDInvariantsBase is StdInvariant, TBDBase {
    TBD internal p;
    TBDHandler internal handler;

    function _config() internal view virtual returns (ITBD.Terms memory);

    /// @dev Early mints to make before the random run starts. Zero leaves
    ///      the window open so the run explores the raise itself.
    function _prefund() internal view virtual returns (uint256) {
        return 0;
    }

    /// @dev True starts the run before the artist has activated the project.
    function _startInactive() internal view virtual returns (bool) {
        return false;
    }

    /// @dev The terms as created, to compare against after every call.
    ITBD.Terms internal created;

    function setUp() public {
        created = _config();
        if (_startInactive()) {
            // The inactive suite is created through a real factory, the way
            // a project reaches mainnet.
            ITBD.Terms memory t = _config();
            TBDFactory factory = new TBDFactory(
                address(this), address(new TBD()), address(new TBDRenderer()), t.feeRecipient, t.feeBps, t.exitGrace
            );
            factory.setPaused(false);
            (address project,) = factory.create(t);
            p = TBD(project);
        } else {
            p = _deploy(_config());
        }
        handler = new TBDHandler(p, feeTo, payout);
        uint256 n = _prefund();
        if (n != 0) handler.prefund(n);

        bytes4[] memory selectors = new bytes4[](20);
        selectors[0] = TBDHandler.warp.selector;
        selectors[1] = TBDHandler.warpWindow.selector;
        selectors[2] = TBDHandler.warpToEnd.selector;
        selectors[3] = TBDHandler.closeWindow.selector;
        selectors[4] = TBDHandler.mint.selector;
        selectors[5] = TBDHandler.finalize.selector;
        selectors[6] = TBDHandler.refund.selector;
        selectors[7] = TBDHandler.exit.selector;
        selectors[8] = TBDHandler.remint.selector;
        selectors[9] = TBDHandler.claim.selector;
        selectors[10] = TBDHandler.claimFee.selector;
        selectors[11] = TBDHandler.complete.selector;
        selectors[12] = TBDHandler.openPublic.selector;
        selectors[13] = TBDHandler.mintPublic.selector;
        selectors[14] = TBDHandler.transfer.selector;
        selectors[15] = TBDHandler.note.selector;
        selectors[16] = TBDHandler.activate.selector;
        selectors[17] = TBDHandler.probeInactive.selector;
        selectors[18] = TBDHandler.burn.selector;
        selectors[19] = TBDHandler.setPublicPrice.selector;
        targetContract(address(handler));
        targetSelector(StdInvariant.FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    function _funded() internal view returns (bool) {
        return p.finalized() && !p.failed();
    }

    /// @dev How far the run got. Visible with `forge test -vv`.
    function afterInvariant() public view {
        console2.log("mint / finalize", handler.done("mint"), handler.done("finalize"));
        console2.log("  exit / remint", handler.done("exit"), handler.done("remint"));
        console2.log("  claim / claimFee", handler.done("claim"), handler.done("claimFee"));
        console2.log("  complete", handler.done("complete"));
        console2.log("  openPublic", handler.done("openPublic"));
        console2.log("  mintPublic / refund", handler.done("mintPublic"), handler.done("refund"));
        console2.log("  transfer / mintTo", handler.done("transfer"), handler.done("mintTo"));
        console2.log("  burn paid / burn zero", handler.done("burnPaid"), handler.done("burnZero"));
        console2.log("  setPublicPrice", handler.done("setPublicPrice"));
        console2.log("  activate / probeInactive", handler.done("activate"), handler.done("probeInactive"));
    }

    /// @dev 10. Terms live in storage, written once in `initialize`. No
    ///      sequence of calls changes one. Only `cap` moves, once, and only
    ///      in uncapped mode at a funded finalize.
    function invariant_termsNeverChange() public view {
        ITBD.Terms memory t = created;
        assertEq(p.name(), t.name, "name");
        assertEq(p.symbol(), t.symbol, "symbol");
        assertEq(p.feeRecipient(), t.feeRecipient, "feeRecipient");
        assertEq(p.earlyPrice(), t.earlyPrice, "earlyPrice");
        uint256 advance = (t.earlyPrice * t.advanceBps) / 10_000;
        uint256 fee = (t.earlyPrice * t.feeBps) / 10_000;
        assertEq(p.advancePerToken(), advance, "advancePerToken");
        assertEq(p.feePerToken(), fee, "feePerToken");
        assertEq(p.lockedPerToken(), t.earlyPrice - advance - fee, "lockedPerToken");
        assertEq(p.minPublicPrice(), t.minPublicPrice, "minPublicPrice");
        assertEq(p.minCopies(), t.minCopies, "minCopies");
        assertEq(p.earlyLimit(), t.earlyLimit, "earlyLimit");
        assertEq(p.publicAllotment(), t.publicAllotment, "publicAllotment");
        assertEq(p.maxPerAddress(), t.maxPerAddress, "maxPerAddress");
        assertEq(p.scheduledStart(), t.windowStart, "scheduledStart");
        assertEq(p.windowLength(), t.windowLength, "windowLength");
        assertEq(p.streamLength(), t.streamLength, "streamLength");
        assertEq(p.exitGrace(), t.exitGrace, "exitGrace");
        assertEq(p.advanceBps(), t.advanceBps, "advanceBps");
        assertEq(p.feeBps(), t.feeBps, "feeBps");
        assertEq(p.royaltyBps(), t.royaltyBps, "royaltyBps");
        bool uncappedAndFunded = t.earlyLimit == 0 && p.finalized() && !p.failed();
        assertEq(p.cap(), uncappedAndFunded ? p.earlyMinted() + t.publicAllotment : t.cap, "cap");
    }

    /// @dev No money and no closing before the artist consents, the payout
    ///      is the artist's choice, and no copy is burned before the raise
    ///      is settled.
    function invariant_nothingMovesBeforeActivation() public view {
        assertFalse(handler.inactiveBreach(), "an inactive project took ETH, was finalized, or a copy burned early");
        assertEq(p.payout(), p.activated() ? payout : artist, "payout");
        if (!p.activated()) {
            assertEq(address(p).balance, 0, "balance before activation");
            assertEq(p.nextId(), 1, "minted before activation");
            assertFalse(p.finalized(), "finalized before activation");
            assertEq(p.windowStart(), 0);
        } else {
            assertEq(uint256(p.windowEnd()) - uint256(p.windowStart()), p.windowLength(), "full window");
            assertGe(p.windowStart(), p.scheduledStart(), "opened before the schedule");
        }
    }

    /// @dev The contract's ledger equals the independent model's, field by field.
    function invariant_matchesTheReferenceModel() public view {
        assertEq(p.held(), handler.gHeld(), "held");
        assertEq(p.feeOwed(), handler.gFeeOwed(), "feeOwed");
        assertEq(p.publicProceeds(), handler.gPublicProceeds(), "publicProceeds");
        assertEq(p.liveEarly(), handler.gLiveEarly(), "liveEarly");
        assertEq(p.livePublic(), handler.gLivePublic(), "livePublic");
        assertEq(p.earlyMinted(), handler.gEarlyMinted(), "earlyMinted");
        assertEq(p.cap(), handler.gCap(), "cap");
        assertEq(p.finalized(), handler.gFinalized(), "finalized");
        assertEq(p.failed(), handler.gFailed(), "failed");
        assertEq(p.completedAt() != 0, handler.gCompleted(), "completed");
        assertEq(p.publicOpen(), handler.gPublicOpen(), "publicOpen");
        assertEq(p.streamStart(), handler.gStart(), "streamStart");
        assertEq(p.streamEnd(), handler.gEnd(), "streamEnd");
        assertEq(p.exitValue(), handler.ghostExitValue(), "exitValue");
        assertEq(p.publicPrice(), handler.gPublicPrice(), "publicPrice");
        assertEq(p.publicFeePerToken(), handler.gPublicFeePerToken(), "publicFeePerToken");
        (uint256 fromEscrow, uint256 fromPublic) = handler.ghostClaimable();
        assertEq(p.claimable(), fromEscrow + fromPublic, "claimable");
    }

    /// @dev 1. Holders can always be paid in full, and the contract holds
    ///      exactly what its three ledgers say.
    function invariant_solvent() public view {
        assertEq(address(p).balance, p.held() + p.publicProceeds() + p.feeOwed(), "balance == ledgers");
        if (_funded()) {
            assertGe(p.held(), p.liveEarly() * p.exitValue(), "held covers every exit");
        } else {
            assertEq(p.held(), p.earlyPrice() * p.liveEarly(), "held == price * live before funding");
        }
    }

    /// @dev 2 and 9. Early money in equals what left plus what is held, to
    ///      the wei. Public money is accounted apart and never mixes.
    function invariant_valueConserved() public view {
        assertEq(
            handler.gEarlyIn(),
            handler.gArtistFromEscrow() + handler.gEarlyFees() + handler.gHoldersOut() + p.held(),
            "early money conserved"
        );
        assertEq(
            handler.gPublicIn(),
            handler.gArtistFromPublic() + handler.gPublicFees() + p.publicProceeds(),
            "public money conserved"
        );
        assertEq(
            handler.gEarlyFees() + handler.gPublicFees(), handler.gFeeOut() + p.feeOwed(), "every fee is owed or paid"
        );
        if (p.publicOpen()) {
            assertEq(p.publicFeePerToken(), (p.publicPrice() * p.feeBps()) / 10_000, "public fee rate");
        } else {
            assertEq(p.publicFeePerToken(), 0, "no public fee before the sale");
        }
        assertEq(payout.balance, handler.gArtistFromEscrow() + handler.gArtistFromPublic(), "artist received");
        assertEq(feeTo.balance, handler.gFeeOut(), "fee received");
    }

    /// @dev 3. One exit value for every early copy. It never rises, never
    ///      exceeds the locked part, and is zero outside the stream.
    function invariant_exitValueOnlyFalls() public view {
        assertFalse(handler.exitValueRose(), "exit value rose");
        assertLe(p.exitValue(), p.lockedPerToken(), "exit value above locked");
        if (!_funded() || block.timestamp >= p.streamEnd()) assertEq(p.exitValue(), 0, "exit value outside stream");
    }

    /// @dev 4 and the supply half of 5. Every live id has an owner among the
    ///      actors, early status is by id, and counts add up.
    function invariant_supplyAndEarlyStatus() public view {
        uint256 live;
        uint256 n = handler.idCount();
        uint256 value = p.exitValue();
        for (uint256 i = 0; i < n; i++) {
            uint256 id = handler.ids(i);
            try p.ownerOf(id) {
                live++;
                bool early = handler.gIsEarly(id);
                assertEq(p.isEarly(id), early, "early status");
                uint256 expected = p.failed() ? p.earlyPrice() : (early ? value : 0);
                assertEq(p.valueOf(id), expected, "valueOf");
            } catch {
                assertFalse(p.isEarly(id), "burned id is not early");
            }
        }
        assertEq(live, p.totalSupply(), "live ids == totalSupply");
        assertEq(p.nextId() - 1, n, "ids are sequential and never reused");

        uint256 held;
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            held += p.balanceOf(handler.actors(i));
        }
        assertEq(held, p.totalSupply(), "balances == totalSupply");
        assertLe(p.liveEarly(), p.earlyMinted(), "remints never exceed early burns");
        if (p.earlyLimit() != 0) assertLe(p.earlyMinted(), p.earlyLimit(), "early limit");
    }

    /// @dev 5. Live supply never exceeds the cap. The public price never
    ///      sits below the floor.
    function invariant_capAndFloor() public view {
        if (_funded()) assertLe(p.totalSupply(), p.cap(), "cap");
        if (p.publicOpen()) assertGe(p.publicPrice(), p.minPublicPrice(), "floor");
        else assertEq(p.livePublic(), 0, "no public copies before the sale opens");
    }

    /// @dev 6. The end moves at most once, only earlier, and only when the
    ///      artist completes, to the grace it was created with after that
    ///      call. An unfunded project is never complete.
    function invariant_endOnlyMovesEarlierOnce() public view {
        assertLe(handler.endMoves(), 1, "end moved twice");
        assertFalse(handler.endMovedLater(), "end moved later");
        if (_funded()) {
            assertLe(p.streamEnd(), uint256(p.streamStart()) + p.streamLength(), "end past the stream");
            if (p.completedAt() == 0) {
                assertEq(p.streamEnd(), uint256(p.streamStart()) + p.streamLength(), "end moved without complete");
            } else {
                assertGe(p.completedAt(), p.streamStart(), "completed before the stream");
                uint256 full = uint256(p.streamStart()) + p.streamLength();
                uint256 graced = uint256(p.completedAt()) + created.exitGrace;
                assertEq(p.streamEnd(), graced < full ? graced : full, "end is not the grace after complete");
            }
        } else {
            assertEq(p.completedAt(), 0, "completed without being funded");
        }
    }

    /// @dev 7. Once the stream is over, everything left in escrow is the artist's.
    function invariant_nothingStrandsAfterTheEnd() public view {
        if (_funded() && block.timestamp >= p.streamEnd()) {
            assertEq(p.claimable(), p.held() + p.publicProceeds(), "everything claimable after the end");
        }
    }

    /// @dev 8. A failed raise never pays the artist or the fee recipient.
    function invariant_failedRaisePaysNobodyButHolders() public view {
        if (p.failed()) {
            assertEq(payout.balance, 0, "artist paid on failure");
            assertEq(feeTo.balance, 0, "fee paid on failure");
            assertEq(p.feeOwed(), 0, "fee booked on failure");
            assertEq(p.claimable(), 0, "claimable on failure");
        }
    }

    /// @dev Wallet limit holds across every mint path.
    function invariant_walletLimit() public view {
        uint256 limit = p.maxPerAddress();
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            address a = handler.actors(i);
            assertEq(p.mintedBy(a), handler.gMintedBy(a), "mintedBy");
            if (limit != 0) assertLe(p.mintedBy(a), limit, "wallet limit");
        }
    }
}

/// @dev The issue fixture, already funded with 12 early copies: capped 20
///      of 30, fee 3%. Explores the stream and the sale.
contract TBDInvariantsFixtureTest is TBDInvariantsBase {
    function _config() internal view override returns (ITBD.Terms memory) {
        return _terms(300);
    }

    function _prefund() internal pure override returns (uint256) {
        return 12;
    }
}

/// @dev The same fixture from an open window: explores the raise itself,
///      sellout, and the handoff into the stream.
contract TBDInvariantsFromWindowTest is TBDInvariantsBase {
    function _config() internal view override returns (ITBD.Terms memory t) {
        t = _terms(300);
        t.minCopies = 2;
        t.windowLength = 1 hours;
        t.streamLength = 20 days;
        // No grace: `complete` ends exits in its own block.
        t.exitGrace = 0;
    }
}

/// @dev Uncapped window, no fee, an odd stream length and an ugly price,
///      so rounding and a `complete` that cuts the stream short get exercised.
contract TBDInvariantsUncappedTest is TBDInvariantsBase {
    function _config() internal view override returns (ITBD.Terms memory t) {
        t = _terms(0);
        t.earlyPrice = 333333333333333340;
        t.minPublicPrice = 400000000000000001;
        t.minCopies = 3;
        t.earlyLimit = 0;
        t.cap = 0;
        t.publicAllotment = 4;
        t.windowLength = 1 hours;
        t.streamLength = 30 days + 7919;
        t.exitGrace = 7 days + 13;
        t.advanceBps = 1000;
    }

    function _prefund() internal pure override returns (uint256) {
        return 9;
    }
}

/// @dev Edition entirely early, a wallet limit, a 2.5% fee on a tiny price,
///      and a short stream.
contract TBDInvariantsAllEarlyTest is TBDInvariantsBase {
    function _config() internal view override returns (ITBD.Terms memory t) {
        t = _terms(250);
        t.earlyPrice = 10_001;
        t.minPublicPrice = 10_001;
        t.minCopies = 4;
        t.earlyLimit = 12;
        t.cap = 12;
        t.maxPerAddress = 5;
        t.windowLength = 1 days;
        t.streamLength = 30 days;
        // As long as the stream itself: `complete` can never move the end.
        t.exitGrace = 30 days;
        t.advanceBps = 5000;
    }

    function _prefund() internal pure override returns (uint256) {
        return 12;
    }
}

/// @dev Starts before the artist has activated, with a scheduled start in
///      the future. Explores consent, a late activation, and the raise.
contract TBDInvariantsFromInactiveTest is TBDInvariantsBase {
    function _config() internal view override returns (ITBD.Terms memory t) {
        t = _terms(300);
        t.minCopies = 2;
        t.windowStart = uint64(block.timestamp + 2 days);
        t.windowLength = 1 hours;
        t.streamLength = 20 days;
    }

    function _startInactive() internal pure override returns (bool) {
        return true;
    }
}

/// @dev A raise that fails: a minimum the window cannot reach. Explores
///      refunds, single and batched, with transfers in between.
contract TBDInvariantsFailedRaiseTest is TBDInvariantsBase {
    function _config() internal view override returns (ITBD.Terms memory t) {
        t = _terms(300);
        t.minCopies = 20;
        t.windowLength = 1 hours;
    }

    function _prefund() internal pure override returns (uint256) {
        return 11;
    }
}
