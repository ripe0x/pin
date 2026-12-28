// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {Premint} from "../src/premint/Premint.sol";
import {PremintFactory} from "../src/premint/PremintFactory.sol";
import {PremintRenderer} from "../src/premint/PremintRenderer.sol";
import {IPremint} from "../src/premint/interfaces/IPremint.sol";

/// @notice Creates one Premint project through the factory: the token and
///         its stock renderer, already wired together.
///
///         This script never activates the project. Nothing can be minted
///         until the artist reads the terms printed here and calls
///         `activate()` on the token themselves.
///
/// @dev    Every term is read from the environment and is final once
///         created. Amounts are in wei, lengths in seconds, rates in bps.
///         A value that does not fit its type reverts here. It is never cut
///         down to a different valid term.
///
///         The fee is not an input. It is read from the factory, printed,
///         and passed back to it, so the project carries exactly the fee
///         shown on screen or the call reverts.
///
///         Required: PREMINT_FACTORY, PREMINT_NAME, PREMINT_SYMBOL,
///         PREMINT_ARTIST, PREMINT_EARLY_PRICE, PREMINT_MIN_PUBLIC_PRICE,
///         PREMINT_MIN_COPIES, PREMINT_WINDOW_LENGTH, PREMINT_STREAM_LENGTH,
///         PREMINT_NOTICE_LENGTH, PREMINT_ADVANCE_BPS.
///
///         Optional, default 0 or the zero address: PREMINT_PAYOUT (artist),
///         PREMINT_EARLY_LIMIT (0 = uncapped window), PREMINT_CAP,
///         PREMINT_PUBLIC_ALLOTMENT, PREMINT_MAX_PER_ADDRESS,
///         PREMINT_WINDOW_START (0 = at activation), PREMINT_ROYALTY_BPS.
contract DeployPremint is Script {
    /// @dev A value read from the environment does not fit the term's type.
    error ValueOutOfRange(string name, uint256 value, uint256 max);
    /// @dev The deployed contract does not hold the term that was asked for.
    error DeployedTermMismatch(string name);

    /// @dev CLI entrypoint: broadcasts as the sender forge supplies
    ///      (--account, --ledger or --private-key).
    function run() external returns (Premint token, PremintRenderer renderer) {
        PremintFactory factory = PremintFactory(vm.envAddress("PREMINT_FACTORY"));
        return runWith(termsFromEnv("PREMINT_", factory), factory, msg.sender);
    }

    function runWith(IPremint.Terms memory t, PremintFactory factory, address broadcaster)
        public
        returns (Premint token, PremintRenderer renderer)
    {
        logTerms(t, factory, broadcaster);

        vm.startBroadcast(broadcaster);
        (address token_, address renderer_) = factory.create(t);
        vm.stopBroadcast();
        token = Premint(token_);
        renderer = PremintRenderer(renderer_);

        verifyDeployed(token, renderer, t, factory);

        console2.log("== created, terms verified against chain state");
        console2.log("Premint:", address(token));
        console2.log("PremintRenderer:", address(renderer));
        console2.log("implementation:", factory.implementationOf(address(token)));
        console2.log("locked per copy (wei):", token.lockedPerToken());
        console2.log("NOT ACTIVE. Minting opens only after the artist calls activate() on the token.");
    }

    /// @notice Read every term from the environment under `prefix`.
    /// @dev    The prefix exists so tests can exercise this exact path with
    ///         their own variable names. The CLI always uses `PREMINT_`.
    function termsFromEnv(string memory prefix, PremintFactory factory) public view returns (IPremint.Terms memory t) {
        t.name = vm.envString(_k(prefix, "NAME"));
        t.symbol = vm.envString(_k(prefix, "SYMBOL"));
        t.artist = vm.envAddress(_k(prefix, "ARTIST"));
        t.payout = vm.envOr(_k(prefix, "PAYOUT"), address(0));
        // The fee comes from the factory, never from the environment.
        t.feeRecipient = factory.feeRecipient();
        t.feeBps = factory.feeBps();
        t.earlyPrice = vm.envUint(_k(prefix, "EARLY_PRICE"));
        t.minPublicPrice = vm.envUint(_k(prefix, "MIN_PUBLIC_PRICE"));
        t.minCopies = vm.envUint(_k(prefix, "MIN_COPIES"));
        t.earlyLimit = vm.envOr(_k(prefix, "EARLY_LIMIT"), uint256(0));
        t.cap = vm.envOr(_k(prefix, "CAP"), uint256(0));
        t.publicAllotment = vm.envOr(_k(prefix, "PUBLIC_ALLOTMENT"), uint256(0));
        t.maxPerAddress = vm.envOr(_k(prefix, "MAX_PER_ADDRESS"), uint256(0));
        t.windowStart = _u64(_k(prefix, "WINDOW_START"), vm.envOr(_k(prefix, "WINDOW_START"), uint256(0)));
        t.windowLength = _u64(_k(prefix, "WINDOW_LENGTH"), vm.envUint(_k(prefix, "WINDOW_LENGTH")));
        t.streamLength = _u64(_k(prefix, "STREAM_LENGTH"), vm.envUint(_k(prefix, "STREAM_LENGTH")));
        // No default: how much warning holders get is a choice, not an omission.
        t.noticeLength = _u64(_k(prefix, "NOTICE_LENGTH"), vm.envUint(_k(prefix, "NOTICE_LENGTH")));
        t.advanceBps = _u16(_k(prefix, "ADVANCE_BPS"), vm.envUint(_k(prefix, "ADVANCE_BPS")));
        t.royaltyBps = _u16(_k(prefix, "ROYALTY_BPS"), vm.envOr(_k(prefix, "ROYALTY_BPS"), uint256(0)));
    }

    /// @notice Print the resolved terms and recipients. Runs before any
    ///         transaction is sent, so a wrong value can be caught on screen.
    function logTerms(IPremint.Terms memory t, PremintFactory factory, address broadcaster) public view {
        console2.log("== Premint terms, final once created");
        console2.log("factory:", address(factory));
        console2.log("implementation:", factory.implementation());
        console2.log("name:", t.name);
        console2.log("symbol:", t.symbol);
        console2.log("broadcaster:", broadcaster);
        console2.log("artist:", t.artist);
        console2.log("payout (artist claims and royalties):", t.payout == address(0) ? t.artist : t.payout);
        console2.log("fee recipient (from the factory):", t.feeRecipient);
        console2.log("early price (wei):", t.earlyPrice);
        console2.log("min public price (wei):", t.minPublicPrice);
        console2.log("min copies:", t.minCopies);
        console2.log("early limit (0 = uncapped window):", t.earlyLimit);
        console2.log("cap (0 in uncapped mode):", t.cap);
        console2.log("public allotment:", t.publicAllotment);
        console2.log("max per address (0 = no limit):", t.maxPerAddress);
        console2.log("scheduled start (unix, 0 = at activation):", t.windowStart);
        console2.log("window length (s):", t.windowLength);
        console2.log("stream length (s):", t.streamLength);
        console2.log("notice length (s):", t.noticeLength);
        console2.log("advance (bps):", t.advanceBps);
        console2.log("fee (bps, from the factory):", t.feeBps);
        console2.log("royalty (bps):", t.royaltyBps);
    }

    /// @notice Read the deployed contracts back and compare every term and
    ///         recipient with what was asked for. Reverts on any difference.
    function verifyDeployed(Premint token, PremintRenderer renderer, IPremint.Terms memory t, PremintFactory factory)
        public
        view
    {
        _same("factory project", factory.isProject(address(token)));
        _same("name", keccak256(bytes(token.name())) == keccak256(bytes(t.name)));
        _same("symbol", keccak256(bytes(token.symbol())) == keccak256(bytes(t.symbol)));
        _same("artist", token.artist() == t.artist);
        _same("payout", token.payout() == (t.payout == address(0) ? t.artist : t.payout));
        _same("feeRecipient", token.feeRecipient() == t.feeRecipient);
        _same("earlyPrice", token.earlyPrice() == t.earlyPrice);
        _same("minPublicPrice", token.minPublicPrice() == t.minPublicPrice);
        _same("minCopies", token.minCopies() == t.minCopies);
        _same("earlyLimit", token.earlyLimit() == t.earlyLimit);
        _same("cap", token.cap() == t.cap);
        _same("publicAllotment", token.publicAllotment() == t.publicAllotment);
        _same("maxPerAddress", token.maxPerAddress() == t.maxPerAddress);
        _same("scheduledStart", token.scheduledStart() == t.windowStart);
        _same("windowLength", token.windowLength() == t.windowLength);
        _same("streamLength", token.streamLength() == t.streamLength);
        _same("noticeLength", token.noticeLength() == t.noticeLength);
        _same("advanceBps", token.advanceBps() == t.advanceBps);
        _same("feeBps", token.feeBps() == t.feeBps);
        _same("royaltyBps", token.royaltyBps() == t.royaltyBps);
        _same("activated", !token.activated());
        _same("renderer token", address(renderer.token()) == address(token));
        _same("renderer", token.renderer() == address(renderer));
    }

    function _same(string memory name, bool ok) internal pure {
        if (!ok) revert DeployedTermMismatch(name);
    }

    function _k(string memory prefix, string memory name) internal pure returns (string memory) {
        return string.concat(prefix, name);
    }

    function _u64(string memory name, uint256 value) internal pure returns (uint64) {
        if (value > type(uint64).max) revert ValueOutOfRange(name, value, type(uint64).max);
        return uint64(value);
    }

    function _u16(string memory name, uint256 value) internal pure returns (uint16) {
        if (value > type(uint16).max) revert ValueOutOfRange(name, value, type(uint16).max);
        return uint16(value);
    }
}
