// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {TBD} from "../../src/tbd/TBD.sol";
import {TBDRenderer} from "../../src/tbd/TBDRenderer.sol";
import {ITBD} from "../../src/tbd/interfaces/ITBD.sol";
import {TBDBase} from "./TBDBase.sol";

/// @dev Artist consent. A project named after an artist takes no ETH and
///      cannot be closed until that artist activates it.
contract TBDActivationTest is TBDBase {
    TBD internal p;

    function setUp() public {
        vm.warp(1_700_000_000);
        // Deployed by this test contract, a third party, for the artist.
        p = _deployInactive(_terms(300));
    }

    function _tryMint(TBD q, address who) internal {
        vm.deal(who, PRICE);
        vm.prank(who);
        q.mint{value: PRICE}(1);
    }

    function test_inactive_startsWithNoWindow() public view {
        assertFalse(p.activated());
        assertEq(p.windowStart(), 0);
        assertEq(p.windowEnd(), 0);
        assertEq(uint8(p.state()), uint8(ITBD.State.Inactive));
        assertEq(p.artist(), artist);
    }

    function test_inactive_cannotAcceptEth() public {
        vm.expectRevert(ITBD.NotActivated.selector);
        this.mintAs(p, stranger);

        // Still closed long after the scheduled window would have passed.
        vm.warp(block.timestamp + 400 days);
        vm.expectRevert(ITBD.NotActivated.selector);
        this.mintAs(p, stranger);

        // No other payable path, and no bare ETH.
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(p).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(p).balance, 0);
    }

    function mintAs(TBD q, address who) external {
        _tryMint(q, who);
    }

    function test_inactive_cannotFinalize() public {
        vm.expectRevert(ITBD.NotActivated.selector);
        p.finalize();
        vm.warp(block.timestamp + 400 days);
        vm.expectRevert(ITBD.NotActivated.selector);
        p.finalize();
        assertFalse(p.finalized());
        assertFalse(p.failed(), "an untouched project is not a failed raise");
        assertEq(uint8(p.state()), uint8(ITBD.State.Inactive));
    }

    function test_activate_onlyTheNamedArtist() public {
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.activate(payout);
        // The deployer has no standing either.
        vm.expectRevert(ITBD.NotArtist.selector);
        p.activate(payout);
        // Nor does the payout address.
        vm.prank(payout);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.activate(payout);
        assertFalse(p.activated());
    }

    function test_activate_opensAFullWindowAndEmits() public {
        uint64 nowTs = uint64(block.timestamp);
        vm.expectEmit();
        emit ITBD.Activated(artist, payout, address(0), nowTs, nowTs + WINDOW);
        vm.prank(artist);
        p.activate(payout);

        assertTrue(p.activated());
        assertEq(p.windowStart(), nowTs);
        assertEq(p.windowEnd(), nowTs + WINDOW);
        assertEq(uint8(p.state()), uint8(ITBD.State.Open));
        _tryMint(p, stranger);
        assertEq(p.ownerOf(1), stranger);
        assertEq(p.held(), PRICE);
    }

    // ── the payout is the artist's choice, made here ────────────────────────

    function test_activate_namesThePayout() public {
        assertEq(p.payout(), artist, "until then it is the artist");
        uint64 nowTs = uint64(block.timestamp);
        vm.expectEmit();
        emit ITBD.PayoutSet(payout);
        vm.expectEmit();
        emit ITBD.Activated(artist, payout, address(0), nowTs, nowTs + WINDOW);
        vm.prank(artist);
        p.activate(payout);

        assertEq(p.payout(), payout);
        (address receiver,) = p.royaltyInfo(1, 1 ether);
        assertEq(receiver, payout, "royalties follow the same choice");
        _fund(p, 12);
        p.claim();
        assertEq(payout.balance, 12 * 0.02 ether);
        assertEq(artist.balance, 0);
    }

    function test_activate_zeroPayoutMeansTheArtist() public {
        uint64 nowTs = uint64(block.timestamp);
        vm.expectEmit();
        emit ITBD.PayoutSet(artist);
        vm.expectEmit();
        emit ITBD.Activated(artist, artist, address(0), nowTs, nowTs + WINDOW);
        vm.prank(artist);
        p.activate(address(0));

        assertEq(p.payout(), artist);
        _fund(p, 12);
        p.claim();
        assertEq(artist.balance, 12 * 0.02 ether);
    }

    /// @dev Activation is the one statement of where the money goes. It
    ///      replaces whatever was set before it, including by `setPayout`.
    function test_activate_replacesAnEarlierSetPayout() public {
        vm.startPrank(artist);
        p.setPayout(stranger);
        assertEq(p.payout(), stranger);
        p.activate(address(0));
        vm.stopPrank();
        assertEq(p.payout(), artist, "zero means the artist, not whatever was there");

        TBD q = _deployInactive(_terms(300));
        vm.startPrank(artist);
        q.setPayout(stranger);
        q.activate(payout);
        vm.stopPrank();
        assertEq(q.payout(), payout);
    }

    function test_activate_aRefusedCallNamesNoPayout() public {
        vm.prank(stranger);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.activate(stranger);
        assertEq(p.payout(), artist);

        vm.startPrank(artist);
        p.activate(payout);
        vm.expectRevert(ITBD.AlreadyActivated.selector);
        p.activate(stranger);
        vm.stopPrank();
        assertEq(p.payout(), payout, "a second call cannot move the payout");
    }

    function test_activate_zeroPayoutAfterAHandoverMeansTheNewArtist() public {
        address next = makeAddr("next");
        vm.prank(artist);
        p.transferArtist(next);
        vm.prank(next);
        p.acceptArtist();
        assertEq(p.payout(), artist, "the placeholder is still the first artist");
        vm.prank(next);
        p.activate(address(0));
        assertEq(p.payout(), next, "whoever consents is who gets paid");
    }

    function test_activate_payoutCanStillChangeAfterwards() public {
        vm.startPrank(artist);
        p.activate(payout);
        p.setPayout(stranger);
        vm.stopPrank();
        _fund(p, 12);
        p.claim();
        assertEq(stranger.balance, 12 * 0.02 ether);
        assertEq(payout.balance, 0);
    }

    function test_activate_cannotRepeat() public {
        vm.startPrank(artist);
        p.activate(payout);
        uint64 start = p.windowStart();
        vm.expectRevert(ITBD.AlreadyActivated.selector);
        p.activate(payout);
        vm.warp(block.timestamp + 3 days);
        vm.expectRevert(ITBD.AlreadyActivated.selector);
        p.activate(payout);
        vm.stopPrank();
        assertEq(p.windowStart(), start, "a second call cannot move the window");
        assertEq(p.windowEnd(), start + WINDOW);
    }

    function test_activate_cannotRepeatAfterFinalize() public {
        vm.prank(artist);
        p.activate(payout);
        _fund(p, 12);
        vm.prank(artist);
        vm.expectRevert(ITBD.AlreadyActivated.selector);
        p.activate(payout);
    }

    function test_activate_keepsAFutureScheduledStart() public {
        ITBD.Terms memory t = _terms(300);
        uint64 scheduled = uint64(block.timestamp + 5 days);
        t.windowStart = scheduled;
        TBD q = _deployInactive(t);
        assertEq(q.scheduledStart(), scheduled);

        vm.warp(block.timestamp + 1 days);
        vm.prank(artist);
        q.activate(payout);
        assertEq(q.windowStart(), scheduled);
        assertEq(q.windowEnd(), scheduled + WINDOW);
        assertEq(uint8(q.state()), uint8(ITBD.State.Pending));

        vm.expectRevert(ITBD.WindowNotOpen.selector);
        this.mintAs(q, stranger);
        vm.warp(scheduled);
        _tryMint(q, stranger);
    }

    function test_activate_exactlyAtTheScheduledStart() public {
        ITBD.Terms memory t = _terms(300);
        uint64 scheduled = uint64(block.timestamp + 5 days);
        t.windowStart = scheduled;
        TBD q = _deployInactive(t);
        vm.warp(scheduled);
        vm.prank(artist);
        q.activate(payout);
        assertEq(q.windowStart(), scheduled);
        assertEq(q.windowEnd(), scheduled + WINDOW);
    }

    /// @dev Activating after the scheduled start, even after the whole
    ///      scheduled window, still leaves a full window from that moment.
    function test_activate_lateStillLeavesAFullWindow() public {
        ITBD.Terms memory t = _terms(300);
        uint64 scheduled = uint64(block.timestamp + 1 days);
        t.windowStart = scheduled;
        TBD q = _deployInactive(t);

        vm.warp(scheduled + WINDOW + 30 days);
        uint64 late = uint64(block.timestamp);
        vm.prank(artist);
        q.activate(payout);
        assertEq(q.windowStart(), late);
        assertEq(q.windowEnd(), late + WINDOW, "full length, not what was left of the schedule");
        assertEq(uint8(q.state()), uint8(ITBD.State.Open));

        vm.warp(late + WINDOW);
        _tryMint(q, stranger);
        vm.expectRevert(ITBD.WindowStillOpen.selector);
        q.finalize();
    }

    /// @dev Someone else deploys and pays for it. They get no role, cannot
    ///      open the sale, and cannot redirect the money.
    function test_thirdPartyDeployNeedsTheArtistForEverything() public {
        address deployer = makeAddr("deployer");
        ITBD.Terms memory t = _terms(300);
        vm.prank(deployer);
        TBD q = _deployInactive(t);
        vm.prank(deployer);
        TBDRenderer r = _renderer(address(q));

        vm.startPrank(deployer);
        vm.expectRevert(ITBD.NotArtist.selector);
        q.activate(payout);
        vm.expectRevert(ITBD.NotArtist.selector);
        q.setRenderer(address(r));
        vm.expectRevert(ITBD.NotArtist.selector);
        q.setPayout(deployer);
        vm.stopPrank();
        vm.expectRevert(ITBD.NotActivated.selector);
        this.mintAs(q, stranger);

        // The artist reviews, sets the renderer, then consents and names the payout.
        assertEq(q.payout(), artist, "the creator never chooses the payout");
        vm.startPrank(artist);
        q.setRenderer(address(r));
        vm.expectEmit();
        emit ITBD.Activated(artist, payout, address(r), uint64(block.timestamp), uint64(block.timestamp) + WINDOW);
        q.activate(payout);
        vm.stopPrank();

        _fund(q, 12);
        q.claim();
        assertEq(deployer.balance, 0);
        assertEq(payout.balance, 12 * 0.02 ether);
    }

    function test_activate_followsAHandedOverArtistRole() public {
        address next = makeAddr("next");
        vm.prank(artist);
        p.transferArtist(next);
        vm.prank(next);
        p.acceptArtist();

        vm.prank(artist);
        vm.expectRevert(ITBD.NotArtist.selector);
        p.activate(payout);
        vm.prank(next);
        p.activate(payout);
        assertTrue(p.activated());
    }

    function test_inactive_artistCanStillPrepare() public {
        TBDRenderer r = _renderer(address(p));
        vm.startPrank(artist);
        p.setRenderer(address(r));
        p.setPayout(stranger);
        p.note("getting ready", "");
        vm.stopPrank();
        assertEq(p.renderer(), address(r));
        assertEq(p.payout(), stranger);
        assertFalse(p.activated());
    }

    function test_inactive_moneyFunctionsAreAllClosed() public {
        vm.startPrank(artist);
        vm.expectRevert(ITBD.NotFunded.selector);
        p.lastCall();
        vm.expectRevert(ITBD.NotFunded.selector);
        p.openPublic(FLOOR);
        vm.stopPrank();
        vm.expectRevert(ITBD.NotFunded.selector);
        p.remint{value: PRICE}();
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claim();
        vm.expectRevert(ITBD.NothingToClaim.selector);
        p.claimFee();
        assertEq(p.claimable(), 0);
        assertEq(p.exitValue(), 0);
        assertEq(p.openSpots(), 0);
        assertEq(p.publicCapacity(), 0);
    }
}
