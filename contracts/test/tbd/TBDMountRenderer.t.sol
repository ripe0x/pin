// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";

import {TBD} from "../../src/tbd/TBD.sol";
import {IMount, TBDMountRenderer} from "../../src/tbd/TBDMountRenderer.sol";
import {TBDRenderer} from "../../src/tbd/TBDRenderer.sol";
import {TBDBase} from "./TBDBase.sol";

/// @dev Echo the inputs to verify the adapter independently of layout and font data.
contract EchoMount is IMount {
    function coverage(string calldata, string calldata) external pure returns (bool, bool) {
        return (true, true);
    }

    function svg(string calldata title, string calldata artist, uint32 seed, uint256 id)
        external
        pure
        returns (string memory)
    {
        return string(abi.encode(title, artist, seed, id));
    }
}

contract TBDMountRendererTest is TBDBase {
    TBD internal p;
    TBDMountRenderer internal r;
    EchoMount internal mount;

    event BatchMetadataUpdate(uint256 from, uint256 to);

    function setUp() public {
        mount = new EchoMount();
        rendererImpl = new TBDMountRenderer(mount);
        p = _deploy(_terms(300));
        r = TBDMountRenderer(address(_renderer(address(p))));
        vm.prank(artist);
        p.setRenderer(address(r));
    }

    function _json(string memory uri) internal pure returns (string memory) {
        return string(Base64.decode(LibString.slice(uri, bytes("data:application/json;base64,").length)));
    }

    function _checkImage(string memory uri, string memory credit, uint32 seed, uint256 id) internal pure {
        string memory data = Base64.encode(abi.encode("Future Work", credit, seed, id));
        assertEq(vm.parseJsonString(_json(uri), ".image"), string.concat("data:image/svg+xml;base64,", data));
    }

    function test_atomicSetupAndEdits() public {
        vm.expectRevert();
        vm.prank(stranger);
        r.setEdition("Other", "someone", 5);
        assertFalse(r.configured());
        vm.startPrank(artist);
        r.setProject("Old", "ipfs://override");
        r.setEdition("Current", "ripe.eth", 0);
        assertTrue(r.configured());
        assertEq(r.description(), "Current");
        assertEq(r.pendingImage(), "");
        _checkImage(p.contractURI(), "ripe.eth", 0, 0);
        r.setProject("Revised", "");
        _checkImage(p.contractURI(), "ripe.eth", 0, 0);
        vm.stopPrank();
    }

    function test_rejectsMissingGenerator() public {
        vm.expectRevert(TBDMountRenderer.MissingMount.selector);
        new TBDMountRenderer(IMount(stranger));
    }

    function test_projectSeedIsStableAcrossCollectionAndCopies() public {
        uint32 seed = uint32(uint160(address(p)));
        assertEq(r.mountSeed(), seed);
        string memory cover = p.contractURI();
        _checkImage(cover, "", seed, 0);
        _mintEach(p, 2);
        _checkImage(p.tokenURI(1), "", seed, 1);
        _checkImage(p.tokenURI(2), "", seed, 2);
        assertEq(p.contractURI(), cover);
    }

    function test_artistCanRerollBeforeMintIncludingZeroAndNotify() public {
        vm.startPrank(artist);
        r.setMount("first", 41);
        _checkImage(p.contractURI(), "first", 41, 0);
        vm.expectEmit(address(r));
        emit TBDMountRenderer.MountSet("ripe", 0);
        vm.expectEmit(address(p));
        emit BatchMetadataUpdate(0, type(uint256).max);
        r.setMount("ripe", 0);
        vm.stopPrank();
        _mintEach(p, 1);
        _checkImage(p.tokenURI(1), "ripe", 0, 1);
        vm.prank(artist);
        vm.expectRevert(TBDMountRenderer.AlreadyMinted.selector);
        r.setMount("other", 20);
    }

    function test_setMountRequiresCurrentArtistAndUnlockedArtwork() public {
        vm.prank(stranger);
        vm.expectRevert(TBDRenderer.NotArtist.selector);
        r.setMount("other", 1);
        vm.startPrank(artist);
        r.setArtwork("ipfs://final", "");
        r.lockArtwork();
        vm.expectRevert(TBDRenderer.ArtworkIsLocked.selector);
        r.setMount("ripe", 1);
        vm.stopPrank();
    }

    function test_refundOfLastCopyDoesNotReopenSetMount() public {
        _fund(p, 1);
        vm.prank(_holder(1));
        p.refund(1);
        assertEq(p.totalSupply(), 0);
        vm.prank(artist);
        vm.expectRevert(TBDMountRenderer.AlreadyMinted.selector);
        r.setMount("other", 1);
    }

    function test_exitOfLastCopyKeepsLayoutForRemint() public {
        vm.prank(artist);
        r.setMount("ripe", 41);
        _fund(p, 10);
        for (uint256 i = 1; i <= 10; i++) {
            _exit(p, i);
        }
        assertEq(p.totalSupply(), 0);
        vm.prank(artist);
        vm.expectRevert(TBDMountRenderer.AlreadyMinted.selector);
        r.setMount("other", 1);
        uint256 id = _remint(p, stranger);
        _checkImage(p.tokenURI(id), "ripe", 41, id);
    }

    function test_customPendingAndAnimationBypassMountUntilCleared() public {
        _mintEach(p, 1);
        string memory original = p.tokenURI(1);
        vm.mockCallRevert(address(mount), abi.encodeWithSelector(IMount.svg.selector), bytes("unreachable"));
        vm.startPrank(artist);
        r.setProject("", 'ipfs://custom"image');
        assertEq(vm.parseJsonString(_json(p.tokenURI(1)), ".image"), 'ipfs://custom"image');
        assertEq(vm.parseJsonString(_json(p.contractURI()), ".image"), 'ipfs://custom"image');
        r.setProject("", "");
        r.setArtwork("", "ipfs://animation");
        string memory json = _json(p.tokenURI(1));
        assertEq(vm.parseJsonString(json, ".animation_url"), "ipfs://animation");
        assertFalse(vm.keyExistsJson(json, ".image"));
        assertFalse(vm.keyExistsJson(_json(p.contractURI()), ".image"));
        vm.clearMockedCalls();
        r.setArtwork("", "");
        vm.stopPrank();
        assertEq(p.tokenURI(1), original);
    }

    function test_missingGlyphCoverageStillAllowsValidCredit() public {
        string memory credit = unicode"月光";
        vm.mockCall(address(mount), abi.encodeCall(IMount.coverage, ("Future Work", credit)), abi.encode(true, false));
        vm.prank(artist);
        r.setMount(credit, 12);
        _checkImage(p.contractURI(), credit, 12, 0);
    }

    function test_invalidCreditRevertsBeforeWriting() public {
        vm.startPrank(artist);
        r.setMount("ripe", 7);
        string memory bad = LibString.repeat("a", 73);
        vm.mockCallRevert(
            address(mount),
            abi.encodeCall(IMount.coverage, ("Future Work", bad)),
            abi.encodeWithSelector(IMount.InvalidCaption.selector)
        );
        vm.expectRevert(IMount.InvalidCaption.selector);
        r.setMount(bad, 8);
        vm.stopPrank();
        assertEq(r.credit(), "ripe");
        assertEq(r.mountSeed(), 7);
    }

    function test_invalidCaptionPreservesPendingMetadataWithoutImage() public {
        _mintEach(p, 1);
        vm.prank(artist);
        r.setProject("Description", "");
        vm.mockCallRevert(
            address(mount),
            abi.encodeWithSelector(IMount.svg.selector),
            abi.encodeWithSelector(IMount.InvalidCaption.selector)
        );
        string memory json = _json(p.tokenURI(1));
        assertEq(vm.parseJsonString(json, ".name"), "Future Work #1");
        assertEq(vm.parseJsonString(json, ".description"), "Description");
        assertEq(vm.parseJsonString(json, ".attributes[1].value"), "Pending");
        assertFalse(vm.keyExistsJson(json, ".image"));
        assertFalse(vm.keyExistsJson(_json(p.contractURI()), ".image"));
    }

    function test_unexpectedAndEmptyRevertsBubbleThroughMetadata() public {
        _mintEach(p, 1);
        bytes memory reason = abi.encodeWithSignature("RenderFailed(uint256)", 12);
        vm.mockCallRevert(address(mount), abi.encodeWithSelector(IMount.svg.selector), reason);
        vm.expectRevert(reason);
        p.tokenURI(1);
        vm.mockCallRevert(address(mount), abi.encodeWithSelector(IMount.svg.selector), bytes(""));
        vm.expectRevert(bytes(""));
        p.contractURI();
    }
}
