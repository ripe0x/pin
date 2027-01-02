// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {LibString} from "solady/utils/LibString.sol";

import {Outline} from "../../src/mount/Outline.sol";
import {Plain} from "../../src/mount/Plain.sol";
import {Repeat} from "../../src/mount/Repeat.sol";

/// @dev The real glyph bank and engines, deployed from the committed pages.
contract OutlineTest is Test {
    Outline internal engine;
    address[] internal bank;

    function setUp() public {
        string[] memory pages = vm.parseJsonStringArray(vm.readFile("mount/outlines/pages.json"), "$");
        bytes memory code = vm.getCode("Outline.sol:GlyphPage");
        for (uint256 i; i < pages.length; ++i) {
            bank.push(_create(bytes.concat(code, abi.encode(vm.parseBytes(string.concat("0x", pages[i]))))));
        }
        address plain = _create(vm.getCode("Plain.sol:Plain"));
        address repeat = _create(vm.getCode("Repeat.sol:Repeat"));
        engine = Outline(_create(bytes.concat(vm.getCode("Outline.sol:Outline"), abi.encode(plain, repeat, bank))));
    }

    function _create(bytes memory code) internal returns (address deployed) {
        assembly ("memory-safe") {
            deployed := create(0, add(code, 32), mload(code))
        }
        require(deployed.code.length != 0);
    }

    function test_glyphPagesAreTheVerifiedBank() public view {
        address[] memory pages = engine.glyphPages();
        assertEq(pages.length, 10);
        bytes32[] memory hashes = new bytes32[](pages.length);
        for (uint256 i; i < pages.length; ++i) {
            assertEq(pages[i], bank[i]);
            hashes[i] = pages[i].codehash;
        }
        assertEq(keccak256(abi.encodePacked(hashes)), engine.BANK());
    }

    /// The glyph read returns the same contour the rendered cover defines.
    function test_glyphMatchesTheRenderedDefinition() public view {
        string memory svg = engine.svg("Intervals", "ripe", 32, 3);
        uint256 found;
        for (uint256 face; face < 4; ++face) {
            for (uint256 i; i < 9; ++i) {
                uint256 cp = uint8(bytes("Intervals")[i]);
                string memory id = LibString.toString(face * 256 + cp);
                if (!LibString.contains(svg, string.concat('<path id="p', id, '" d="'))) continue;
                (uint256 advance, string memory path,) = engine.glyph(face, cp);
                assertGt(advance, 0);
                assertTrue(LibString.contains(svg, string.concat('<path id="p', id, '" d="', path, '"/>')));
                ++found;
            }
        }
        assertGt(found, 0);
    }

    function test_spaceHasAdvanceAndNoPath() public view {
        (uint256 advance, string memory path, bytes memory kerning) = engine.glyph(0, 32);
        assertGt(advance, 0);
        assertEq(bytes(path).length, 0);
        assertEq(kerning.length % 3, 0);
    }

    function test_kerningRecordsNameTheNextSlot() public view {
        (,, bytes memory kerning) = engine.glyph(0, uint8(bytes1("A")));
        assertEq(kerning.length % 3, 0);
        int256 av;
        for (uint256 i; i < kerning.length; i += 3) {
            if (uint8(kerning[i]) == uint8(bytes1("V"))) {
                av = int16(uint16(bytes2(abi.encodePacked(kerning[i + 1], kerning[i + 2]))));
            }
        }
        assertLt(av, 0);
    }

    function test_slotsAndExtraPunctuation() public view {
        assertEq(engine.slot(65), 65);
        assertEq(engine.slot(233), 233);
        assertEq(engine.slot(8217), 129);
        assertEq(engine.slot(8226), 137);
        assertEq(engine.slot(127), 256);
        assertEq(engine.slot(173), 256);
        assertEq(engine.slot(0x263A), 256);
        (uint256 advance, string memory path,) = engine.glyph(3, 8217);
        assertGt(advance, 0);
        assertGt(bytes(path).length, 0);
        (advance,,) = engine.glyph(4, uint8(bytes1("7")));
        assertGt(advance, 0);
    }

    function test_unsupportedGlyphsRevert() public {
        vm.expectRevert(abi.encodeWithSelector(Outline.UnsupportedGlyph.selector, 0x263A));
        engine.glyph(0, 0x263A);
        vm.expectRevert(abi.encodeWithSelector(Outline.UnsupportedGlyph.selector, 65));
        engine.glyph(5, 65);
        // Mono holds only digits and the number sign.
        vm.expectRevert(abi.encodeWithSelector(Outline.UnsupportedGlyph.selector, 65));
        engine.glyph(4, 65);
        vm.expectRevert(abi.encodeWithSelector(Outline.UnsupportedGlyph.selector, 7));
        engine.glyph(0, 7);
    }

    /// Digests shared with apps/web/src/components/tbd/token-preview.test.ts.
    function test_coversStillMatchTheGalleryFixtures() public view {
        _fixture("Intervals", "ripe", 3, 32, 0xd3876bf8e4e0e47712d28156ac7575d8e566b77b4d4215245b956e09f465c7a6);
        _fixture("Air", "the department of light", 44, 7, 0x4557989a60f3a4dec391f2b369af4a4769945f8777928c5c4bd3c89a51bce017);
        _fixture("Afterimage", "ripe", 17, 30, 0xa44db37af851236ca060e55745a013fa166f4ec07d3ab8353b060d2fe20d4df6);
        _fixture("Soft Focus", "luca.eth", 7, 225, 0x521e9f1e5831201f63c0c8625d35e1c3227626f3f944a7bf88ac2bad5d82a355);
        _fixture("Public Record", "facsimile", 24, 10, 0x6e9026ebc6f56be0ba0d9cad77afb472d5de631b1dfe7624a7a7be0241d91260);
        _fixture("A Short History of Everything That Never Happened", unicode"Margaret Liu & Francesca D’Amico", 28, 12, 0xc71481c1dc93eb84699729500ba25ba05b4035f426bb5bf420c61efc5576350a);
        _fixture("The Shape of an Absence", "northwindow", 9, 7, 0x36b9f8e480ac41e3f71e2da00be0d366a4e4457e11ec2facc37cf13a8778b2ad);
        _fixture("Blue Hour", "Mayumi Ito", 112, 87, 0xe8be4f8c5f2ff73344595f47ae172cb6ff19943ef1192ca8d1422d286d880088);
        _fixture("Untitled (Proof No. 4)", unicode"Andrés Villalba", 4, 75, 0x166a609a784cc444e9e72bbfa429532b461a4097d43b6d17dbaae701f15cef67);
        _fixture("1982", "Paul Okafor", 52, 8, 0x435b05c7e26152eff97b84d7086818270e6aa1c7527edd8abb2c56783d86ce3e);
        _fixture("The View From the Last Seat on the Train Home", "jules.eth", 58, 51, 0x833675defc22cbaf0851d7cd0688e38ae8693b2b2e69ef5dc31b188185bc4209);
        _fixture("Still Life", "Emma Cho & Santiago Ortega", 15, 4, 0x040743f4bea8e4ca7f2136735cfcb57328622ec225af64ee07d578e32924100c);
        _fixture("A Recording of Every Train That Passed the House on the Night You Were Born", "Alejandra Sosa & Maxine Fields", 87, 147, 0x513b997c8905c1d9c2dcda96525c672a051891ade1011ab7f4d9b5283832c2d1);
        _fixture(unicode"32° North", unicode"Inés & Lou", 12, 68, 0x2f6be2238ade70161a08308e13ba4a531b9e353bdc4f8a2c8aba83a151157fb8);
        _fixture("Dot", "Jo Park", 52, 1, 0xb10d9f6e7c0307f85b81a0d96f76e0836148e8732e3d09a17e65a34ec78d7a90);
        _fixture("Watermark", "openoffice", 5, 93, 0x5985165da85476dfa2cda703cc2a707ecd94e7f30d18f496d014b4b3f127c1de);
        _fixture("A Catalogue of All the Shades of Blue That Appeared on a Screen Between Midnight and Sunrise in 2006", "The Society for the Study of Color and the Preservation of Moving Images", 30, 1, 0x2a1e076799a7d399ad98b8667eaf1d55e7d5bf8019b180c218fe5b165385a6da);
        _fixture("spare key", "A. Rose", 77, 32, 0x965fd8709d5a789c44c1408d8128a1f4db50966e5b00dc447f0a86f3abd9682a);
        _fixture("Monument, 1:1", "Stone & Air", 125, 102, 0xd4c1041661f2d696d0e7324313d869338d362e54a6ea642ab125d5ec55be3bd1);
        _fixture("Fugue", "Daniel Wei & Florian Atwood", 467, 99, 0x157285de5e3af928141d9fdf46f0408add8169180ab6197ad8d320538ac1230d);
        _fixture("Blind Carbon Copy", "ctrl.p", 2, 4, 0x2119c419b8ecc39b447a7572beb1a15638d75e5339c192ce210a1f6a126db24c);
        _fixture("Double Take", "Julie Rhodes", 14, 120, 0xff4c7e774b3942acb9aefb848db458ec00bfd18282ce3a906af4f67fe065c2ec);
        _fixture("X", "ripe", 8, 10, 0x4486f99947276f587dfc203920d37c48bd80fe4af1052f242110c511dc1c0326);
        _fixture("What We Kept When We Left", unicode"María José Rivera & Leo Kim", 19, 59, 0x749da0c73d41110f2dcd5df2dc044863969ee614316871d74bea03d52e675013);
        _fixture(unicode"東京の夜", "ripe", 1, 7, 0xbf35954f97a9b2bddd3bea2354d8a303cdef2e8bc717b93569ce9d9ff4b25106);
        _fixture("Intervals", unicode"Łukasz", 1, 7, 0x2a962440c8dd0f524d3c1b0f09df8060b32adfa9991f1833321b887a7d002b28);
        _fixture(unicode"Sun ☀ & <Moon>", unicode"Māris", 1, 7, 0xcc8251315444ed789defc8a16c05d7f35cac54290913cccac6826478b4ada5af);
        _fixture("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", unicode"東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京東京", 1, 7, 0x9f4086d6887637bae4faf16e82629042fb9a0fa28b16df0fdbcb3da7fc2f25c7);
    }

    function _fixture(string memory title, string memory artist, uint256 id, uint32 seed, bytes32 digest)
        internal
        view
    {
        assertEq(sha256(bytes(engine.svg(title, artist, seed, id))), digest, title);
    }
}
