// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

/// @title ITBD
/// @notice Types, events and errors for TBD: early copies of a future
///         artwork, funded up front, streamed to the artist, with an exit.
interface ITBD {
    /// @notice Everything fixed at deploy. No term changes afterwards.
    /// @param name ERC721 name.
    /// @param symbol ERC721 symbol.
    /// @param artist Must call `activate` before anything can be minted, and
    ///        names the payout address there. Controls art, the public sale,
    ///        `complete` and the payout address.
    /// @param feeRecipient Receives the fee. Required when `feeBps` is nonzero.
    /// @param earlyPrice Wei per early copy. Exact payment only.
    /// @param minPublicPrice Floor for the public sale price. At least `earlyPrice`.
    /// @param minCopies Early copies needed for the raise to succeed.
    /// @param earlyLimit Max early copies. Zero means uncapped during the window.
    /// @param cap Max live copies. Must be zero in uncapped mode, where it is
    ///        fixed at finalize as early copies sold plus `publicAllotment`.
    /// @param publicAllotment Uncapped mode only: public copies on top of the early ones.
    /// @param maxPerAddress Lifetime primary mints per receiving address across every mint path. Zero means no limit.
    /// @param windowStart Scheduled start of the early mint. The window opens
    ///        here, or when the artist activates if that is later. Zero means at activation.
    /// @param windowLength Seconds the early mint stays open, counted from the actual start.
    /// @param streamLength Seconds over which the locked part streams to the artist.
    /// @param exitGuarantee Seconds after the stream starts during which exits cannot be
    ///        closed. At least `MIN_EXIT_GUARANTEE`, at most `streamLength`.
    /// @param advanceBps Share of the price the artist can claim at once.
    /// @param feeBps Share of every primary sale booked as a fee: each early copy
    ///        at a successful finalize, each remint, and each public copy as it
    ///        sells. Nothing on a failed raise. At most `MAX_FEE_BPS`.
    /// @param royaltyBps EIP2981 rate, fixed.
    struct Terms {
        string name;
        string symbol;
        address artist;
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
        uint64 exitGuarantee;
        uint16 advanceBps;
        uint16 feeBps;
        uint16 royaltyBps;
    }

    /// @notice Lifecycle. See `state()`.
    enum State {
        Inactive, // deployed, the artist has not activated it
        Pending, // activated, before the window opens
        Open, // early mint is live
        Closed, // window passed or sold out, waiting for `finalize`
        Failed, // minimum missed: full refunds
        Streaming, // funded: exits, remints and claims
        Ended // the stream ran out or the artist called `complete`
    }

    event Activated(address indexed artist, address payout, address renderer, uint64 windowStart, uint64 windowEnd);
    event EarlyMinted(address indexed to, uint256 firstId, uint256 quantity);
    event Finalized(bool success, uint256 earlyMinted, uint256 cap, uint64 streamStart, uint64 streamEnd);
    event Refunded(uint256 indexed tokenId, address indexed to, uint256 amount);
    event Exited(uint256 indexed tokenId, address indexed to, uint256 amount);
    event Reminted(uint256 indexed tokenId, address indexed to, uint256 exitValueAtMint);
    event Claimed(address indexed to, uint256 fromEscrow, uint256 fromPublicSale);
    event FeeClaimed(address indexed to, uint256 amount);
    /// @notice The artist marked the work as done. `streamEnd` is when exits
    ///         ended: `at` if the stream was still running, its own end otherwise.
    event Completed(uint64 at, uint64 streamEnd);
    event PublicOpened(uint256 price, uint256 firstPublicId);
    event PublicPriceSet(uint256 price);
    event PublicMinted(address indexed to, uint256 firstId, uint256 quantity);
    /// @notice A copy worth nothing was destroyed through `burn`. A burn
    ///         that pays emits `Exited` or `Refunded` instead.
    event Burned(uint256 indexed tokenId, address indexed from);
    event RendererSet(address indexed renderer);
    event RendererFrozen(address indexed renderer);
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
    error NotActivated();
    error AlreadyActivated();
    error WindowNotOpen();
    error EarlyLimitReached();
    error WalletLimitReached();
    error AlreadyFinalized();
    error NotFinalized();
    error WindowStillOpen();
    error NotFailed();
    error NotFunded();
    error NotEarly();
    error NothingToExit();
    error RemintClosed();
    error NoOpenSpot();
    error NothingToClaim();
    error AlreadyCompleted();
    error ExitsGuaranteed();
    error PublicAlreadyOpen();
    error PublicNotOpen();
    error BelowFloor();
    error CapReached();
    error RendererIsFrozen();
    error NoRenderer();
    error NotArtistOrRenderer();
}
