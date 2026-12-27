// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Premint} from "../../src/premint/Premint.sol";
import {PremintRenderer} from "../../src/premint/PremintRenderer.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";

/// @dev Artist consent. A project named after an artist takes no ETH and
///      cannot be closed until that artist activates it.
contract PremintActivationTest is PremintBase {
    Premint internal p;

    function setUp() public {
        vm.warp(1_700_000_000);
        // Deployed by this test contract, a third party, for the artist.
        p = _deployInactive(_terms(300));
    }

    function _tryMint(Premint q, address who) internal {
        vm.deal(who, PRICE);
        vm.prank(who);
        q.mint{value: PRICE}(1);
    }

    function test_inactive_startsWithNoWindow() public view {
        assertFalse(p.activated());
        assertEq(p.windowStart(), 0);
        assertEq(p.windowEnd(), 0);
        assertEq(uint8(p.state()), uint8(IPremint.State.Inactive));
        assertEq(p.artist(), artist);
    }

    function test_inactive_cannotAcceptEth() public {
        vm.expectRevert(IPremint.NotActivated.selector);
        this.mintAs(p, stranger);

        // Still closed long after the scheduled window would have passed.
        vm.warp(block.timestamp + 400 days);
        vm.expectRevert(IPremint.NotActivated.selector);
        this.mintAs(p, stranger);

        // No other payable path, and no bare ETH.
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(p).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(p).balance, 0);
    }

    function mintAs(Premint q, address who) external {
        _tryMint(q, who);
    }

    function test_inactive_cannotFinalize() public {
        vm.expectRevert(IPremint.NotActivated.selector);
        p.finalize();
        vm.warp(block.timestamp + 400 days);
        vm.expectRevert(IPremint.NotActivated.selector);
        p.finalize();
        assertFalse(p.finalized());
        assertFalse(p.failed(), "an untouched project is not a failed raise");
        assertEq(uint8(p.state()), uint8(IPremint.State.Inactive));
    }

    function test_activate_onlyTheNamedArtist() public {
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        // The deployer has no standing either.
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        // Nor does the payout address.
        vm.prank(payout);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        assertFalse(p.activated());
    }

    function test_activate_opensAFullWindowAndEmits() public {
        uint64 nowTs = uint64(block.timestamp);
        vm.expectEmit();
        emit IPremint.Activated(artist, payout, address(0), nowTs, nowTs + WINDOW);
        vm.prank(artist);
        p.activate();

        assertTrue(p.activated());
        assertEq(p.windowStart(), nowTs);
        assertEq(p.windowEnd(), nowTs + WINDOW);
        assertEq(uint8(p.state()), uint8(IPremint.State.Open));
        _tryMint(p, stranger);
        assertEq(p.ownerOf(1), stranger);
        assertEq(p.held(), PRICE);
    }

    function test_activate_cannotRepeat() public {
        vm.startPrank(artist);
        p.activate();
        uint64 start = p.windowStart();
        vm.expectRevert(IPremint.AlreadyActivated.selector);
        p.activate();
        vm.warp(block.timestamp + 3 days);
        vm.expectRevert(IPremint.AlreadyActivated.selector);
        p.activate();
        vm.stopPrank();
        assertEq(p.windowStart(), start, "a second call cannot move the window");
        assertEq(p.windowEnd(), start + WINDOW);
    }

    function test_activate_cannotRepeatAfterFinalize() public {
        vm.prank(artist);
        p.activate();
        _fund(p, 12);
        vm.prank(artist);
        vm.expectRevert(IPremint.AlreadyActivated.selector);
        p.activate();
    }

    function test_activate_keepsAFutureScheduledStart() public {
        IPremint.Terms memory t = _terms(300);
        uint64 scheduled = uint64(block.timestamp + 5 days);
        t.windowStart = scheduled;
        Premint q = _deployInactive(t);
        assertEq(q.scheduledStart(), scheduled);

        vm.warp(block.timestamp + 1 days);
        vm.prank(artist);
        q.activate();
        assertEq(q.windowStart(), scheduled);
        assertEq(q.windowEnd(), scheduled + WINDOW);
        assertEq(uint8(q.state()), uint8(IPremint.State.Pending));

        vm.expectRevert(IPremint.WindowNotOpen.selector);
        this.mintAs(q, stranger);
        vm.warp(scheduled);
        _tryMint(q, stranger);
    }

    function test_activate_exactlyAtTheScheduledStart() public {
        IPremint.Terms memory t = _terms(300);
        uint64 scheduled = uint64(block.timestamp + 5 days);
        t.windowStart = scheduled;
        Premint q = _deployInactive(t);
        vm.warp(scheduled);
        vm.prank(artist);
        q.activate();
        assertEq(q.windowStart(), scheduled);
        assertEq(q.windowEnd(), scheduled + WINDOW);
    }

    /// @dev Activating after the scheduled start, even after the whole
    ///      scheduled window, still leaves a full window from that moment.
    function test_activate_lateStillLeavesAFullWindow() public {
        IPremint.Terms memory t = _terms(300);
        uint64 scheduled = uint64(block.timestamp + 1 days);
        t.windowStart = scheduled;
        Premint q = _deployInactive(t);

        vm.warp(scheduled + WINDOW + 30 days);
        uint64 late = uint64(block.timestamp);
        vm.prank(artist);
        q.activate();
        assertEq(q.windowStart(), late);
        assertEq(q.windowEnd(), late + WINDOW, "full length, not what was left of the schedule");
        assertEq(uint8(q.state()), uint8(IPremint.State.Open));

        vm.warp(late + WINDOW);
        _tryMint(q, stranger);
        vm.expectRevert(IPremint.WindowStillOpen.selector);
        q.finalize();
    }

    /// @dev Someone else deploys and pays for it. They get no role, cannot
    ///      open the sale, and cannot redirect the money.
    function test_thirdPartyDeployNeedsTheArtistForEverything() public {
        address deployer = makeAddr("deployer");
        IPremint.Terms memory t = _terms(300);
        t.payout = deployer; // the deployer names themselves as payout
        vm.prank(deployer);
        Premint q = new Premint(t);
        vm.prank(deployer);
        PremintRenderer r = new PremintRenderer(address(q));

        vm.startPrank(deployer);
        vm.expectRevert(IPremint.NotArtist.selector);
        q.activate();
        vm.expectRevert(IPremint.NotArtist.selector);
        q.setRenderer(address(r));
        vm.expectRevert(IPremint.NotArtist.selector);
        q.setPayout(deployer);
        vm.stopPrank();
        vm.expectRevert(IPremint.NotActivated.selector);
        this.mintAs(q, stranger);

        // The artist reviews, fixes the payout and the renderer, then consents.
        vm.startPrank(artist);
        q.setPayout(payout);
        q.setRenderer(address(r));
        vm.expectEmit();
        emit IPremint.Activated(artist, payout, address(r), uint64(block.timestamp), uint64(block.timestamp) + WINDOW);
        q.activate();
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
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        vm.prank(next);
        p.activate();
        assertTrue(p.activated());
    }

    function test_inactive_artistCanStillPrepare() public {
        PremintRenderer r = new PremintRenderer(address(p));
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
        vm.expectRevert(IPremint.NotFunded.selector);
        p.lastCall();
        vm.expectRevert(IPremint.NotFunded.selector);
        p.openPublic(FLOOR);
        vm.stopPrank();
        vm.expectRevert(IPremint.NotFunded.selector);
        p.remint{value: PRICE}();
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claim();
        vm.expectRevert(IPremint.NothingToClaim.selector);
        p.claimFee();
        assertEq(p.claimable(), 0);
        assertEq(p.exitValue(), 0);
        assertEq(p.openSpots(), 0);
        assertEq(p.publicCapacity(), 0);
    }
}
