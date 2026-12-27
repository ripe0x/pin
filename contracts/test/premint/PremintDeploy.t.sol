// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {DeployPremint} from "../../script/DeployPremint.s.sol";
import {Premint} from "../../src/premint/Premint.sol";
import {PremintRenderer} from "../../src/premint/PremintRenderer.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";

contract PremintDeployTest is PremintBase {
    DeployPremint internal script;

    function setUp() public {
        script = new DeployPremint();
    }

    function test_deploy_artistBroadcasterWiresTheRenderer() public {
        IPremint.Terms memory t = _terms(300);
        (Premint token, PremintRenderer renderer) = script.runWith(t, artist);
        assertEq(token.renderer(), address(renderer));
        assertEq(address(renderer.token()), address(token));
        assertEq(token.artist(), artist);
        assertEq(token.payout(), payout);
        assertEq(token.earlyPrice(), PRICE);
        assertEq(token.cap(), 30);
        assertFalse(token.frozen());
    }

    function test_deploy_otherBroadcasterLeavesWiringToTheArtist() public {
        IPremint.Terms memory t = _terms(300);
        (Premint token, PremintRenderer renderer) = script.runWith(t, stranger);
        assertEq(token.renderer(), address(0));
        assertEq(token.artist(), artist, "the deployer gets no role");
        vm.prank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        token.setRenderer(address(renderer));
        vm.prank(artist);
        token.setRenderer(address(renderer));
        assertEq(token.renderer(), address(renderer));
    }
}
