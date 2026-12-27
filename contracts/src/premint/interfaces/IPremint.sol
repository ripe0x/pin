// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

/// @title IPremint
/// @notice Types, events and errors for Premint: early copies of a future
///         artwork, funded up front, streamed to the artist, with an exit.
interface IPremint {
    /// @notice Everything fixed at deploy. No term changes afterwards.
    /// @param name ERC721 name.
    /// @param symbol ERC721 symbol.
    /// @param artist Controls art, the public sale, `lastCall` and the payout address.
    /// @param payout Receives the artist's claims and is the royalty receiver. Zero means `artist`.
    /// @param feeRecipient Receives the fee. Required when `feeBps` is nonzero.
    /// @param earlyPrice Wei per early copy. Exact payment only.
    /// @param minPublicPrice Floor for the public sale price.
    /// @param minCopies Early copies needed for the raise to succeed.
    /// @param earlyLimit Max early copies. Zero means uncapped during the window.
    /// @param cap Max live copies. Must be zero in uncapped mode, where it is
    ///        fixed at finalize as early copies sold plus `publicAllotment`.
    /// @param publicAllotment Uncapped mode only: public copies on top of the early ones.
    /// @param maxPerAddress Lifetime primary mints per address across every mint path. Zero means no limit.
    /// @param windowStart When the early mint opens. Zero or a past time means the deploy block.
    /// @param windowLength Seconds the early mint stays open.
    /// @param streamLength Seconds over which the locked part streams to the artist.
    /// @param noticeLength Seconds between `lastCall` and the end of exits. Zero allowed.
    /// @param advanceBps Share of the price the artist can claim at once.
    /// @param feeBps Share of the price booked as a fee on success.
    /// @param royaltyBps EIP2981 rate, fixed.
    struct Terms {
        string name;
        string symbol;
        address artist;
        address payout;
        address feeRecipient;
        uint256 earlyPrice;
        uint256 minPublicPrice;
        uint256 minCopies;
        uint256 earlyLimit;
        uint256 cap;
        uint256 publicAllotment;
        uint256 maxPerAddress;
        uint64 windowStart;
        uint64 windowLength;
        uint64 streamLength;
        uint64 noticeLength;
        uint16 advanceBps;
        uint16 feeBps;
        uint16 royaltyBps;
    }

    /// @notice Lifecycle. See `state()`.
    enum State {
        Pending, // before the window opens
        Open, // early mint is live
        Closed, // window passed or sold out, waiting for `finalize`
        Failed, // minimum missed: full refunds
        Streaming, // funded: exits, remints and claims
        Ended // the stream ran out or the notice after `lastCall` ran out

    }

    event EarlyMinted(address indexed to, uint256 firstId, uint256 quantity);
    event Finalized(bool success, uint256 earlyMinted, uint256 cap, uint64 streamStart, uint64 streamEnd);
    event Refunded(uint256 indexed tokenId, address indexed to, uint256 amount);
    event Exited(uint256 indexed tokenId, address indexed to, uint256 amount);
    event Reminted(uint256 indexed tokenId, address indexed to, uint256 exitValueAtMint);
    event Claimed(address indexed to, uint256 fromEscrow, uint256 fromPublicSale);
    event FeeClaimed(address indexed to, uint256 amount);
    event LastCall(uint64 streamEnd);
    event PublicOpened(uint256 price, uint256 firstPublicId);
    event PublicMinted(address indexed to, uint256 firstId, uint256 quantity);
    event RendererSet(address indexed renderer);
    event ArtFrozen(address indexed renderer);
    event Note(uint256 indexed index, address indexed artist, string text, string mediaURI);
    event PayoutSet(address indexed payout);
    event ArtistTransferStarted(address indexed artist, address indexed pendingArtist);
    event ArtistTransferred(address indexed previousArtist, address indexed artist);

    error InvalidTerms();
    error NotArtist();
    error NotPendingArtist();
    error NotTokenOwner();
    error ZeroAddress();
    error ZeroQuantity();
    error WrongPayment();
    error WindowNotOpen();
    error EarlyLimitReached();
    error WalletLimitReached();
    error AlreadyFinalized();
    error WindowStillOpen();
    error NotFailed();
    error NotFunded();
    error NotEarly();
    error NothingToExit();
    error RemintClosed();
    error NoOpenSpot();
    error NothingToClaim();
    error StreamOver();
    error AlreadyCalled();
    error PublicAlreadyOpen();
    error PublicNotOpen();
    error BelowFloor();
    error CapReached();
    error IsFrozen();
    error NoRenderer();
    error NotArtistOrRenderer();
}
