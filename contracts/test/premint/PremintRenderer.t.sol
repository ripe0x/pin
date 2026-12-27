// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IERC721Errors} from "openzeppelin-contracts/contracts/interfaces/draft-IERC6093.sol";
import {Base64} from "solady/utils/Base64.sol";

import {Premint} from "../../src/premint/Premint.sol";
import {PremintRenderer} from "../../src/premint/PremintRenderer.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";

contract PremintRendererTest is PremintBase {
    Premint internal p;
    PremintRenderer internal r;

    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    function setUp() public {
        p = _deploy(_terms(300));
        r = new PremintRenderer(address(p));
        vm.prank(artist);
        p.setRenderer(address(r));
    }

    function _json(string memory body) internal pure returns (string memory) {
        return string.concat("data:application/json;base64,", Base64.encode(bytes(body)));
    }

    // ── the token's pointer ─────────────────────────────────────────────────

    function test_setRenderer_onlyArtistEmitsAndDelegates() public {
        Premint q = _deploy(_terms(300));
        PremintRenderer r2 = new PremintRenderer(address(q));
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        q.setRenderer(address(r2));

        vm.expectEmit();
        emit IPremint.RendererSet(address(r2));
        vm.expectEmit();
        emit BatchMetadataUpdate(0, type(uint256).max);
        vm.prank(artist);
        q.setRenderer(address(r2));
        assertEq(q.renderer(), address(r2));

        _mintEach(q, 1);
        assertEq(q.tokenURI(1), r2.tokenURI(1));
        assertEq(q.contractURI(), r2.contractURI());
    }

    function test_setRenderer_canBeSwappedAndClearedUntilFrozen() public {
        _mintEach(p, 1);
        PremintRenderer r2 = new PremintRenderer(address(p));
        vm.startPrank(artist);
        r2.setArtwork("ipfs://two", "");
        p.setRenderer(address(r2));
        assertEq(p.tokenURI(1), r2.tokenURI(1));
        p.setRenderer(address(0));
        assertEq(p.tokenURI(1), 'data:application/json;utf8,{"name":"Future Work #1"}');
        vm.stopPrank();
    }

    function test_freeze_locksThePointerForGood() public {
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        p.freeze();

        vm.expectEmit();
        emit IPremint.ArtFrozen(address(r));
        vm.prank(artist);
        p.freeze();
        assertTrue(p.frozen());

        vm.startPrank(artist);
        vm.expectRevert(IPremint.IsFrozen.selector);
        p.setRenderer(address(0));
        vm.expectRevert(IPremint.IsFrozen.selector);
        p.freeze();
        p.note("notes still work after freeze", "");
        vm.stopPrank();
        assertEq(p.renderer(), address(r));
    }

    function test_freeze_needsARenderer() public {
        Premint q = _deploy(_terms(300));
        vm.prank(artist);
        vm.expectRevert(IPremint.NoRenderer.selector);
        q.freeze();
    }

    function test_freeze_movesNoMoney() public {
        uint256 t0 = _fund(p, 12);
        vm.warp(t0 + 40 days);
        uint256 held = p.held();
        uint256 claimable = p.claimable();
        uint256 value = p.exitValue();
        vm.startPrank(artist);
        r.setArtwork("ipfs://art", "");
        p.freeze();
        vm.stopPrank();
        assertEq(p.held(), held);
        assertEq(p.claimable(), claimable);
        assertEq(p.exitValue(), value);
        assertEq(_exit(p, 1), value, "exits are untouched by art actions");
    }

    function test_notifyMetadataUpdate_artistOrRendererOnly() public {
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtistOrRenderer.selector);
        p.notifyMetadataUpdate();

        vm.expectEmit(address(p));
        emit BatchMetadataUpdate(0, type(uint256).max);
        vm.prank(artist);
        p.notifyMetadataUpdate();

        vm.expectEmit(address(p));
        emit BatchMetadataUpdate(0, type(uint256).max);
        vm.prank(address(r));
        p.notifyMetadataUpdate();
    }

    // ── the stock renderer ──────────────────────────────────────────────────

    function test_renderer_rejectsZeroToken() public {
        vm.expectRevert(PremintRenderer.ZeroToken.selector);
        new PremintRenderer(address(0));
    }

    function test_renderer_pendingCardBeforeArtwork() public {
        _mintEach(p, 1);
        assertFalse(r.published());
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Pending"}]}'
            )
        );
        vm.prank(artist);
        r.setProject("a work in progress", "ipfs://card");
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","description":"a work in progress","image":"ipfs://card","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Pending"}]}'
            )
        );
        assertEq(
            p.contractURI(), _json('{"name":"Future Work","description":"a work in progress","image":"ipfs://card"}')
        );
    }

    function test_renderer_artworkReplacesTheCardOnEveryLiveCopy() public {
        _fund(p, 12);
        vm.startPrank(artist);
        r.setProject("the description", "ipfs://card");
        p.openPublic(FLOOR);
        r.setArtwork("ipfs://art", "ipfs://anim");
        vm.stopPrank();
        uint256 pub = _mintPublic(p, stranger, 1);
        assertTrue(r.published());
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","description":"the description","image":"ipfs://art","animation_url":"ipfs://anim","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Published"}]}'
            )
        );
        assertEq(
            p.tokenURI(pub),
            _json(
                '{"name":"Future Work #13","description":"the description","image":"ipfs://art","animation_url":"ipfs://anim","attributes":[{"trait_type":"Edition","value":"Public"},{"trait_type":"Artwork","value":"Published"}]}'
            )
        );
        assertEq(
            p.contractURI(),
            _json(
                '{"name":"Future Work","description":"the description","image":"ipfs://art","animation_url":"ipfs://anim"}'
            )
        );
    }

    function test_renderer_imageOnlyCountsAsPublished() public {
        _mintEach(p, 1);
        vm.prank(artist);
        r.setArtwork("ipfs://art", "");
        assertTrue(r.published());
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","image":"ipfs://art","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Published"}]}'
            )
        );
    }

    function test_renderer_animationOnlyCountsAsPublished() public {
        _mintEach(p, 1);
        vm.prank(artist);
        r.setArtwork("", "ipfs://anim");
        assertTrue(r.published());
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","animation_url":"ipfs://anim","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Published"}]}'
            )
        );
    }

    function test_renderer_artworkCanBeRevisedAndWithdrawn() public {
        _mintEach(p, 1);
        vm.startPrank(artist);
        r.setProject("", "ipfs://card");
        r.setArtwork("ipfs://v1", "");
        r.setArtwork("ipfs://v2", "");
        assertEq(r.image(), "ipfs://v2");
        r.setArtwork("", "");
        vm.stopPrank();
        assertFalse(r.published());
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","image":"ipfs://card","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Pending"}]}'
            )
        );
    }

    function test_renderer_escapesArtistStrings() public {
        _mintEach(p, 1);
        vm.prank(artist);
        r.setProject('say "hi"\n', 'x"y');
        assertEq(
            p.tokenURI(1),
            _json(
                '{"name":"Future Work #1","description":"say \\"hi\\"\\n","image":"x\\"y","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Pending"}]}'
            )
        );
    }

    function test_renderer_escapesTheTokenName() public {
        IPremint.Terms memory t = _terms(300);
        t.name = 'the "work"';
        Premint q = _deploy(t);
        PremintRenderer r2 = new PremintRenderer(address(q));
        _mintEach(q, 1);
        assertEq(
            r2.tokenURI(1),
            _json(
                '{"name":"the \\"work\\" #1","attributes":[{"trait_type":"Edition","value":"Early"},{"trait_type":"Artwork","value":"Pending"}]}'
            )
        );
        assertEq(r2.contractURI(), _json('{"name":"the \\"work\\""}'));
        assertEq(q.contractURI(), 'data:application/json;utf8,{"name":"the \\"work\\""}');
    }

    function test_renderer_revertsForMissingToken() public {
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        r.tokenURI(1);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        p.tokenURI(1);
    }

    function test_renderer_onlyTheTokensCurrentArtistCanEdit() public {
        vm.startPrank(stranger);
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        r.setProject("x", "y");
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        r.setArtwork("x", "y");
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        r.lock();
        vm.stopPrank();

        address next = makeAddr("next");
        vm.prank(artist);
        p.transferArtist(next);
        vm.prank(next);
        p.acceptArtist();
        vm.prank(artist);
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        r.setArtwork("x", "y");
        vm.prank(next);
        r.setArtwork("ipfs://by-next", "");
        assertEq(r.image(), "ipfs://by-next");
    }

    function test_renderer_lockRemovesEverySetter() public {
        vm.startPrank(artist);
        r.setArtwork("ipfs://final", "");
        vm.expectEmit();
        emit PremintRenderer.Locked();
        r.lock();
        assertTrue(r.locked());
        vm.expectRevert(PremintRenderer.IsLocked.selector);
        r.setArtwork("ipfs://other", "");
        vm.expectRevert(PremintRenderer.IsLocked.selector);
        r.setProject("x", "y");
        vm.expectRevert(PremintRenderer.IsLocked.selector);
        r.lock();
        vm.stopPrank();
        assertEq(r.image(), "ipfs://final");
    }

    function test_renderer_settersPingTheTokenWhenCurrent() public {
        vm.expectEmit(address(r));
        emit PremintRenderer.ArtworkSet("ipfs://art", "");
        vm.expectEmit(address(p));
        emit BatchMetadataUpdate(0, type(uint256).max);
        vm.prank(artist);
        r.setArtwork("ipfs://art", "");

        vm.expectEmit(address(r));
        emit PremintRenderer.ProjectSet("d", "i");
        vm.expectEmit(address(p));
        emit BatchMetadataUpdate(0, type(uint256).max);
        vm.prank(artist);
        r.setProject("d", "i");
    }

    function test_renderer_settersStillWorkWhenNotCurrent() public {
        PremintRenderer spare = new PremintRenderer(address(p));
        vm.recordLogs();
        vm.prank(artist);
        spare.setArtwork("ipfs://spare", ""); // the token rejects the ping, the setter must not revert
        assertEq(spare.image(), "ipfs://spare");
        assertEq(vm.getRecordedLogs().length, 1, "only the renderer's own event");
    }
}
