// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {console2} from "forge-std/Script.sol";
import {DeployTBDMount} from "./DeployTBDMount.s.sol";
import {TBDMountRenderer} from "../src/tbd/TBDMountRenderer.sol";
import {TBDFactory} from "../src/tbd/TBDFactory.sol";

/// @notice A new isolated factory. Never change the existing owner, renderer, pause or grace.
contract DeployTBDRehearsal is DeployTBDMount {
    address constant TOKEN = 0x89046F5C1d957805140b9a79ded9d2740Bb8b231;
    address constant RECIPIENT = 0xea194A186EBe76A84E2B2027f5f23F81939c05AD;

    function run() external override returns (TBDMountRenderer renderer) {
        require(block.chainid == 11155111 && TOKEN.code.length > 0, "Expected Sepolia TBD");
        address owner = vm.envAddress("TBD_SENDER");
        require(owner == msg.sender && owner != address(0), "Sender mismatch");
        renderer = _deployMount();
        vm.startBroadcast();
        TBDFactory factory = new TBDFactory(owner, TOKEN, address(renderer), RECIPIENT, 300, 5 minutes);
        vm.stopBroadcast();
        require(factory.paused() && factory.projectCount() == 0, "Factory must start paused");
        console2.log("Rehearsal factory", address(factory));
    }
}
