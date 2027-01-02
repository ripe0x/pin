// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {TBDMountRenderer, IMount} from "../src/tbd/TBDMountRenderer.sol";

/// @notice Deploy the shared Empty Mount engine and a clone implementation.
///         No factory writes. Build src/mount before running this script.
/// @dev Load the isolated IR artifacts like Forge's deployCode helper. Each
///      creation is a separate transaction and fits the EVM code size limit.
contract DeployTBDMount is Script {
    function run() external virtual returns (TBDMountRenderer renderer) {
        return _deployMount();
    }

    function _deployMount() internal returns (TBDMountRenderer renderer) {
        string memory path = string.concat(vm.projectRoot(), "/mount/outlines/pages.json");
        string[] memory hexPages = vm.parseJsonStringArray(vm.readFile(path), "$");
        address[] memory pages = new address[](hexPages.length);
        bytes memory pageCode = vm.getCode("Outline.sol:GlyphPage");
        bytes memory plainCode = vm.getCode("Plain.sol:Plain");
        bytes memory repeatCode = vm.getCode("Repeat.sol:Repeat");
        bytes memory outlineCode = vm.getCode("Outline.sol:Outline");

        vm.startBroadcast();
        for (uint256 i; i < pages.length; ++i) {
            bytes memory data = vm.parseBytes(string.concat("0x", hexPages[i]));
            pages[i] = _create(bytes.concat(pageCode, abi.encode(data)));
        }
        address plain = _create(plainCode);
        address repeat = _create(repeatCode);
        address engine = _create(bytes.concat(outlineCode, abi.encode(plain, repeat, pages)));
        renderer = new TBDMountRenderer(IMount(engine));
        vm.stopBroadcast();
        console2.log("Mount engine", engine);
        console2.log("Renderer implementation", address(renderer));
    }

    function _create(bytes memory code) private returns (address deployed) {
        assembly ("memory-safe") {
            deployed := create(0, add(code, 32), mload(code))
        }
        require(deployed.code.length != 0, "Mount deployment failed");
    }
}
