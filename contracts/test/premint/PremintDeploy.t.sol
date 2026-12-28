// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {DeployPremint} from "../../script/DeployPremint.s.sol";
import {DeployPremintFactory} from "../../script/DeployPremintFactory.s.sol";
import {Premint} from "../../src/premint/Premint.sol";
import {PremintFactory} from "../../src/premint/PremintFactory.sol";
import {PremintRenderer} from "../../src/premint/PremintRenderer.sol";
import {IPremint} from "../../src/premint/interfaces/IPremint.sol";
import {PremintBase} from "./PremintBase.sol";

/// @dev Both deploy scripts, including the real environment parsing path.
///      `vm.setEnv` is process wide and tests run in parallel, so every test
///      here reads its own variable prefix. The CLI always uses `PREMINT_`.
contract PremintDeployTest is PremintBase {
    DeployPremint internal script;
    DeployPremintFactory internal factoryScript;
    PremintFactory internal factory;
    address internal factoryOwner = makeAddr("factoryOwner");

    function setUp() public {
        script = new DeployPremint();
        factoryScript = new DeployPremintFactory();
        // The factory itself goes out through its own script, at a 3% fee.
        factory = factoryScript.runWith(DeployPremintFactory.Config(factoryOwner, feeTo, 300), makeAddr("pnd deployer"));
    }

    function _set(string memory prefix, string memory name, string memory value) internal {
        vm.setEnv(string.concat(prefix, name), value);
    }

    /// @dev Only the variables the script requires.
    function _setRequired(string memory prefix) internal {
        _set(prefix, "NAME", "Future Work");
        _set(prefix, "SYMBOL", "FUTURE");
        _set(prefix, "ARTIST", vm.toString(artist));
        _set(prefix, "EARLY_PRICE", "50000000000000000");
        _set(prefix, "MIN_PUBLIC_PRICE", "100000000000000000");
        _set(prefix, "MIN_COPIES", "10");
        _set(prefix, "WINDOW_LENGTH", "604800");
        _set(prefix, "STREAM_LENGTH", "31536000");
        _set(prefix, "NOTICE_LENGTH", "1209600");
        _set(prefix, "ADVANCE_BPS", "4000");
    }

    function _setAll(string memory prefix) internal {
        _setRequired(prefix);
        _set(prefix, "PAYOUT", vm.toString(payout));
        _set(prefix, "EARLY_LIMIT", "20");
        _set(prefix, "CAP", "30");
        _set(prefix, "PUBLIC_ALLOTMENT", "0");
        _set(prefix, "MAX_PER_ADDRESS", "3");
        _set(prefix, "WINDOW_START", "1900000000");
        _set(prefix, "ROYALTY_BPS", "500");
    }

    // ── runWith ─────────────────────────────────────────────────────────────

    function test_deploy_createsAWiredInactiveProjectThroughTheFactory() public {
        IPremint.Terms memory t = _terms(300);
        (Premint token, PremintRenderer renderer) = script.runWith(t, factory, artist);
        assertTrue(factory.isProject(address(token)));
        assertEq(factory.implementationOf(address(token)), factory.implementation());
        assertEq(token.renderer(), address(renderer), "wired at creation");
        assertEq(address(renderer.token()), address(token));
        assertEq(token.artist(), artist);
        assertEq(token.payout(), payout);
        assertEq(token.earlyPrice(), PRICE);
        assertEq(token.cap(), 30);
        assertEq(token.feeRecipient(), feeTo);
        assertEq(token.feeBps(), 300);
        assertFalse(token.rendererFrozen());
        assertFalse(token.activated(), "the script never activates");
    }

    function test_deploy_byAThirdPartyGivesThemNoRole() public {
        IPremint.Terms memory t = _terms(300);
        (Premint token, PremintRenderer renderer) = script.runWith(t, factory, stranger);
        assertEq(token.renderer(), address(renderer), "wired at creation, whoever creates");
        assertEq(token.artist(), artist, "the creator gets no role");
        vm.startPrank(stranger);
        vm.expectRevert(IPremint.NotArtist.selector);
        token.setRenderer(address(0));
        vm.expectRevert(IPremint.NotArtist.selector);
        token.activate();
        vm.expectRevert(PremintRenderer.NotArtist.selector);
        renderer.setProject("mine", "mine");
        vm.stopPrank();
        assertFalse(token.activated(), "creating for an artist does not activate for them");
        vm.prank(artist);
        token.activate();
        assertTrue(token.activated());
    }

    /// @dev The fee is the factory's. The script reads it, shows it, and
    ///      passes it back, so stale terms cannot go through.
    function test_deploy_feeComesFromTheFactory() public {
        _setRequired("PMT_FEE_");
        IPremint.Terms memory t = script.termsFromEnv("PMT_FEE_", factory);
        assertEq(t.feeRecipient, feeTo);
        assertEq(t.feeBps, 300);

        address newRecipient = makeAddr("new fee recipient");
        vm.prank(factoryOwner);
        factory.setFee(newRecipient, 500);

        // Terms read before the change no longer match, and the create reverts.
        vm.expectRevert(abi.encodeWithSelector(PremintFactory.FeeMismatch.selector, newRecipient, uint16(500)));
        script.runWith(t, factory, stranger);
    }

    function test_deploy_picksUpAFeeChange() public {
        address newRecipient = makeAddr("new fee recipient");
        vm.prank(factoryOwner);
        factory.setFee(newRecipient, 500);
        _setRequired("PMT_FEE2_");
        IPremint.Terms memory t = script.termsFromEnv("PMT_FEE2_", factory);
        assertEq(t.feeRecipient, newRecipient);
        assertEq(t.feeBps, 500);
        (Premint token,) = script.runWith(t, factory, stranger);
        assertEq(token.feeRecipient(), newRecipient);
        assertEq(token.feeBps(), 500);
    }

    /// @dev A fee variable in the environment is ignored. Only the factory sets it.
    function test_deploy_ignoresAFeeInTheEnvironment() public {
        _setRequired("PMT_FEE3_");
        _set("PMT_FEE3_", "FEE_BPS", "0");
        _set("PMT_FEE3_", "FEE_RECIPIENT", vm.toString(stranger));
        IPremint.Terms memory t = script.termsFromEnv("PMT_FEE3_", factory);
        assertEq(t.feeRecipient, feeTo);
        assertEq(t.feeBps, 300);
    }

    // ── environment parsing ─────────────────────────────────────────────────

    function test_env_everySettingIsRead() public {
        _setAll("PMT_ALL_");
        IPremint.Terms memory t = script.termsFromEnv("PMT_ALL_", factory);
        assertEq(t.name, "Future Work");
        assertEq(t.symbol, "FUTURE");
        assertEq(t.artist, artist);
        assertEq(t.payout, payout);
        assertEq(t.feeRecipient, feeTo);
        assertEq(t.earlyPrice, 0.05 ether);
        assertEq(t.minPublicPrice, 0.1 ether);
        assertEq(t.minCopies, 10);
        assertEq(t.earlyLimit, 20);
        assertEq(t.cap, 30);
        assertEq(t.publicAllotment, 0);
        assertEq(t.maxPerAddress, 3);
        assertEq(t.windowStart, 1_900_000_000);
        assertEq(t.windowLength, 7 days);
        assertEq(t.streamLength, 365 days);
        assertEq(t.noticeLength, 14 days);
        assertEq(t.advanceBps, 4000);
        assertEq(t.feeBps, 300);
        assertEq(t.royaltyBps, 500);
    }

    /// @dev Environment to chain: what the script parses is what is deployed.
    function test_env_parsedTermsDeployAndVerify() public {
        _setAll("PMT_E2E_");
        IPremint.Terms memory t = script.termsFromEnv("PMT_E2E_", factory);
        (Premint token, PremintRenderer renderer) = script.runWith(t, factory, stranger);
        script.verifyDeployed(token, renderer, t, factory);
        assertEq(token.scheduledStart(), 1_900_000_000);
        assertEq(token.windowLength(), 7 days);
        assertEq(token.streamLength(), 365 days);
        assertEq(token.noticeLength(), 14 days);
        assertEq(token.advanceBps(), 4000);
        assertEq(token.feeBps(), 300);
        assertEq(token.royaltyBps(), 500);
        assertEq(token.maxPerAddress(), 3);
        assertEq(token.feeRecipient(), feeTo);
        assertEq(token.payout(), payout);
        assertFalse(token.activated());
    }

    function test_env_omittedOptionalSettingsDefaultToZero() public {
        _setRequired("PMT_MIN_");
        IPremint.Terms memory t = script.termsFromEnv("PMT_MIN_", factory);
        assertEq(t.payout, address(0));
        assertEq(t.feeRecipient, feeTo, "the fee is the factory's, not an optional setting");
        assertEq(t.earlyLimit, 0);
        assertEq(t.cap, 0);
        assertEq(t.publicAllotment, 0);
        assertEq(t.maxPerAddress, 0);
        assertEq(t.windowStart, 0);
        assertEq(t.feeBps, 300);
        assertEq(t.royaltyBps, 0);
        assertEq(t.noticeLength, 14 days);

        // Those defaults are a valid uncapped project with the artist as payout.
        (Premint token,) = script.runWith(t, factory, stranger);
        assertEq(token.payout(), artist);
        assertEq(token.earlyLimit(), 0);
    }

    /// @dev Each required setting, left out on its own, stops the script.
    function test_env_everyRequiredSettingIsRequired() public {
        string[10] memory required = [
            "NAME",
            "SYMBOL",
            "ARTIST",
            "EARLY_PRICE",
            "MIN_PUBLIC_PRICE",
            "MIN_COPIES",
            "WINDOW_LENGTH",
            "STREAM_LENGTH",
            "NOTICE_LENGTH",
            "ADVANCE_BPS"
        ];
        for (uint256 skip = 0; skip < required.length; skip++) {
            string memory prefix = string.concat("PMT_REQ", vm.toString(skip), "_");
            _setAll(string.concat("PMT_REQSRC", vm.toString(skip), "_"));
            _setRequiredExcept(prefix, required[skip]);
            vm.expectRevert();
            script.termsFromEnv(prefix, factory);
        }
    }

    function _setRequiredExcept(string memory prefix, string memory skip) internal {
        string[10] memory names = [
            "NAME",
            "SYMBOL",
            "ARTIST",
            "EARLY_PRICE",
            "MIN_PUBLIC_PRICE",
            "MIN_COPIES",
            "WINDOW_LENGTH",
            "STREAM_LENGTH",
            "NOTICE_LENGTH",
            "ADVANCE_BPS"
        ];
        string[10] memory values = [
            "Future Work",
            "FUTURE",
            vm.toString(artist),
            "50000000000000000",
            "100000000000000000",
            "10",
            "604800",
            "31536000",
            "1209600",
            "4000"
        ];
        for (uint256 i = 0; i < names.length; i++) {
            if (keccak256(bytes(names[i])) == keccak256(bytes(skip))) continue;
            _set(prefix, names[i], values[i]);
        }
    }

    /// @dev The bug this guards against: 69536 bps used to deploy as 4000.
    function test_env_oversizedValuesRevertInsteadOfWrapping() public {
        string[2] memory bps = ["ADVANCE_BPS", "ROYALTY_BPS"];
        for (uint256 i = 0; i < bps.length; i++) {
            string memory prefix = string.concat("PMT_BPS", vm.toString(i), "_");
            _setAll(prefix);
            _set(prefix, bps[i], "69536"); // 65536 + 4000
            vm.expectRevert(
                abi.encodeWithSelector(
                    DeployPremint.ValueOutOfRange.selector, string.concat(prefix, bps[i]), 69536, type(uint16).max
                )
            );
            script.termsFromEnv(prefix, factory);

            _set(prefix, bps[i], "65536");
            vm.expectRevert(
                abi.encodeWithSelector(
                    DeployPremint.ValueOutOfRange.selector, string.concat(prefix, bps[i]), 65536, type(uint16).max
                )
            );
            script.termsFromEnv(prefix, factory);
        }

        string[4] memory times = ["WINDOW_START", "WINDOW_LENGTH", "STREAM_LENGTH", "NOTICE_LENGTH"];
        uint256 tooBig = uint256(type(uint64).max) + 1 + 604800; // would wrap to 7 days
        for (uint256 i = 0; i < times.length; i++) {
            string memory prefix = string.concat("PMT_TIME", vm.toString(i), "_");
            _setAll(prefix);
            _set(prefix, times[i], vm.toString(tooBig));
            vm.expectRevert(
                abi.encodeWithSelector(
                    DeployPremint.ValueOutOfRange.selector, string.concat(prefix, times[i]), tooBig, type(uint64).max
                )
            );
            script.termsFromEnv(prefix, factory);
        }
    }

    function test_env_largestValuesThatFitAreKeptExactly() public {
        _setAll("PMT_MAX_");
        _set("PMT_MAX_", "ADVANCE_BPS", "65535");
        _set("PMT_MAX_", "ROYALTY_BPS", "65535");
        _set("PMT_MAX_", "WINDOW_START", "18446744073709551615");
        _set("PMT_MAX_", "WINDOW_LENGTH", "18446744073709551615");
        _set("PMT_MAX_", "STREAM_LENGTH", "18446744073709551615");
        _set("PMT_MAX_", "NOTICE_LENGTH", "18446744073709551615");
        IPremint.Terms memory t = script.termsFromEnv("PMT_MAX_", factory);
        assertEq(t.advanceBps, type(uint16).max);
        assertEq(t.royaltyBps, type(uint16).max);
        assertEq(t.windowStart, type(uint64).max);
        assertEq(t.windowLength, type(uint64).max);
        assertEq(t.streamLength, type(uint64).max);
        assertEq(t.noticeLength, type(uint64).max);

        // Parsing keeps them. The contract then refuses them as terms.
        vm.expectRevert(IPremint.InvalidTerms.selector);
        script.runWith(t, factory, stranger);
    }

    function test_env_malformedValuesRevert() public {
        _setAll("PMT_BAD1_");
        _set("PMT_BAD1_", "ADVANCE_BPS", "forty percent");
        vm.expectRevert();
        script.termsFromEnv("PMT_BAD1_", factory);

        _setAll("PMT_BAD2_");
        _set("PMT_BAD2_", "ARTIST", "not an address");
        vm.expectRevert();
        script.termsFromEnv("PMT_BAD2_", factory);

        _setAll("PMT_BAD3_");
        _set("PMT_BAD3_", "NOTICE_LENGTH", "-1");
        vm.expectRevert();
        script.termsFromEnv("PMT_BAD3_", factory);
    }

    /// @dev Terms the contract rejects stop the script before anything is deployed.
    function test_env_noticeBelowTheFloorStopsTheDeploy() public {
        _setAll("PMT_INV1_");
        _set("PMT_INV1_", "NOTICE_LENGTH", "0");
        IPremint.Terms memory t = script.termsFromEnv("PMT_INV1_", factory);
        vm.expectRevert(IPremint.InvalidTerms.selector);
        script.runWith(t, factory, stranger);
    }

    function test_env_publicFloorBelowEarlyPriceStopsTheDeploy() public {
        IPremint.Terms memory t;
        _setAll("PMT_INV2_");
        _set("PMT_INV2_", "MIN_PUBLIC_PRICE", "49999999999999999");
        t = script.termsFromEnv("PMT_INV2_", factory);
        vm.expectRevert(IPremint.InvalidTerms.selector);
        script.runWith(t, factory, stranger);
    }

    // ── verification against deployed state ─────────────────────────────────

    function _expectMismatch(Premint token, PremintRenderer renderer, IPremint.Terms memory t, string memory name)
        internal
    {
        vm.expectRevert(abi.encodeWithSelector(DeployPremint.DeployedTermMismatch.selector, name));
        script.verifyDeployed(token, renderer, t, factory);
    }

    function test_verify_catchesAnyTermThatDiffers() public {
        IPremint.Terms memory base = _terms(300);
        base.windowStart = 1_900_000_000;
        base.maxPerAddress = 3;
        (Premint token, PremintRenderer renderer) = script.runWith(base, factory, artist);
        script.verifyDeployed(token, renderer, base, factory);

        IPremint.Terms memory t = _copy(base);
        t.name = "Other";
        _expectMismatch(token, renderer, t, "name");
        t = _copy(base);
        t.symbol = "OTHER";
        _expectMismatch(token, renderer, t, "symbol");
        t = _copy(base);
        t.artist = stranger;
        _expectMismatch(token, renderer, t, "artist");
        t = _copy(base);
        t.payout = stranger;
        _expectMismatch(token, renderer, t, "payout");
        t = _copy(base);
        t.feeRecipient = stranger;
        _expectMismatch(token, renderer, t, "feeRecipient");
        t = _copy(base);
        t.earlyPrice += 1;
        _expectMismatch(token, renderer, t, "earlyPrice");
        t = _copy(base);
        t.minPublicPrice += 1;
        _expectMismatch(token, renderer, t, "minPublicPrice");
        t = _copy(base);
        t.minCopies += 1;
        _expectMismatch(token, renderer, t, "minCopies");
        t = _copy(base);
        t.earlyLimit += 1;
        _expectMismatch(token, renderer, t, "earlyLimit");
        t = _copy(base);
        t.cap += 1;
        _expectMismatch(token, renderer, t, "cap");
        t = _copy(base);
        t.publicAllotment += 1;
        _expectMismatch(token, renderer, t, "publicAllotment");
        t = _copy(base);
        t.maxPerAddress += 1;
        _expectMismatch(token, renderer, t, "maxPerAddress");
        t = _copy(base);
        t.windowStart += 1;
        _expectMismatch(token, renderer, t, "scheduledStart");
        t = _copy(base);
        t.windowLength += 1;
        _expectMismatch(token, renderer, t, "windowLength");
        t = _copy(base);
        t.streamLength += 1;
        _expectMismatch(token, renderer, t, "streamLength");
        t = _copy(base);
        t.noticeLength += 1;
        _expectMismatch(token, renderer, t, "noticeLength");
        t = _copy(base);
        t.advanceBps += 1;
        _expectMismatch(token, renderer, t, "advanceBps");
        t = _copy(base);
        t.feeBps += 1;
        _expectMismatch(token, renderer, t, "feeBps");
        t = _copy(base);
        t.royaltyBps += 1;
        _expectMismatch(token, renderer, t, "royaltyBps");
    }

    function test_verify_catchesAWrongRendererOrAnActiveProject() public {
        IPremint.Terms memory t = _terms(300);
        (Premint token, PremintRenderer renderer) = script.runWith(t, factory, artist);

        // A renderer bound to the right token, but not the one that is wired.
        _expectMismatch(token, _renderer(address(token)), t, "renderer");

        // A token that did not come from this factory.
        Premint outsider = _deployInactive(t);
        PremintRenderer outsiderRenderer = _renderer(address(outsider));
        vm.expectRevert(abi.encodeWithSelector(DeployPremint.DeployedTermMismatch.selector, "factory project"));
        script.verifyDeployed(outsider, outsiderRenderer, t, factory);

        // A renderer bound to some other token.
        Premint other = _deployInactive(t);
        PremintRenderer foreign = _renderer(address(other));
        _expectMismatch(token, foreign, t, "renderer token");

        // The script must leave the project inactive.
        vm.prank(artist);
        token.activate();
        _expectMismatch(token, renderer, t, "activated");
    }

    function _copy(IPremint.Terms memory t) internal pure returns (IPremint.Terms memory c) {
        c = abi.decode(abi.encode(t), (IPremint.Terms));
    }

    // ── the factory's own script ────────────────────────────────────────────

    function test_factoryScript_deploysWhatWasAsked() public view {
        assertEq(factory.owner(), factoryOwner);
        assertEq(factory.feeRecipient(), feeTo);
        assertEq(factory.feeBps(), 300);
        assertFalse(factory.paused());
        assertGt(factory.implementation().code.length, 0);
        assertGt(factory.rendererImplementation().code.length, 0);
        assertEq(factory.projectCount(), 0);
    }

    function test_factoryScript_readsItsSettingsFromTheEnvironment() public {
        _set("PMF_OK_", "FACTORY_OWNER", vm.toString(factoryOwner));
        _set("PMF_OK_", "FEE_RECIPIENT", vm.toString(feeTo));
        _set("PMF_OK_", "FEE_BPS", "300");
        DeployPremintFactory.Config memory c = factoryScript.configFromEnv("PMF_OK_");
        assertEq(c.owner, factoryOwner);
        assertEq(c.feeRecipient, feeTo);
        assertEq(c.feeBps, 300);
        PremintFactory made = factoryScript.runWith(c, stranger);
        assertEq(made.owner(), factoryOwner, "the broadcaster does not become the owner");
        assertEq(made.feeBps(), 300);
    }

    /// @dev Owner, fee recipient and fee rate are owner decisions. None has a default.
    function test_factoryScript_everySettingIsRequired() public {
        string[3] memory names = ["FACTORY_OWNER", "FEE_RECIPIENT", "FEE_BPS"];
        string[3] memory values = [vm.toString(factoryOwner), vm.toString(feeTo), "300"];
        for (uint256 skip = 0; skip < names.length; skip++) {
            string memory prefix = string.concat("PMF_REQ", vm.toString(skip), "_");
            for (uint256 i = 0; i < names.length; i++) {
                if (i != skip) _set(prefix, names[i], values[i]);
            }
            vm.expectRevert();
            factoryScript.configFromEnv(prefix);
        }
    }

    function test_factoryScript_oversizedFeeRevertsInsteadOfWrapping() public {
        _set("PMF_BIG_", "FACTORY_OWNER", vm.toString(factoryOwner));
        _set("PMF_BIG_", "FEE_RECIPIENT", vm.toString(feeTo));
        _set("PMF_BIG_", "FEE_BPS", "65836"); // would wrap to 300
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployPremintFactory.ValueOutOfRange.selector, "PMF_BIG_FEE_BPS", 65836, type(uint16).max
            )
        );
        factoryScript.configFromEnv("PMF_BIG_");

        _set("PMF_BIG_", "FEE_BPS", "65535");
        assertEq(
            factoryScript.configFromEnv("PMF_BIG_").feeBps, type(uint16).max, "the largest value that fits is kept"
        );
    }

    function test_factoryScript_feeAboveTheCapStopsTheDeploy() public {
        vm.expectRevert(PremintFactory.InvalidFee.selector);
        factoryScript.runWith(DeployPremintFactory.Config(factoryOwner, feeTo, 1001), stranger);
    }

    function test_factoryScript_verifyCatchesAnySettingThatDiffers() public {
        address impl = factory.implementation();
        address rend = factory.rendererImplementation();
        factoryScript.verifyDeployed(factory, impl, rend, DeployPremintFactory.Config(factoryOwner, feeTo, 300));

        _expectFactoryMismatch(impl, rend, DeployPremintFactory.Config(stranger, feeTo, 300), "owner");
        _expectFactoryMismatch(rend, rend, DeployPremintFactory.Config(factoryOwner, feeTo, 300), "implementation");
        _expectFactoryMismatch(
            impl, impl, DeployPremintFactory.Config(factoryOwner, feeTo, 300), "rendererImplementation"
        );
        _expectFactoryMismatch(impl, rend, DeployPremintFactory.Config(factoryOwner, stranger, 300), "feeRecipient");
        _expectFactoryMismatch(impl, rend, DeployPremintFactory.Config(factoryOwner, feeTo, 301), "feeBps");

        vm.prank(factoryOwner);
        factory.setPaused(true);
        _expectFactoryMismatch(impl, rend, DeployPremintFactory.Config(factoryOwner, feeTo, 300), "paused");
    }

    function _expectFactoryMismatch(
        address impl,
        address rend,
        DeployPremintFactory.Config memory c,
        string memory name
    ) internal {
        vm.expectRevert(abi.encodeWithSelector(DeployPremintFactory.DeployedValueMismatch.selector, name));
        factoryScript.verifyDeployed(factory, impl, rend, c);
    }
}
