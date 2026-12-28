// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {Premint} from "../src/premint/Premint.sol";
import {PremintFactory} from "../src/premint/PremintFactory.sol";
import {PremintRenderer} from "../src/premint/PremintRenderer.sol";

/// @notice One time setup: deploys the Premint token implementation, the
///         stock renderer implementation and the factory that clones them.
///         Projects are then created with `DeployPremint.s.sol`.
///
/// @dev    Required, with no defaults, because each is an owner decision:
///         PREMINT_FACTORY_OWNER, PREMINT_FEE_RECIPIENT, PREMINT_FEE_BPS.
///         A fee of zero is allowed and must be written out as 0.
///
///         The owner can later point the factory at a new implementation,
///         change the fee, or pause it. All three apply to later projects
///         only. No project that exists can be changed from here.
contract DeployPremintFactory is Script {
    error ValueOutOfRange(string name, uint256 value, uint256 max);
    error DeployedValueMismatch(string name);

    struct Config {
        address owner;
        address feeRecipient;
        uint16 feeBps;
    }

    /// @dev CLI entrypoint: broadcasts as the sender forge supplies.
    function run() external returns (PremintFactory factory) {
        return runWith(configFromEnv("PREMINT_"), msg.sender);
    }

    function runWith(Config memory c, address broadcaster) public returns (PremintFactory factory) {
        console2.log("== Premint factory");
        console2.log("broadcaster:", broadcaster);
        console2.log("owner:", c.owner);
        console2.log("fee recipient:", c.feeRecipient);
        console2.log("fee (bps):", c.feeBps);

        vm.startBroadcast(broadcaster);
        Premint implementation = new Premint();
        PremintRenderer rendererImplementation = new PremintRenderer();
        factory = new PremintFactory(
            c.owner, address(implementation), address(rendererImplementation), c.feeRecipient, c.feeBps
        );
        vm.stopBroadcast();

        verifyDeployed(factory, address(implementation), address(rendererImplementation), c);

        console2.log("== deployed, settings verified against chain state");
        console2.log("Premint implementation:", address(implementation));
        console2.log("PremintRenderer implementation:", address(rendererImplementation));
        console2.log("PremintFactory:", address(factory));
    }

    /// @dev The prefix exists so tests can run this exact path under their
    ///      own variable names. The CLI always uses `PREMINT_`.
    function configFromEnv(string memory prefix) public view returns (Config memory c) {
        c.owner = vm.envAddress(string.concat(prefix, "FACTORY_OWNER"));
        c.feeRecipient = vm.envAddress(string.concat(prefix, "FEE_RECIPIENT"));
        string memory name = string.concat(prefix, "FEE_BPS");
        uint256 bps = vm.envUint(name);
        if (bps > type(uint16).max) revert ValueOutOfRange(name, bps, type(uint16).max);
        c.feeBps = uint16(bps);
    }

    function verifyDeployed(
        PremintFactory factory,
        address implementation,
        address rendererImplementation,
        Config memory c
    ) public view {
        _same("owner", factory.owner() == c.owner);
        _same("implementation", factory.implementation() == implementation);
        _same("rendererImplementation", factory.rendererImplementation() == rendererImplementation);
        _same("feeRecipient", factory.feeRecipient() == c.feeRecipient);
        _same("feeBps", factory.feeBps() == c.feeBps);
        _same("paused", !factory.paused());
    }

    function _same(string memory name, bool ok) internal pure {
        if (!ok) revert DeployedValueMismatch(name);
    }
}
