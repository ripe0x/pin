// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {Premint} from "../src/premint/Premint.sol";
import {PremintRenderer} from "../src/premint/PremintRenderer.sol";
import {IPremint} from "../src/premint/interfaces/IPremint.sol";

/// @notice Deploys one Premint project: the token, then the stock renderer
///         bound to it. If the broadcaster is the artist, the renderer is
///         wired in the same run. Otherwise the artist calls
///         `setRenderer(renderer)` afterwards.
///
/// @dev    Every term is read from the environment and is final once
///         deployed. Amounts are in wei, lengths in seconds, rates in bps.
///
///         Required: PREMINT_NAME, PREMINT_SYMBOL, PREMINT_ARTIST,
///         PREMINT_EARLY_PRICE, PREMINT_MIN_PUBLIC_PRICE, PREMINT_MIN_COPIES,
///         PREMINT_WINDOW_LENGTH, PREMINT_STREAM_LENGTH, PREMINT_ADVANCE_BPS.
///
///         Optional, default 0 or the zero address: PREMINT_PAYOUT (artist),
///         PREMINT_FEE_RECIPIENT, PREMINT_FEE_BPS, PREMINT_EARLY_LIMIT
///         (0 = uncapped window), PREMINT_CAP, PREMINT_PUBLIC_ALLOTMENT,
///         PREMINT_MAX_PER_ADDRESS, PREMINT_WINDOW_START (0 = now),
///         PREMINT_NOTICE_LENGTH, PREMINT_ROYALTY_BPS.
///
///         This script writes no deploy record: a Premint is one artist's
///         project, not a shared PND contract.
contract DeployPremint is Script {
    /// @dev CLI entrypoint: broadcasts as the sender forge supplies
    ///      (--account, --ledger or --private-key).
    function run() external returns (Premint token, PremintRenderer renderer) {
        return runWith(termsFromEnv(), msg.sender);
    }

    /// @dev Tests pass terms directly, since vm.setEnv is process wide.
    function runWith(IPremint.Terms memory t, address broadcaster)
        public
        returns (Premint token, PremintRenderer renderer)
    {
        vm.startBroadcast(broadcaster);
        token = new Premint(t);
        renderer = new PremintRenderer(address(token));
        bool wired = broadcaster == t.artist;
        if (wired) token.setRenderer(address(renderer));
        vm.stopBroadcast();

        console2.log("Premint:", address(token));
        console2.log("PremintRenderer:", address(renderer));
        console2.log("artist:", token.artist());
        console2.log("payout:", token.payout());
        console2.log("window start:", token.windowStart());
        console2.log("window end:", token.windowEnd());
        console2.log("locked per token (wei):", token.lockedPerToken());
        console2.log("renderer wired by this run:", wired);
    }

    function termsFromEnv() public view returns (IPremint.Terms memory t) {
        t.name = vm.envString("PREMINT_NAME");
        t.symbol = vm.envString("PREMINT_SYMBOL");
        t.artist = vm.envAddress("PREMINT_ARTIST");
        t.payout = vm.envOr("PREMINT_PAYOUT", address(0));
        t.feeRecipient = vm.envOr("PREMINT_FEE_RECIPIENT", address(0));
        t.earlyPrice = vm.envUint("PREMINT_EARLY_PRICE");
        t.minPublicPrice = vm.envUint("PREMINT_MIN_PUBLIC_PRICE");
        t.minCopies = vm.envUint("PREMINT_MIN_COPIES");
        t.earlyLimit = vm.envOr("PREMINT_EARLY_LIMIT", uint256(0));
        t.cap = vm.envOr("PREMINT_CAP", uint256(0));
        t.publicAllotment = vm.envOr("PREMINT_PUBLIC_ALLOTMENT", uint256(0));
        t.maxPerAddress = vm.envOr("PREMINT_MAX_PER_ADDRESS", uint256(0));
        t.windowStart = uint64(vm.envOr("PREMINT_WINDOW_START", uint256(0)));
        t.windowLength = uint64(vm.envUint("PREMINT_WINDOW_LENGTH"));
        t.streamLength = uint64(vm.envUint("PREMINT_STREAM_LENGTH"));
        t.noticeLength = uint64(vm.envOr("PREMINT_NOTICE_LENGTH", uint256(0)));
        t.advanceBps = uint16(vm.envUint("PREMINT_ADVANCE_BPS"));
        t.feeBps = uint16(vm.envOr("PREMINT_FEE_BPS", uint256(0)));
        t.royaltyBps = uint16(vm.envOr("PREMINT_ROYALTY_BPS", uint256(0)));
    }
}
