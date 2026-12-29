// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {ERC721Upgradeable} from "openzeppelin-contracts-upgradeable/contracts/token/ERC721/ERC721Upgradeable.sol";
import {
    ReentrancyGuardUpgradeable
} from "openzeppelin-contracts-upgradeable/contracts/utils/ReentrancyGuardUpgradeable.sol";
import {IERC165} from "openzeppelin-contracts/contracts/utils/introspection/IERC165.sol";
import {IERC2981} from "openzeppelin-contracts/contracts/interfaces/IERC2981.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {LibString} from "solady/utils/LibString.sol";

import {ITBD} from "./interfaces/ITBD.sol";
import {IERC721Value} from "./interfaces/IERC721Value.sol";
import {ITBDRenderer} from "./interfaces/ITBDRenderer.sol";

/// @title TBD
/// @notice Early copies of an artwork that does not exist yet. If a minimum
///         is met the artist can claim an advance at once and the rest of
///         the money streams to them. Until it has streamed, the holder of
///         an early copy can burn it and take back whatever has not. The
///         same token becomes the finished artwork.
///
///         One contract per project. Every term is written once, in
///         `initialize`, and no function changes a term afterwards. There is
///         no upgrade path and no admin besides the artist. Delivery of the
///         artwork is trust: nothing here can force it.
///
///         The exit is for the wait, not for judging the result. Once the
///         artist says the work is done (`complete`), exits end. A term,
///         `exitGuarantee`, fixes how long exits are certain to stay open
///         whatever the artist does, so that call cannot empty the escrow
///         on day one.
///
///         A project is a minimal proxy clone (EIP-1167) of one shared
///         implementation. The clone's code names that implementation as a
///         constant, so a project's logic can never be swapped, by anyone.
///         A newer implementation only ever reaches projects created after
///         it. OpenZeppelin's upgradeable bases are used for the initializer
///         pattern only.
///
///         Anyone can create a project for an artist, so naming an artist
///         proves nothing. The contract takes no ETH until that artist calls
///         `activate`, which is also what starts the window and where the
///         artist names the address that gets paid.
///
///         Every mint path has a recipient form, so a router, a relayer or
///         another protocol can buy for someone else. The token also follows
///         draft ERC-8060 (`valueOf` and `burn`): a copy is an ERC721 with
///         redeemable ETH behind it.
///
///         Money model (the residual ledger). `held` is the ETH inside the
///         early escrow. Every live early copy has the same exit value at
///         the same moment, so what holders are owed is always
///         `liveEarly * exitValue()`. The artist can claim only what is left
///         above that. Holders are computed first, so no ordering of calls
///         can leave them short, and no rounding dust needs sweeping.
///
/// @dev The stream, threshold, refund and remint behaviour follow
///      FundingWorks v1 by TokenWorks as deployed in ripe's Founding Patron
///      campaign (MIT, github.com/ripe0x/funding-works-ripe). The holder
///      side math is identical. The artist side is rewritten as a residual.
contract TBD is ERC721Upgradeable, ReentrancyGuardUpgradeable, IERC2981, IERC721Value, ITBD {
    uint256 internal constant BPS = 10_000;
    /// @notice Upper bound on `royaltyBps`, matching Surface.
    uint16 public constant MAX_ROYALTY_BPS = 5_000;
    /// @notice Upper bound on the window and stream lengths. Keeps every
    ///         timestamp far inside uint64, so `finalize` can never overflow.
    uint64 public constant MAX_LENGTH = 36_500 days;
    /// @notice Upper bound on `feeBps`. The fee is set by whoever deploys,
    ///         so the contract caps it.
    uint16 public constant MAX_FEE_BPS = 1_000;
    /// @notice Lower bound on `exitGuarantee`. No project can promise its
    ///         early holders less than this much certain exit.
    uint64 public constant MIN_EXIT_GUARANTEE = 7 days;
    /// @dev ERC4906 interface id. The events are declared below.
    bytes4 internal constant ERC4906_INTERFACE_ID = 0x49064906;

    /// @dev ERC4906. Declared here because OpenZeppelin's IERC4906 also
    ///      inherits IERC721, which the ERC721 base already brings in.
    event MetadataUpdate(uint256 _tokenId);
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    // ─────────────────────────────────────────────────────────────────────────
    // Terms. Written once in `initialize`. Nothing else writes them.
    // ─────────────────────────────────────────────────────────────────────────

    uint256 public earlyPrice;
    /// @notice Part of each early price the artist can claim at finalize.
    uint256 public advancePerToken;
    /// @notice Part of each early price booked as the fee, at finalize and
    ///         on every remint.
    uint256 public feePerToken;
    /// @notice Part of each early price that streams, and the most an exit can ever pay.
    uint256 public lockedPerToken;
    uint256 public minPublicPrice;
    uint256 public minCopies;
    /// @notice Max early copies. Zero means uncapped during the window.
    uint256 public earlyLimit;
    uint256 public publicAllotment;
    uint256 public maxPerAddress;
    /// @notice The start the creator asked for. The window opens here, or
    ///         at activation if that comes later.
    uint64 public scheduledStart;
    uint64 public windowLength;
    uint64 public streamLength;
    /// @notice Seconds after the stream starts during which exits cannot be
    ///         closed by anyone. `complete` is refused until it has passed.
    uint64 public exitGuarantee;
    address public feeRecipient;
    uint16 public advanceBps;
    uint16 public feeBps;
    uint16 public royaltyBps;

    // ─────────────────────────────────────────────────────────────────────────
    // Roles
    // ─────────────────────────────────────────────────────────────────────────

    address public artist;
    address public pendingArtist;
    /// @notice Receives the artist's claims. Also the royalty receiver. The
    ///         artist until `activate` names one.
    address public payout;

    // ─────────────────────────────────────────────────────────────────────────
    // Lifecycle
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice When the early mint opens. Zero until the artist activates.
    uint64 public windowStart;
    /// @notice Last second at which `mint` is accepted. Zero until the artist activates.
    uint64 public windowEnd;
    uint64 public streamStart;
    /// @notice Exits and remints stop here. Only `complete` moves it, once, and only earlier.
    uint64 public streamEnd;
    /// @notice When the artist marked the work as done. Zero until then.
    uint64 public completedAt;
    bool public finalized;
    bool public failed;
    bool public publicOpen;
    /// @notice True once the renderer pointer can no longer change. This
    ///         says nothing about what that renderer can still change itself.
    bool public rendererFrozen;
    uint64 public noteCount;
    uint64 public lastNoteAt;
    /// @notice Max live copies. Fixed in `initialize`, or at finalize in uncapped mode.
    uint256 public cap;
    /// @notice Price of a public copy. The artist can change it while the
    ///         public sale is open, never below `minPublicPrice`.
    uint256 public publicPrice;
    /// @notice Part of each public price booked as the fee. Follows
    ///         `publicPrice`, at the same rate as the early fee.
    uint256 public publicFeePerToken;
    /// @notice First id sold by the public sale. Every id below it is an early copy.
    uint256 public firstPublicId;

    // ─────────────────────────────────────────────────────────────────────────
    // Supply
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Next id to mint. Ids start at 1, only go up, and are never reused.
    uint256 public nextId;
    /// @notice Early copies sold during the window. Fixed once finalized.
    uint256 public earlyMinted;
    uint256 public liveEarly;
    uint256 public livePublic;
    /// @notice Lifetime primary mints per receiving address across `mint`,
    ///         `remint`, `mintPublic` and their recipient forms.
    mapping(address => uint256) public mintedBy;

    // ─────────────────────────────────────────────────────────────────────────
    // Money
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice ETH inside the early escrow: owed to early holders, the rest claimable by the artist.
    uint256 public held;
    /// @notice Public sale proceeds waiting for the artist, after the fee.
    ///         Never counted toward holder claims.
    uint256 public publicProceeds;
    /// @notice Fee booked from every primary sale and waiting for `claimFee`.
    uint256 public feeOwed;

    // ─────────────────────────────────────────────────────────────────────────
    // Art
    // ─────────────────────────────────────────────────────────────────────────

    address public renderer;

    modifier onlyArtist() {
        if (msg.sender != artist) revert NotArtist();
        _;
    }

    /// @dev The implementation itself can never be initialized or used as a
    ///      project. Only its clones can.
    constructor() {
        _disableInitializers();
    }

    /// @notice Set every term. Once only, in the transaction that creates
    ///         the clone. `renderer_` is the starting renderer and may be
    ///         zero. The artist can change it until `freezeRenderer`.
    function initialize(Terms calldata t, address renderer_) external initializer {
        __ERC721_init(t.name, t.symbol);
        __ReentrancyGuard_init();
        if (t.artist == address(0)) revert ZeroAddress();
        // A zero stream needs no check of its own: the guarantee below is at
        // least `MIN_EXIT_GUARANTEE` and at most the stream.
        if (t.earlyPrice == 0 || t.minCopies == 0 || t.windowLength == 0) revert InvalidTerms();
        // Bounds that keep the stream math and every timestamp overflow free.
        if (t.earlyPrice > type(uint128).max) revert InvalidTerms();
        if (t.windowLength > MAX_LENGTH || t.streamLength > MAX_LENGTH) revert InvalidTerms();
        if (t.windowStart > block.timestamp + MAX_LENGTH) revert InvalidTerms();
        // The stream is only a commitment if part of it is certain. And a
        // guarantee longer than the stream would promise exits that never exist.
        if (t.exitGuarantee < MIN_EXIT_GUARANTEE || t.exitGuarantee > t.streamLength) revert InvalidTerms();
        // The public sale never undercuts the people who came early.
        if (t.minPublicPrice < t.earlyPrice) revert InvalidTerms();
        if (t.royaltyBps > MAX_ROYALTY_BPS) revert InvalidTerms();
        if (uint256(t.advanceBps) + uint256(t.feeBps) >= BPS) revert InvalidTerms();
        if (t.feeBps > MAX_FEE_BPS) revert InvalidTerms();
        if (t.feeBps != 0 && t.feeRecipient == address(0)) revert InvalidTerms();
        if (t.earlyLimit == 0) {
            // Uncapped window: the cap is fixed at finalize as copies sold
            // plus the allotment, so the allotment is bounded to keep that
            // sum from ever overflowing. A raise that cannot finalize could
            // never refund.
            if (t.cap != 0 || t.publicAllotment > type(uint128).max) revert InvalidTerms();
        } else {
            if (t.publicAllotment != 0) revert InvalidTerms();
            if (t.minCopies > t.earlyLimit || t.earlyLimit > t.cap) revert InvalidTerms();
        }

        uint256 advance = (t.earlyPrice * t.advanceBps) / BPS;
        uint256 fee = (t.earlyPrice * t.feeBps) / BPS;
        // Always positive: advanceBps + feeBps < BPS and both parts round down.
        uint256 locked = t.earlyPrice - advance - fee;

        earlyPrice = t.earlyPrice;
        advancePerToken = advance;
        feePerToken = fee;
        lockedPerToken = locked;
        minPublicPrice = t.minPublicPrice;
        minCopies = t.minCopies;
        earlyLimit = t.earlyLimit;
        publicAllotment = t.publicAllotment;
        maxPerAddress = t.maxPerAddress;
        scheduledStart = t.windowStart;
        windowLength = t.windowLength;
        streamLength = t.streamLength;
        exitGuarantee = t.exitGuarantee;
        advanceBps = t.advanceBps;
        feeBps = t.feeBps;
        royaltyBps = t.royaltyBps;
        feeRecipient = t.feeRecipient;

        cap = t.cap;
        nextId = 1;
        artist = t.artist;
        // A placeholder. Whoever creates the project does not choose where
        // the money goes: the artist does, in `activate`.
        payout = t.artist;
        renderer = renderer_;
        emit ArtistTransferred(address(0), t.artist);
        emit PayoutSet(t.artist);
        emit RendererSet(renderer_);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Activation
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice The artist's consent to these terms and this renderer, and
    ///         the artist's choice of `payout_`, the address that receives
    ///         claims and royalties. Zero means the artist. Once only.
    ///         Nothing can be minted before it. The window opens at the
    ///         scheduled start, or now if that has passed, and always runs
    ///         its full length from there.
    function activate(address payout_) external onlyArtist {
        if (windowEnd != 0) revert AlreadyActivated();
        address to = payout_ == address(0) ? msg.sender : payout_;
        payout = to;
        uint64 start = scheduledStart < block.timestamp ? uint64(block.timestamp) : scheduledStart;
        windowStart = start;
        windowEnd = start + windowLength;
        emit PayoutSet(to);
        emit Activated(msg.sender, to, renderer, start, start + windowLength);
    }

    /// @notice True once the artist has activated the project.
    function activated() public view returns (bool) {
        return windowEnd != 0;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Early mint and finalize
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Mint `quantity` early copies to the caller at the early price.
    ///         Open from `windowStart` through `windowEnd`, until finalized.
    function mint(uint256 quantity) external payable nonReentrant returns (uint256 firstId) {
        return _mintEarly(quantity, msg.sender);
    }

    /// @notice `mint`, with the copies going to `recipient`. The caller
    ///         pays. The wallet limit counts against `recipient`.
    function mintTo(uint256 quantity, address recipient) external payable nonReentrant returns (uint256 firstId) {
        return _mintEarly(quantity, recipient);
    }

    function _mintEarly(uint256 quantity, address to) internal returns (uint256 firstId) {
        if (windowEnd == 0) revert NotActivated();
        if (finalized || block.timestamp < windowStart || block.timestamp > windowEnd) revert WindowNotOpen();
        if (quantity == 0) revert ZeroQuantity();
        uint256 minted = earlyMinted + quantity;
        if (earlyLimit != 0 && minted > earlyLimit) revert EarlyLimitReached();
        if (msg.value != earlyPrice * quantity) revert WrongPayment();
        _countMint(to, quantity);

        earlyMinted = minted;
        liveEarly += quantity;
        held += msg.value;
        firstId = _mintBatch(to, quantity);
        emit EarlyMinted(to, firstId, quantity);
    }

    /// @notice Close the raise. Callable by anyone once the window has
    ///         passed, or at once if a capped early limit sold out. Below
    ///         `minCopies` the raise fails and every copy refunds in full.
    ///         Otherwise the fee is booked and the stream starts now.
    function finalize() external {
        if (windowEnd == 0) revert NotActivated();
        if (finalized) revert AlreadyFinalized();
        bool soldOut = earlyLimit != 0 && earlyMinted == earlyLimit;
        if (block.timestamp <= windowEnd && !soldOut) revert WindowStillOpen();
        finalized = true;

        uint256 sold = earlyMinted;
        if (sold < minCopies) {
            failed = true;
            emit Finalized(false, sold, cap, 0, 0);
            return;
        }
        if (earlyLimit == 0) cap = sold + publicAllotment;

        uint256 fee = feePerToken * sold;
        held -= fee;
        feeOwed += fee;

        uint64 start = uint64(block.timestamp);
        streamStart = start;
        streamEnd = start + streamLength;
        emit Finalized(true, sold, cap, start, start + streamLength);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Failed raise
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice After a failed raise: burn your copy for the full early price.
    function refund(uint256 tokenId) external nonReentrant {
        if (!failed) revert NotFailed();
        address holder = _requireOwned(tokenId);
        if (holder != msg.sender) revert NotTokenOwner();
        _refund(tokenId, holder);
    }

    /// @notice After a failed raise: refund many copies to their current
    ///         owners. Callable by anyone. Ids that no longer exist are skipped.
    function refundBatch(uint256[] calldata tokenIds) external nonReentrant {
        if (!failed) revert NotFailed();
        for (uint256 i = 0; i < tokenIds.length; i++) {
            address holder = _ownerOf(tokenIds[i]);
            if (holder == address(0)) continue;
            _refund(tokenIds[i], holder);
        }
    }

    function _refund(uint256 tokenId, address holder) internal {
        uint256 amount = earlyPrice;
        _burn(tokenId);
        liveEarly -= 1;
        held -= amount;
        emit Refunded(tokenId, holder, amount);
        SafeTransferLib.forceSafeTransferETH(holder, amount);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Exit and remint
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Burn an early copy and receive what has not streamed yet.
    ///         Holder only. Available while streaming, until `streamEnd`.
    function exit(uint256 tokenId) external nonReentrant returns (uint256 amount) {
        if (!finalized || failed) revert NotFunded();
        address holder = _requireOwned(tokenId);
        if (holder != msg.sender) revert NotTokenOwner();
        if (!_isEarlyId(tokenId)) revert NotEarly();
        amount = exitValue();
        if (amount == 0) revert NothingToExit();
        _exit(tokenId, holder, amount);
    }

    /// @inheritdoc IERC721Value
    /// @dev The draft ERC-8060 burn: holder only, pays exactly `valueOf`.
    ///      After a failed raise it is `refund`. While streaming, on an early
    ///      copy, it is `exit`. A copy worth nothing, a public copy or an
    ///      early copy once exits have closed, is destroyed and no ETH moves.
    ///      `exit` stays the strict form that refuses to burn for nothing.
    ///      Until the raise is settled a copy cannot be burned at all: the
    ///      money behind it is not yet the holder's or the artist's.
    function burn(uint256 tokenId) external nonReentrant {
        address holder = _requireOwned(tokenId);
        if (holder != msg.sender) revert NotTokenOwner();
        if (!finalized) revert NotFinalized();
        if (failed) {
            _refund(tokenId, holder);
            return;
        }
        bool early = _isEarlyId(tokenId);
        uint256 amount = early ? exitValue() : 0;
        if (amount != 0) {
            _exit(tokenId, holder, amount);
            return;
        }
        _burn(tokenId);
        if (early) liveEarly -= 1;
        else livePublic -= 1;
        emit Burned(tokenId, holder);
    }

    function _exit(uint256 tokenId, address holder, uint256 amount) internal {
        _burn(tokenId);
        liveEarly -= 1;
        held -= amount;
        emit Exited(tokenId, holder, amount);
        SafeTransferLib.forceSafeTransferETH(holder, amount);
    }

    /// @notice Take an early spot someone exited, at the full early price.
    ///         The new copy has the same exit value as every other early
    ///         copy. The rest of the payment becomes claimable by the artist:
    ///         the advance plus the share that would already have streamed.
    ///         Closes when the public sale opens or when the stream ends,
    ///         which `complete` can bring forward.
    function remint() external payable nonReentrant returns (uint256 tokenId) {
        return _remint(msg.sender);
    }

    /// @notice `remint`, with the copy going to `recipient`. The caller
    ///         pays. The wallet limit counts against `recipient`.
    function remintTo(address recipient) external payable nonReentrant returns (uint256 tokenId) {
        return _remint(recipient);
    }

    function _remint(address to) internal returns (uint256 tokenId) {
        if (!finalized || failed) revert NotFunded();
        if (publicOpen || block.timestamp >= streamEnd) revert RemintClosed();
        if (liveEarly >= earlyMinted) revert NoOpenSpot();
        if (msg.value != earlyPrice) revert WrongPayment();
        _countMint(to, 1);

        liveEarly += 1;
        feeOwed += feePerToken;
        held += msg.value - feePerToken;
        tokenId = _mintBatch(to, 1);
        emit Reminted(tokenId, to, exitValue());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Claims
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Pay the artist everything not owed to holders, plus public
    ///         sale proceeds. Callable by anyone. Funds go only to `payout`.
    function claim() external nonReentrant returns (uint256 amount) {
        uint256 fromEscrow = _escrowClaimable();
        uint256 fromPublic = publicProceeds;
        amount = fromEscrow + fromPublic;
        if (amount == 0) revert NothingToClaim();

        held -= fromEscrow;
        publicProceeds = 0;
        address to = payout;
        emit Claimed(to, fromEscrow, fromPublic);
        SafeTransferLib.safeTransferETH(to, amount);
    }

    /// @notice Pay the booked fee to the fee recipient. Callable by anyone.
    function claimFee() external nonReentrant returns (uint256 amount) {
        amount = feeOwed;
        if (amount == 0) revert NothingToClaim();
        feeOwed = 0;
        emit FeeClaimed(feeRecipient, amount);
        SafeTransferLib.forceSafeTransferETH(feeRecipient, amount);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Artist: money side
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice The artist says the work is done. Once only, and never
    ///         undone. If the stream is still running it ends now: exits
    ///         and remints close and everything left in escrow is the
    ///         artist's. Refused until `exitGuarantee` has passed since the
    ///         stream started, so a holder always has that long to leave.
    ///         It touches no art and no renderer. After the stream has run
    ///         out it only records the moment.
    function complete() external onlyArtist {
        if (!finalized || failed) revert NotFunded();
        if (completedAt != 0) revert AlreadyCompleted();
        if (block.timestamp < uint256(streamStart) + exitGuarantee) revert ExitsGuaranteed();
        completedAt = uint64(block.timestamp);
        if (block.timestamp < streamEnd) streamEnd = uint64(block.timestamp);
        emit Completed(uint64(block.timestamp), streamEnd);
    }

    /// @notice Open the public sale at `price`, at or above the floor.
    ///         Once only. Closes remint. Does not move any escrow. The fee
    ///         on each public copy is the project's fee rate on the price.
    function openPublic(uint256 price) external onlyArtist {
        if (!finalized || failed) revert NotFunded();
        if (publicOpen) revert PublicAlreadyOpen();
        publicOpen = true;
        firstPublicId = nextId;
        _setPublicPrice(price);
        emit PublicOpened(price, nextId);
    }

    /// @notice Change the public price, up or down, never below the floor.
    ///         Only while the public sale is open. A buyer pays the exact
    ///         price or their mint reverts, so a change can never charge
    ///         anyone a price they did not send.
    function setPublicPrice(uint256 price) external onlyArtist {
        if (!publicOpen) revert PublicNotOpen();
        _setPublicPrice(price);
        emit PublicPriceSet(price);
    }

    function _setPublicPrice(uint256 price) internal {
        if (price < minPublicPrice) revert BelowFloor();
        publicPrice = price;
        publicFeePerToken = (price * feeBps) / BPS;
    }

    /// @notice Mint `quantity` public copies to the caller. Public copies
    ///         have no exit. Live supply never exceeds `cap`. The fee is
    ///         booked and the rest waits for the artist.
    function mintPublic(uint256 quantity) external payable nonReentrant returns (uint256 firstId) {
        return _mintPublic(quantity, msg.sender);
    }

    /// @notice `mintPublic`, with the copies going to `recipient`. The
    ///         caller pays. The wallet limit counts against `recipient`.
    function mintPublicTo(uint256 quantity, address recipient) external payable nonReentrant returns (uint256 firstId) {
        return _mintPublic(quantity, recipient);
    }

    function _mintPublic(uint256 quantity, address to) internal returns (uint256 firstId) {
        if (!publicOpen) revert PublicNotOpen();
        if (quantity == 0) revert ZeroQuantity();
        if (liveEarly + livePublic + quantity > cap) revert CapReached();
        if (msg.value != publicPrice * quantity) revert WrongPayment();
        _countMint(to, quantity);

        livePublic += quantity;
        uint256 fee = publicFeePerToken * quantity;
        feeOwed += fee;
        publicProceeds += msg.value - fee;
        firstId = _mintBatch(to, quantity);
        emit PublicMinted(to, firstId, quantity);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Artist: art, notes, roles. None of these move ETH.
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Point the token at a renderer. Available until
    ///         `freezeRenderer`. The zero address falls back to a minimal
    ///         onchain name.
    function setRenderer(address renderer_) external onlyArtist {
        if (rendererFrozen) revert RendererIsFrozen();
        renderer = renderer_;
        emit RendererSet(renderer_);
        emit BatchMetadataUpdate(0, type(uint256).max);
    }

    /// @notice Fix the renderer pointer for good. This freezes which
    ///         contract answers `tokenURI`, nothing more. The artwork is
    ///         permanent only if that renderer can no longer change its own
    ///         output: for the stock renderer, after `lockArtwork`, and only
    ///         as far as the media it points to is itself permanent.
    function freezeRenderer() external onlyArtist {
        if (rendererFrozen) revert RendererIsFrozen();
        // Covers the zero address too: a pointer frozen onto an address with
        // no code would break `tokenURI` forever.
        if (renderer.code.length == 0) revert NoRenderer();
        rendererFrozen = true;
        emit RendererFrozen(renderer);
    }

    /// @notice Tell marketplaces the metadata changed. Emits an event only.
    function notifyMetadataUpdate() external {
        if (msg.sender != artist && msg.sender != renderer) revert NotArtistOrRenderer();
        emit BatchMetadataUpdate(0, type(uint256).max);
    }

    /// @notice Post an update. The text lives in the event. Never required.
    function note(string calldata text, string calldata mediaURI) external onlyArtist {
        uint64 index = noteCount;
        noteCount = index + 1;
        lastNoteAt = uint64(block.timestamp);
        emit Note(index, msg.sender, text, mediaURI);
    }

    function setPayout(address payout_) external onlyArtist {
        if (payout_ == address(0)) revert ZeroAddress();
        payout = payout_;
        emit PayoutSet(payout_);
    }

    /// @notice Start a two step handover of the artist role. Zero cancels.
    function transferArtist(address newArtist) external onlyArtist {
        pendingArtist = newArtist;
        emit ArtistTransferStarted(artist, newArtist);
    }

    function acceptArtist() external {
        if (msg.sender != pendingArtist) revert NotPendingArtist();
        emit ArtistTransferred(artist, msg.sender);
        artist = msg.sender;
        pendingArtist = address(0);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Views
    // ─────────────────────────────────────────────────────────────────────────

    function state() public view returns (State) {
        if (!finalized) {
            if (windowEnd == 0) return State.Inactive;
            if (block.timestamp < windowStart) return State.Pending;
            bool soldOut = earlyLimit != 0 && earlyMinted == earlyLimit;
            if (block.timestamp <= windowEnd && !soldOut) return State.Open;
            return State.Closed;
        }
        if (failed) return State.Failed;
        return block.timestamp < streamEnd ? State.Streaming : State.Ended;
    }

    /// @notice What one early copy pays on `exit` right now. The same for
    ///         every early copy. Never rises. Zero outside the stream.
    function exitValue() public view returns (uint256) {
        // `streamEnd` is zero until a successful finalize, so this one check
        // also covers an unfinalized and a failed raise.
        if (block.timestamp >= streamEnd) return 0;
        uint256 locked = lockedPerToken;
        return locked - (locked * (block.timestamp - streamStart)) / streamLength;
    }

    /// @notice The moment before which exits cannot be closed, whatever the
    ///         artist does. Fixed when the raise is funded. Zero until then
    ///         and after a failed raise.
    function exitsGuaranteedUntil() external view returns (uint256) {
        // `streamEnd` is zero until a successful finalize.
        if (streamEnd == 0) return 0;
        return uint256(streamStart) + exitGuarantee;
    }

    /// @inheritdoc IERC721Value
    /// @dev What `burn` would pay right now: `exitValue()` for an early copy
    ///      while streaming, the full price after a failed raise, zero
    ///      otherwise. Zero during the raise, when `burn` is not available.
    function valueOf(uint256 tokenId) external view returns (uint256) {
        _requireOwned(tokenId);
        if (failed) return earlyPrice;
        return _isEarlyId(tokenId) ? exitValue() : 0;
    }

    /// @notice What `claim` would pay right now.
    function claimable() external view returns (uint256) {
        return _escrowClaimable() + publicProceeds;
    }

    function isEarly(uint256 tokenId) external view returns (bool) {
        return _ownerOf(tokenId) != address(0) && _isEarlyId(tokenId);
    }

    /// @notice Early spots that `remint` can fill right now.
    function openSpots() external view returns (uint256) {
        // `streamEnd` is zero until a successful finalize.
        if (publicOpen || block.timestamp >= streamEnd) return 0;
        return earlyMinted - liveEarly;
    }

    /// @notice Copies the public sale can still mint under the cap.
    function publicCapacity() external view returns (uint256) {
        if (!finalized || failed) return 0;
        return cap - liveEarly - livePublic;
    }

    function totalSupply() external view returns (uint256) {
        return liveEarly + livePublic;
    }

    /// @notice The artist, under the name marketplaces look for.
    function owner() external view returns (address) {
        return artist;
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        address r = renderer;
        if (r != address(0)) return ITBDRenderer(r).tokenURI(tokenId);
        return string.concat(
            'data:application/json;utf8,{"name":"',
            LibString.escapeJSON(name()),
            " #",
            LibString.toString(tokenId),
            '"}'
        );
    }

    function contractURI() external view returns (string memory) {
        address r = renderer;
        if (r != address(0)) return ITBDRenderer(r).contractURI();
        return string.concat('data:application/json;utf8,{"name":"', LibString.escapeJSON(name()), '"}');
    }

    /// @inheritdoc IERC2981
    function royaltyInfo(uint256, uint256 salePrice) external view returns (address, uint256) {
        return (payout, (salePrice * royaltyBps) / BPS);
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721Upgradeable, IERC165) returns (bool) {
        return interfaceId == type(IERC2981).interfaceId || interfaceId == type(IERC721Value).interfaceId
            || interfaceId == ERC4906_INTERFACE_ID || super.supportsInterface(interfaceId);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Internals
    // ─────────────────────────────────────────────────────────────────────────

    /// @dev The residual. Never underflows: every early copy brought at
    ///      least `lockedPerToken` into `held`, `exit` removes exactly the
    ///      current exit value, and the exit value only falls with time.
    function _escrowClaimable() internal view returns (uint256) {
        if (!finalized || failed) return 0;
        return held - liveEarly * exitValue();
    }

    /// @dev Remint closes when the public sale opens, so ids below the
    ///      first public id are exactly the early copies.
    function _isEarlyId(uint256 tokenId) internal view returns (bool) {
        return !publicOpen || tokenId < firstPublicId;
    }

    function _countMint(address account, uint256 quantity) internal {
        uint256 count = mintedBy[account] + quantity;
        if (maxPerAddress != 0 && count > maxPerAddress) revert WalletLimitReached();
        mintedBy[account] = count;
    }

    function _mintBatch(address to, uint256 quantity) internal returns (uint256 firstId) {
        firstId = nextId;
        nextId = firstId + quantity;
        for (uint256 i = 0; i < quantity; i++) {
            _mint(to, firstId + i);
        }
    }
}
