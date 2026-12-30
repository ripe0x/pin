// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {TBD} from "../src/tbd/TBD.sol";
import {TBDFactory} from "../src/tbd/TBDFactory.sol";
import {TBDRenderer} from "../src/tbd/TBDRenderer.sol";

/// @notice One time setup: deploys the TBD token implementation, the
///         stock renderer implementation and the factory that clones them.
///         Creation stays paused until the owner calls `setPaused(false)`.
///
/// @dev    Required, with no defaults, because each is an owner decision:
///         TBD_FACTORY_OWNER, TBD_FEE_RECIPIENT, TBD_FEE_BPS, TBD_EXIT_GRACE
///         (seconds exits stay open after an artist calls `complete`).
///         A fee of zero is allowed and must be written out as 0.
///
///         The owner can later point the factory at a new implementation,
///         change the fee or the exit grace, or pause it. All of these
///         apply to later projects only. No project that exists can be changed from here.
contract DeployTBDFactory is Script {
    error ValueOutOfRange(string name, uint256 value, uint256 max);
    error DeployedValueMismatch(string name);

    struct Config {
        address owner;
        address feeRecipient;
        uint16 feeBps;
        uint64 exitGrace;
    }

    /// @dev CLI entrypoint: broadcasts as the sender forge supplies.
    function run() external returns (TBDFactory factory) {
        return runWith(configFromEnv("TBD_"), msg.sender);
    }

    function runWith(Config memory c, address broadcaster) public returns (TBDFactory factory) {
        console2.log("== TBD factory");
        console2.log("broadcaster:", broadcaster);
        console2.log("owner:", c.owner);
        console2.log("fee recipient:", c.feeRecipient);
        console2.log("fee (bps):", c.feeBps);
        console2.log("exit grace (s):", c.exitGrace);

        vm.startBroadcast(broadcaster);
        TBD implementation = new TBD();
        TBDRenderer rendererImplementation = new TBDRenderer();
        factory = new TBDFactory(
            c.owner, address(implementation), address(rendererImplementation), c.feeRecipient, c.feeBps, c.exitGrace
        );
        vm.stopBroadcast();

        verifyDeployed(factory, address(implementation), address(rendererImplementation), c);

        console2.log("== deployed, settings verified against chain state");
        console2.log("TBD implementation:", address(implementation));
        console2.log("TBDRenderer implementation:", address(rendererImplementation));
        console2.log("TBDFactory:", address(factory));
    }

    /// @dev The prefix exists so tests can run this exact path under their
    ///      own variable names. The CLI always uses `TBD_`.
    function configFromEnv(string memory prefix) public view returns (Config memory c) {
        c.owner = vm.envAddress(string.concat(prefix, "FACTORY_OWNER"));
        c.feeRecipient = vm.envAddress(string.concat(prefix, "FEE_RECIPIENT"));
        string memory name = string.concat(prefix, "FEE_BPS");
        uint256 bps = vm.envUint(name);
        if (bps > type(uint16).max) revert ValueOutOfRange(name, bps, type(uint16).max);
        c.feeBps = uint16(bps);
        name = string.concat(prefix, "EXIT_GRACE");
        uint256 grace = vm.envUint(name);
        if (grace > type(uint64).max) revert ValueOutOfRange(name, grace, type(uint64).max);
        c.exitGrace = uint64(grace);
    }

    function verifyDeployed(TBDFactory factory, address implementation, address rendererImplementation, Config memory c)
        public
        view
    {
        _same("owner", factory.owner() == c.owner);
        _same("implementation", factory.implementation() == implementation);
        _same("rendererImplementation", factory.rendererImplementation() == rendererImplementation);
        _same("feeRecipient", factory.feeRecipient() == c.feeRecipient);
        _same("feeBps", factory.feeBps() == c.feeBps);
        _same("exitGrace", factory.exitGrace() == c.exitGrace);
        _same("paused", factory.paused());
    }

    function _same(string memory name, bool ok) internal pure {
        if (!ok) revert DeployedValueMismatch(name);
    }
}
