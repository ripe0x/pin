// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Initializable} from "openzeppelin-contracts/contracts/proxy/utils/Initializable.sol";
import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";

import {ITBDRenderer} from "../bench/pin/interfaces/ITBDRenderer.sol";
import {SilverArt} from "./SilverArt.sol";

/// @dev The slice of TBD this renderer reads.
interface ISilverToken {
    function artist() external view returns (address);
    function name() external view returns (string memory);
    function ownerOf(uint256 tokenId) external view returns (address);
    function isEarly(uint256 tokenId) external view returns (bool);
    function notifyMetadataUpdate() external;
}

/// @title TBDRendererSilver
/// @notice Adaptation of PR 449 for this benchmark. While pending, a
///         configured project shows its generated silver card per token. After, every live copy shows
///         the artwork. Name, id and early status are assembled onchain, so
///         copies are numbered without per token files.
///
///         Authority is borrowed from the token: whoever is the token's
///         artist right now can edit, until `lockArtwork`, which removes
///         every setter here for good.
///
///         Two separate locks decide permanence. `lockArtwork` fixes what
///         this renderer returns. The token's `freezeRenderer` fixes that
///         the token keeps using this renderer. Only both together make the
///         output final, and then only as far as the media the URIs point
///         to is itself permanent.
contract TBDRendererSilver is Initializable, ITBDRenderer {
    /// @notice The one token this renderer serves. Set once in `initialize`.
    ISilverToken public token;

    /// @notice Shown on every copy and on the collection.
    string public description;
    /// @notice Image shown before the artwork is set.
    string public pendingImage;
    /// @notice The artwork image. Empty until published.
    string public image;
    /// @notice Optional animation or interactive artwork.
    string public animationUrl;
    /// @notice True once `lockArtwork` has removed every setter here.
    bool public artworkLocked;
    /// @notice When an artwork was first set. Never cleared, so a later
    ///         revision, or a return to pending, cannot erase that it was
    ///         published. Zero until then.
    uint64 public firstPublishedAt;

    SilverArt public immutable art;
    string public credit;
    uint32 public projectSeed;
    bool public configured;
    event CardConfigured(string credit, uint32 projectSeed);

    event ProjectSet(string description, string pendingImage);
    event ArtworkSet(string image, string animationUrl);
    event ArtworkLocked(string image, string animationUrl);

    error NotArtist();
    error ArtworkIsLocked();
    error NotPublished();
    error ZeroToken();

    modifier onlyArtistUnlocked() {
        if (msg.sender != token.artist()) revert NotArtist();
        if (artworkLocked) revert ArtworkIsLocked();
        _;
    }

    /// @dev The implementation itself is never a renderer. Only its clones are.
    constructor(SilverArt art_) {
        require(address(art_).code.length != 0);
        art = art_;
        _disableInitializers();
    }

    /// @notice Bind this renderer to its token. Once only, in the
    ///         transaction that creates the clone.
    function initialize(address token_) external initializer {
        if (token_ == address(0)) revert ZeroToken();
        token = ISilverToken(token_);
    }

    /// @notice Optional, once per project. Unconfigured projects use the stock image.
    /// @dev The byline is independent of artist transfers. Reject invalid project
    ///      strings at setup, so an invalid credit cannot break future lookups.
    function configureCard(string calldata credit_, uint32 seed_) external onlyArtistUnlocked {
        require(!configured && !published() && bytes(credit_).length > 0);
        art.typography().validate(token.name(), credit_);
        credit = credit_;
        projectSeed = seed_;
        configured = true;
        emit CardConfigured(credit_, seed_);
        _notify();
    }

    /// @notice Set what copies show while the artwork is pending.
    function setProject(string calldata description_, string calldata pendingImage_) external onlyArtistUnlocked {
        description = description_;
        pendingImage = pendingImage_;
        emit ProjectSet(description_, pendingImage_);
        _notify();
    }

    /// @notice Set or revise the artwork. Revisions stay possible until
    ///         `lockArtwork`. Both empty shows the project card again, and
    ///         `firstPublishedAt` still records that an artwork was set.
    function setArtwork(string calldata image_, string calldata animationUrl_) external onlyArtistUnlocked {
        image = image_;
        animationUrl = animationUrl_;
        if (firstPublishedAt == 0 && published()) firstPublishedAt = uint64(block.timestamp);
        emit ArtworkSet(image_, animationUrl_);
        _notify();
    }

    /// @notice Remove every setter here for good, fixing the artwork as it
    ///         is now. Needs an artwork: a locked project card helps no one.
    ///         This does not stop the token from switching renderer. That is
    ///         the token's `freezeRenderer`.
    function lockArtwork() external onlyArtistUnlocked {
        if (!published()) revert NotPublished();
        artworkLocked = true;
        emit ArtworkLocked(image, animationUrl);
    }

    /// @notice True while an artwork image or animation is set. This is the
    ///         current display state. See `firstPublishedAt` for history.
    function published() public view returns (bool) {
        return bytes(image).length != 0 || bytes(animationUrl).length != 0;
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        token.ownerOf(tokenId); // reverts for a token that does not exist
        bool isPublished = published();
        string memory title = token.name();
        string memory media;
        if (!isPublished && configured) {
            string memory card = art.svg(LibString.toHexString(projectSeed,4),title,credit,tokenId);
            media = string.concat(_description(), ',"image":"data:image/svg+xml;base64,', Base64.encode(bytes(card)), '"');
        } else {
            media = _media(isPublished);
        }
        string memory json = string.concat(
            '{"name":"',
            LibString.escapeJSON(title),
            " #",
            LibString.toString(tokenId),
            '"',
            media,
            ',"attributes":[{"trait_type":"Edition","value":"',
            token.isEarly(tokenId) ? "Early" : "Public",
            '"},{"trait_type":"Artwork","value":"',
            isPublished ? "Published" : "Pending",
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function contractURI() external view returns (string memory) {
        string memory json =
            string.concat('{"name":"', LibString.escapeJSON(token.name()), '"', _media(published()), "}");
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _description() private view returns (string memory out) {
        if (bytes(description).length != 0) {
            out = string.concat(',"description":"', LibString.escapeJSON(description), '"');
        }
    }

    /// @dev Keep collection metadata and published media unchanged.
    function _media(bool isPublished) internal view returns (string memory out) {
        out = _description();
        string memory img = isPublished ? image : pendingImage;
        if (bytes(img).length != 0) {
            out = string.concat(out, ',"image":"', LibString.escapeJSON(img), '"');
        }
        // A set animation always means published, so no extra check is needed.
        if (bytes(animationUrl).length != 0) {
            out = string.concat(out, ',"animation_url":"', LibString.escapeJSON(animationUrl), '"');
        }
    }

    /// @dev Best effort ERC4906 ping. Reverts in the token (this renderer is
    ///      not the current one) are ignored.
    function _notify() internal {
        try token.notifyMetadataUpdate() {} catch {}
    }
}
