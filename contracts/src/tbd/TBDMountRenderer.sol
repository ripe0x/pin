// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Base64} from "solady/utils/Base64.sol";

import {TBDRenderer} from "./TBDRenderer.sol";

interface IMount {
    error InvalidCaption();

    function svg(string calldata title, string calldata artist, uint32 seed, uint256 id)
        external
        view
        returns (string memory);

    function coverage(string calldata title, string calldata artist)
        external
        pure
        returns (bool titleOutlined, bool artistOutlined);
}

interface IMountProject {
    function nextId() external view returns (uint256);
}

/// @notice Factory-compatible renderer. Only the pending image is generated.
/// @dev The shared generator lives in implementation bytecode, so every clone
///      uses the same layout code and glyph bank. No per-copy writes.
contract TBDMountRenderer is TBDRenderer {
    IMount public immutable mount;
    string public credit;
    uint32 private seed;
    bool public configured;

    event MountSet(string credit, uint32 seed);

    error MissingMount();
    error AlreadyMinted();

    constructor(IMount mount_) {
        if (address(mount_).code.length == 0) revert MissingMount();
        mount = mount_;
    }

    /// @notice Until the artist chooses a layout, each project has a stable
    ///         default derived from the token address. Zero is a valid choice.
    function mountSeed() public view returns (uint32) {
        return configured ? seed : uint32(uint160(address(token)));
    }

    /// @notice Configure a new edition in one wallet confirmation. A stored
    /// pending URL would override the generator, so always clear it here.
    function setEdition(string calldata description_, string calldata credit_, uint32 seed_)
        external
        onlyArtistUnlocked
    {
        description = description_;
        pendingImage = "";
        emit ProjectSet(description_, "");
        _setMount(credit_, seed_);
    }

    /// @notice Commit a previewed seed and optional display credit. The first
    ///         mint closes this setter permanently, including after a refund.
    ///         This has no effect on the normal project and artwork setters.
    function setMount(string calldata credit_, uint32 seed_)
        external
        onlyArtistUnlocked
        returns (bool titleOutlined, bool artistOutlined)
    {
        return _setMount(credit_, seed_);
    }

    function _setMount(string calldata credit_, uint32 seed_) private returns (bool titleOutlined, bool artistOutlined) {
        if (IMountProject(address(token)).nextId() != 1) revert AlreadyMinted();
        (titleOutlined, artistOutlined) = mount.coverage(token.name(), credit_);
        credit = credit_;
        seed = seed_;
        configured = true;
        emit MountSet(credit_, seed_);
        _notify();
    }

    /// @dev Base64 contains no JSON control characters. Skip a second walk
    ///      over the whole image. Custom URLs are still escaped in the base.
    function _generatedImage(uint256 tokenId) internal view override returns (string memory) {
        try mount.svg(token.name(), credit, mountSeed(), tokenId) returns (string memory svg) {
            return string.concat(',"image":"data:image/svg+xml;base64,', Base64.encode(bytes(svg)), '"');
        } catch (bytes memory reason) {
            // The token accepts names outside the mount's authoring limits.
            // Preserve stock metadata in that case. Never silently drop the
            // image because of low call gas or an unexpected renderer error.
            if (reason.length == 4 && bytes4(reason) == IMount.InvalidCaption.selector) return "";
            assembly ("memory-safe") {
                revert(add(reason, 32), mload(reason))
            }
        }
    }
}
