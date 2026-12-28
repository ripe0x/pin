// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Ownable} from "openzeppelin-contracts/contracts/access/Ownable.sol";
import {Initializable} from "openzeppelin-contracts/contracts/proxy/utils/Initializable.sol";

import {Premint} from "../../src/premint/Premint.sol";
import {PremintFactory} from "../../src/premint/PremintFactory.sol";
import {PremintRenderer} from "../../src/premint/PremintRenderer.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {Vm} from "forge-std/Vm.sol";

import {PremintBase} from "./PremintBase.sol";

/// @dev A stand in for a later token implementation: the same `initialize`
///      call, and one thing an old project must never pick up.
contract PremintV2 is Premint {
    function version() external pure returns (uint256) {
        return 2;
    }
}

/// @dev The factory: creation, discovery, the fee, and above all that
///      nothing the owner can do reaches a project that already exists.
contract PremintFactoryTest is PremintBase {
    PremintFactory internal factory;
    Premint internal impl;
    PremintRenderer internal rImpl;
    address internal owner = makeAddr("factory owner");
    address internal creator = makeAddr("creator");

    function setUp() public {
        vm.warp(1_700_000_000);
        impl = new Premint();
        rImpl = new PremintRenderer();
        factory = new PremintFactory(owner, address(impl), address(rImpl), feeTo, 300);
    }

    function _create(IPremint.Terms memory t) internal returns (Premint p, PremintRenderer r) {
        vm.prank(creator);
        (address p_, address r_) = factory.create(t);
        p = Premint(p_);
        r = PremintRenderer(r_);
    }

    // ── construction ────────────────────────────────────────────────────────

    function test_constructor_storesItsSettings() public view {
        assertEq(factory.owner(), owner);
        assertEq(factory.implementation(), address(impl));
        assertEq(factory.rendererImplementation(), address(rImpl));
        assertEq(factory.feeRecipient(), feeTo);
        assertEq(factory.feeBps(), 300);
        assertEq(factory.MAX_FEE_BPS(), 1000);
        assertFalse(factory.paused());
        assertEq(factory.projectCount(), 0);
    }

    function test_constructor_emitsItsSettings() public {
        vm.expectEmit();
        emit PremintFactory.ImplementationSet(address(0), address(impl));
        vm.expectEmit();
        emit PremintFactory.RendererImplementationSet(address(0), address(rImpl));
        vm.expectEmit();
        emit PremintFactory.FeeSet(feeTo, 300);
        new PremintFactory(owner, address(impl), address(rImpl), feeTo, 300);
    }

    function test_constructor_rejectsBadSettings() public {
        address eoa = makeAddr("not a contract");
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.NotAContract.selector, eoa));
        new PremintFactory(owner, eoa, address(rImpl), feeTo, 300);
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.NotAContract.selector, eoa));
        new PremintFactory(owner, address(impl), eoa, feeTo, 300);
        vm.expectRevert(PremintFactory.InvalidFee.selector);
        new PremintFactory(owner, address(impl), address(rImpl), feeTo, 1001);
        vm.expectRevert(PremintFactory.InvalidFee.selector);
        new PremintFactory(owner, address(impl), address(rImpl), address(0), 1);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new PremintFactory(address(0), address(impl), address(rImpl), feeTo, 300);
    }

    function test_constructor_allowsNoFee() public {
        PremintFactory free = new PremintFactory(owner, address(impl), address(rImpl), address(0), 0);
        assertEq(free.feeBps(), 0);
        vm.prank(creator);
        (address p_,) = free.create(_terms(0));
        assertEq(Premint(p_).feeBps(), 0);
        assertEq(Premint(p_).feePerToken(), 0);
    }

    // ── create ──────────────────────────────────────────────────────────────

    function test_create_makesAWiredInactiveProject() public {
        IPremint.Terms memory t = _terms(300);
        address predicted = factory.predict(creator);

        vm.expectEmit(true, true, true, false);
        emit PremintFactory.ProjectCreated(predicted, artist, creator, address(0), address(impl));
        (Premint p, PremintRenderer r) = _create(t);

        assertEq(address(p), predicted, "the address was predictable");
        assertTrue(factory.isProject(address(p)));
        assertEq(factory.implementationOf(address(p)), address(impl));
        assertEq(factory.projectCount(), 1);
        assertEq(factory.createNonce(creator), 1);

        assertEq(p.name(), "Future Work");
        assertEq(p.symbol(), "FUTURE");
        assertEq(p.artist(), artist);
        assertEq(p.payout(), payout);
        assertEq(p.earlyPrice(), PRICE);
        assertEq(p.feeRecipient(), feeTo);
        assertEq(p.feeBps(), 300);
        assertEq(p.nextId(), 1, "ids start at 1 in a clone too");
        assertEq(p.renderer(), address(r), "the stock renderer is wired");
        assertEq(address(r.token()), address(p), "and bound to this token");
        assertFalse(p.activated(), "the artist has not consented yet");
        assertEq(uint8(p.state()), uint8(IPremint.State.Inactive));
        assertFalse(factory.isProject(address(r)), "a renderer is not a project");
    }

    function test_create_eventCarriesEveryField() public {
        vm.recordLogs();
        (Premint p, PremintRenderer r) = _create(_terms(300));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("ProjectCreated(address,address,address,address,address)");
        uint256 seen;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter != address(factory) || logs[i].topics[0] != sig) continue;
            seen++;
            (address renderer_, address implementation_) = abi.decode(logs[i].data, (address, address));
            assertEq(address(uint160(uint256(logs[i].topics[1]))), address(p), "project");
            assertEq(address(uint160(uint256(logs[i].topics[2]))), artist, "artist");
            assertEq(address(uint160(uint256(logs[i].topics[3]))), creator, "creator");
            assertEq(renderer_, address(r), "renderer");
            assertEq(implementation_, address(impl), "implementation");
        }
        assertEq(seen, 1, "exactly one ProjectCreated");
    }

    /// @dev The creator gets nothing: no role in the token, the renderer or the money.
    function test_create_givesTheCreatorNoRole() public {
        IPremint.Terms memory t = _terms(300);
        t.payout = creator; // the creator names themselves as payout
        (Premint p, PremintRenderer r) = _create(t);

        vm.startPrank(creator);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        vm.expectRevert(IPremint.NotArtist.selector);
        p.setRenderer(address(0));
        vm.expectRevert(IPremint.NotArtist.selector);
        p.setPayout(creator);
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        r.setProject("mine", "mine");
        vm.stopPrank();

        vm.deal(stranger, PRICE);
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotActivated.selector);
        p.mint{value: PRICE}(1);

        // The artist reviews, fixes the payout, then consents.
        vm.startPrank(artist);
        p.setPayout(payout);
        vm.expectEmit();
        emit IPremint.Activated(artist, payout, address(r), uint64(block.timestamp), uint64(block.timestamp) + WINDOW);
        p.activate();
        r.setProject("a project", "ipfs://card");
        vm.stopPrank();

        _fund(p, 12);
        p.claim();
        assertEq(creator.balance, 0);
        assertEq(payout.balance, 12 * 0.02 ether);
    }

    function test_create_theFactoryHoldsNoRoleEither() public {
        (Premint p, PremintRenderer r) = _create(_terms(300));
        vm.startPrank(address(factory));
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        vm.expectRevert(IPremint.NotArtist.selector);
        p.setRenderer(address(0));
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        r.setArtwork("x", "");
        vm.stopPrank();
        vm.startPrank(owner);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.activate();
        vm.expectRevert(IPremint.NotArtist.selector);
        p.setPayout(owner);
        vm.stopPrank();
    }

    function test_create_requiresTheCurrentFeeInTheTerms() public {
        IPremint.Terms memory t = _terms(300);
        t.feeBps = 299;
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.FeeMismatch.selector, feeTo, uint16(300)));
        factory.create(t);

        t = _terms(300);
        t.feeRecipient = stranger;
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.FeeMismatch.selector, feeTo, uint16(300)));
        factory.create(t);

        // No fee at all is a mismatch too: the fee cannot be opted out of here.
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.FeeMismatch.selector, feeTo, uint16(300)));
        factory.create(_terms(0));

        assertEq(factory.projectCount(), 0);
    }

    /// @dev A fee change that lands before a pending create makes it revert.
    ///      It never goes through at a rate the creator did not see.
    function test_create_revertsWhenTheFeeChangedUnderneathIt() public {
        IPremint.Terms memory t = _terms(300);
        vm.prank(owner);
        factory.setFee(feeTo, 1000);
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.FeeMismatch.selector, feeTo, uint16(1000)));
        factory.create(t);
    }

    function test_create_invalidTermsRevertAndLeaveNothingBehind() public {
        IPremint.Terms memory t = _terms(300);
        t.noticeLength = 0;
        address predicted = factory.predict(creator);
        vm.prank(creator);
        vm.expectRevert(IPremint.InvalidTerms.selector);
        factory.create(t);
        assertEq(predicted.code.length, 0, "no clone left behind");
        assertFalse(factory.isProject(predicted));
        assertEq(factory.projectCount(), 0);
        assertEq(factory.createNonce(creator), 0);
    }

    function test_create_eachCallGetsItsOwnAddress() public {
        IPremint.Terms memory t = _terms(300);
        (Premint a,) = _create(t);
        address next = factory.predict(creator);
        (Premint b,) = _create(t);
        assertEq(address(b), next);
        assertTrue(address(a) != address(b));
        assertEq(factory.createNonce(creator), 2);

        // Another caller cannot land on, or take, the creator's next address.
        address mine = factory.predict(creator);
        vm.prank(stranger);
        (address theirs,) = factory.create(t);
        assertTrue(theirs != mine);
        assertEq(factory.predict(creator), mine, "someone else's create does not move it");
        (Premint c,) = _create(t);
        assertEq(address(c), mine);
        assertEq(factory.projectCount(), 4);
    }

    function test_isProject_falseForAnythingElse() public {
        assertFalse(factory.isProject(address(0)));
        assertFalse(factory.isProject(address(impl)), "the implementation is not a project");
        assertFalse(factory.isProject(address(factory)));
        // A clone made outside the factory, with any fee, is not one of its projects.
        Premint outsider = _deployInactive(_terms(0));
        assertFalse(factory.isProject(address(outsider)));
        assertEq(factory.implementationOf(address(outsider)), address(0));
    }

    // ── initializers ────────────────────────────────────────────────────────

    function test_implementation_canNeverBeInitialized() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        impl.initialize(_terms(300), address(0));
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        rImpl.initialize(address(impl));
        assertEq(impl.artist(), address(0));
        assertFalse(impl.activated());
    }

    function test_project_cannotBeInitializedTwice() public {
        (Premint p, PremintRenderer r) = _create(_terms(300));
        IPremint.Terms memory hijack = _terms(300);
        hijack.artist = stranger;
        hijack.payout = stranger;
        vm.prank(stranger);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        p.initialize(hijack, address(0));
        vm.prank(artist);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        p.initialize(hijack, address(0));
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        r.initialize(address(this));
        assertEq(p.artist(), artist);
        assertEq(address(r.token()), address(p));
    }

    // ── a new implementation never reaches an existing project ──────────────

    function test_setImplementation_onlyAffectsLaterProjects() public {
        (Premint old,) = _create(_terms(300));
        vm.prank(artist);
        old.activate();
        _fund(old, 12);
        bytes memory codeBefore = address(old).code;
        uint256 heldBefore = old.held();

        PremintV2 v2 = new PremintV2();
        vm.expectEmit();
        emit PremintFactory.ImplementationSet(address(impl), address(v2));
        vm.prank(owner);
        factory.setImplementation(address(v2));
        assertEq(factory.implementation(), address(v2));

        // The old project: same code, same recorded implementation, same money.
        assertEq(address(old).code, codeBefore, "the clone's code cannot change");
        assertEq(factory.implementationOf(address(old)), address(impl));
        assertEq(old.held(), heldBefore);
        assertEq(old.artist(), artist);
        vm.expectRevert();
        PremintV2(address(old)).version();
        // And it still works.
        vm.warp(block.timestamp + 30 days);
        assertGt(_exit(old, 1), 0);

        // A new project runs the new code.
        (Premint fresh,) = _create(_terms(300));
        assertEq(factory.implementationOf(address(fresh)), address(v2));
        assertEq(PremintV2(address(fresh)).version(), 2);
        assertEq(fresh.artist(), artist);
    }

    /// @dev A project is an EIP-1167 minimal proxy: 45 bytes that hard code
    ///      the implementation. There is no admin slot and no upgrade call.
    function test_project_isAMinimalProxyOfItsImplementation() public {
        (Premint p, PremintRenderer r) = _create(_terms(300));
        assertEq(
            address(p).code,
            abi.encodePacked(hex"363d3d373d3d3d363d73", address(impl), hex"5af43d82803e903d91602b57fd5bf3")
        );
        assertEq(
            address(r).code,
            abi.encodePacked(hex"363d3d373d3d3d363d73", address(rImpl), hex"5af43d82803e903d91602b57fd5bf3")
        );
    }

    function test_setImplementation_rejectsAnAddressWithNoCode() public {
        address eoa = makeAddr("not a contract");
        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.NotAContract.selector, eoa));
        factory.setImplementation(eoa);
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.NotAContract.selector, address(0)));
        factory.setImplementation(address(0));
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.NotAContract.selector, eoa));
        factory.setRendererImplementation(eoa);
        vm.stopPrank();
        assertEq(factory.implementation(), address(impl));
        assertEq(factory.rendererImplementation(), address(rImpl));
    }

    function test_setRendererImplementation_onlyAffectsLaterProjects() public {
        (Premint old, PremintRenderer oldR) = _create(_terms(300));
        PremintRenderer r2 = new PremintRenderer();
        vm.expectEmit();
        emit PremintFactory.RendererImplementationSet(address(rImpl), address(r2));
        vm.prank(owner);
        factory.setRendererImplementation(address(r2));
        assertEq(factory.rendererImplementation(), address(r2));

        assertEq(old.renderer(), address(oldR), "the old project keeps its renderer");
        (, PremintRenderer freshR) = _create(_terms(300));
        assertEq(
            address(freshR).code,
            abi.encodePacked(hex"363d3d373d3d3d363d73", address(r2), hex"5af43d82803e903d91602b57fd5bf3")
        );
    }

    // ── the fee ─────────────────────────────────────────────────────────────

    function test_setFee_onlyAffectsLaterProjects() public {
        (Premint old,) = _create(_terms(300));
        address newRecipient = makeAddr("new fee recipient");
        vm.expectEmit();
        emit PremintFactory.FeeSet(newRecipient, 500);
        vm.prank(owner);
        factory.setFee(newRecipient, 500);

        assertEq(old.feeBps(), 300, "an existing project keeps its fee");
        assertEq(old.feeRecipient(), feeTo);

        IPremint.Terms memory t = _terms(300);
        t.feeBps = 500;
        t.feeRecipient = newRecipient;
        (Premint fresh,) = _create(t);
        assertEq(fresh.feeBps(), 500);
        assertEq(fresh.feeRecipient(), newRecipient);
    }

    function test_setFee_isCappedAndNeedsARecipient() public {
        vm.startPrank(owner);
        vm.expectRevert(PremintFactory.InvalidFee.selector);
        factory.setFee(feeTo, 1001);
        vm.expectRevert(PremintFactory.InvalidFee.selector);
        factory.setFee(address(0), 1);
        factory.setFee(feeTo, 1000);
        assertEq(factory.feeBps(), 1000);
        factory.setFee(address(0), 0);
        assertEq(factory.feeBps(), 0);
        assertEq(factory.feeRecipient(), address(0));
        vm.stopPrank();
    }

    // ── pause ───────────────────────────────────────────────────────────────

    function test_pause_stopsCreationAndNothingElse() public {
        (Premint old,) = _create(_terms(300));
        vm.expectEmit();
        emit PremintFactory.PausedSet(true);
        vm.prank(owner);
        factory.setPaused(true);
        assertTrue(factory.paused());

        vm.prank(creator);
        vm.expectRevert(PremintFactory.FactoryPaused.selector);
        factory.create(_terms(300));

        // An existing project does not notice.
        vm.prank(artist);
        old.activate();
        _fund(old, 12);
        assertTrue(factory.isProject(address(old)));

        vm.prank(owner);
        factory.setPaused(false);
        _create(_terms(300));
        assertEq(factory.projectCount(), 2);
    }

    // ── owner only ──────────────────────────────────────────────────────────

    function test_settings_ownerOnly() public {
        address[3] memory others = [creator, artist, stranger];
        for (uint256 i = 0; i < others.length; i++) {
            vm.startPrank(others[i]);
            vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, others[i]));
            factory.setImplementation(address(rImpl));
            vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, others[i]));
            factory.setRendererImplementation(address(impl));
            vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, others[i]));
            factory.setFee(others[i], 1000);
            vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, others[i]));
            factory.setPaused(true);
            vm.stopPrank();
        }
        assertEq(factory.implementation(), address(impl));
        assertEq(factory.feeBps(), 300);
        assertFalse(factory.paused());
    }

    function test_ownership_movesInTwoSteps() public {
        address next = makeAddr("next owner");
        vm.prank(owner);
        factory.transferOwnership(next);
        assertEq(factory.owner(), owner, "nothing moves until the new owner accepts");
        vm.prank(next);
        factory.acceptOwnership();
        assertEq(factory.owner(), next);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, owner));
        factory.setPaused(true);
    }

    // ── end to end through the factory ──────────────────────────────────────

    function test_lifecycle_throughTheFactory() public {
        (Premint p, PremintRenderer r) = _create(_terms(300));
        vm.prank(artist);
        p.activate();
        uint256 t0 = _fund(p, 12);
        p.claim();
        assertEq(payout.balance, 12 * 0.02 ether);

        vm.warp(t0 + STREAM / 2);
        assertEq(_exit(p, 3), 0.01425 ether);

        vm.startPrank(artist);
        r.setArtwork("ipfs://final", "");
        p.openPublic(0.12 ether);
        vm.stopPrank();
        _mintPublic(p, stranger, 2);
        assertEq(p.publicProceeds(), 2 * 0.1164 ether);

        p.claimFee();
        assertEq(feeTo.balance, 12 * 0.0015 ether + 2 * 0.0036 ether);
        assertEq(address(p).balance, p.held() + p.publicProceeds());
        assertGt(bytes(p.tokenURI(1)).length, 0);
    }
}
