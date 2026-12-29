"""Curated mutation run for the TBD contracts.

Each mutant is one targeted edit to contracts/src/tbd or to a deploy
script (a deleted or flipped check, a dropped ledger write, a wrong payee, a
dropped modifier, a range check removed).
For each, the tbd suites run; a mutant must make at least one test fail.
The source file is restored after every mutant, even on error. A mutant that
does not compile is reported apart and does not count as killed.

    cd contracts && python3 -I script/test/mutate-tbd.py . [label-filter] [shard]

`shard` is `i/n`: run only every n-th mutant starting at i, so n copies of
the tree can split the work. Use an empty label-filter with it.

Each mutant meets up to three rounds, cheapest first. Round one compiles and
runs only the one test file most likely to catch it (sparse mode), which
kills almost all of them in a few seconds. A mutant that gets past it meets
every unit suite, and one that gets past those meets the invariant suites.
So no mutant is called a survivor without all three having run.

Results: cache/tbd-mutation-results.json. Exit 1 if any mutant survives.
"""
import subprocess, sys, json, os
D = sys.argv[1]
FILTER = sys.argv[2] if len(sys.argv) > 2 else ""
SHARD_I, SHARD_N = (int(x) for x in sys.argv[3].split("/")) if len(sys.argv) > 3 else (0, 1)
INV = "test/tbd/invariants/*"
UNIT = ["forge", "test", "--match-path", "test/tbd/**", "--no-match-path", INV, "--fail-fast"]
T = "test/tbd/"


def quick(label, f):
    """The one test file most likely to kill this mutant. A wrong guess only costs time."""
    if f == R: return T + "TBDRenderer.t.sol"
    if f == F: return T + "TBDFactory.t.sol"
    if f in (DS, DF): return T + "TBDDeploy.t.sol"
    if "guard" in label: return T + "TBDReentrancy.t.sol"
    if any(w in label for w in ("payer", "recipient", "origin")): return T + "TBDRecipient.t.sol"
    by_prefix = {
        "act": "TBDActivation.t.sol",
        "art": "TBDRenderer.t.sol",
        "burn": "TBDValue.t.sol",
        "price": "TBDPublicPrice.t.sol",
    }
    return T + by_prefix.get(label.split(":")[0], "TBD.t.sol")


def failed_to_compile(out):
    return "Compiler run failed" in out or "Compilation failed" in out


DEEP = ["forge", "test", "--match-path", INV, "--fail-fast"]
S = "src/tbd/"
P, R = S + "TBD.sol", S + "TBDRenderer.sol"
F = S + "TBDFactory.sol"
DS = "script/DeployTBD.s.sol"
DF = "script/DeployTBDFactory.s.sol"
NF = "if (!finalized || failed) revert NotFunded();\n"
M = [
 # constructor
 ("ctor:zero artist allowed", P, "if (t.artist == address(0)) revert ZeroAddress();", ""),
 ("ctor:zero price allowed", P, "t.earlyPrice == 0 || t.minCopies == 0", "t.minCopies == 0"),
 ("ctor:zero minimum allowed", P, "t.earlyPrice == 0 || t.minCopies == 0 ||", "t.earlyPrice == 0 ||"),
 ("ctor:zero window allowed", P, "t.windowLength == 0 || t.streamLength == 0", "t.streamLength == 0"),
 ("ctor:zero stream allowed", P, "t.windowLength == 0 || t.streamLength == 0", "t.windowLength == 0"),
 ("ctor:price bound removed", P, "if (t.earlyPrice > type(uint128).max) revert InvalidTerms();", ""),
 ("ctor:window bound removed", P, "t.windowLength > MAX_LENGTH || t.streamLength > MAX_LENGTH", "t.streamLength > MAX_LENGTH"),
 ("ctor:stream bound removed", P, "t.windowLength > MAX_LENGTH || t.streamLength > MAX_LENGTH", "t.windowLength > MAX_LENGTH"),
 ("ctor:royalty bound removed", P, "if (t.royaltyBps > MAX_ROYALTY_BPS) revert InvalidTerms();", ""),
 ("ctor:royalty bound > -> >=", P, "t.royaltyBps > MAX_ROYALTY_BPS", "t.royaltyBps >= MAX_ROYALTY_BPS"),
 ("ctor:bps sum >= -> >", P, "uint256(t.advanceBps) + uint256(t.feeBps) >= BPS", "uint256(t.advanceBps) + uint256(t.feeBps) > BPS"),
 ("ctor:grace bounds removed", P, "        if (t.exitGrace < MIN_EXIT_GRACE || t.exitGrace > MAX_EXIT_GRACE) revert InvalidTerms();\n", ""),
 ("ctor:grace floor removed", P, "t.exitGrace < MIN_EXIT_GRACE || t.exitGrace > MAX_EXIT_GRACE", "t.exitGrace > MAX_EXIT_GRACE"),
 ("ctor:grace ceiling removed", P, "t.exitGrace < MIN_EXIT_GRACE || t.exitGrace > MAX_EXIT_GRACE", "t.exitGrace < MIN_EXIT_GRACE"),
 ("ctor:grace floor < -> <=", P, "t.exitGrace < MIN_EXIT_GRACE ||", "t.exitGrace <= MIN_EXIT_GRACE ||"),
 ("ctor:grace ceiling > -> >=", P, "|| t.exitGrace > MAX_EXIT_GRACE", "|| t.exitGrace >= MAX_EXIT_GRACE"),
 ("ctor:grace floor lowered", P, "MIN_EXIT_GRACE = 1 days;", "MIN_EXIT_GRACE = 1 days - 1;"),
 ("ctor:grace ceiling raised", P, "MAX_EXIT_GRACE = 30 days;", "MAX_EXIT_GRACE = 30 days + 1;"),
 ("ctor:grace not stored", P, "        exitGrace = t.exitGrace;\n", ""),
 ("ctor:grace stored from the stream length", P, "exitGrace = t.exitGrace;", "exitGrace = t.streamLength;"),
 ("ctor:fee cap removed", P, "if (t.feeBps > MAX_FEE_BPS) revert InvalidTerms();", ""),
 ("ctor:fee cap > -> >=", P, "t.feeBps > MAX_FEE_BPS", "t.feeBps >= MAX_FEE_BPS"),
 ("ctor:fee cap raised", P, "MAX_FEE_BPS = 1_000;", "MAX_FEE_BPS = 1_001;"),
 ("ctor:fee recipient check removed", P, "if (t.feeBps != 0 && t.feeRecipient == address(0)) revert InvalidTerms();", ""),
 ("ctor:uncapped accepts a cap", P, "if (t.cap != 0 || t.publicAllotment > type(uint128).max) revert InvalidTerms();", "if (t.publicAllotment > type(uint128).max) revert InvalidTerms();"),
 ("ctor:allotment bound removed", P, "if (t.cap != 0 || t.publicAllotment > type(uint128).max) revert InvalidTerms();", "if (t.cap != 0) revert InvalidTerms();"),
 ("ctor:allotment bound > -> >=", P, "t.publicAllotment > type(uint128).max", "t.publicAllotment >= type(uint128).max"),
 ("ctor:capped accepts an allotment", P, "if (t.publicAllotment != 0) revert InvalidTerms();", ""),
 ("ctor:minimum above limit allowed", P, "t.minCopies > t.earlyLimit || t.earlyLimit > t.cap", "t.earlyLimit > t.cap"),
 ("ctor:limit above cap allowed", P, "t.minCopies > t.earlyLimit || t.earlyLimit > t.cap", "t.minCopies > t.earlyLimit"),
 ("ctor:limit > cap -> >=", P, "t.earlyLimit > t.cap", "t.earlyLimit >= t.cap"),
 ("ctor:advance rounds up", P, "uint256 advance = (t.earlyPrice * t.advanceBps) / BPS;", "uint256 advance = (t.earlyPrice * t.advanceBps + BPS - 1) / BPS;"),
 ("ctor:fee uses advance bps", P, "uint256 fee = (t.earlyPrice * t.feeBps) / BPS;", "uint256 fee = (t.earlyPrice * t.advanceBps) / BPS;"),
 ("ctor:locked ignores fee", P, "uint256 locked = t.earlyPrice - advance - fee;", "uint256 locked = t.earlyPrice - advance;"),
 ("ctor:public floor check removed", P, "if (t.minPublicPrice < t.earlyPrice) revert InvalidTerms();", ""),
 ("ctor:public floor < -> <=", P, "t.minPublicPrice < t.earlyPrice", "t.minPublicPrice <= t.earlyPrice"),
 ("ctor:start bound removed", P, "if (t.windowStart > block.timestamp + MAX_LENGTH) revert InvalidTerms();", ""),
 ("ctor:start bound > -> >=", P, "t.windowStart > block.timestamp + MAX_LENGTH", "t.windowStart >= block.timestamp + MAX_LENGTH"),
 ("ctor:scheduled start not stored", P, "        scheduledStart = t.windowStart;\n", ""),
 ("ctor:window length not stored", P, "        windowLength = t.windowLength;\n", ""),
 # activation
 ("act:not artist only", P, "function activate(address payout_) external onlyArtist {", "function activate(address payout_) external {"),
 ("act:payout not stored", P, "        payout = to;\n", ""),
 ("act:zero payout stays zero", P, "address to = payout_ == address(0) ? msg.sender : payout_;", "address to = payout_;"),
 ("act:payout argument ignored", P, "address to = payout_ == address(0) ? msg.sender : payout_;", "address to = msg.sender;"),
 ("act:zero payout keeps the old payout", P, "payout_ == address(0) ? msg.sender : payout_", "payout_ == address(0) ? payout : payout_"),
 ("act:payout event dropped", P, "        emit PayoutSet(to);\n", ""),
 ("act:event names the raw argument", P, "emit Activated(msg.sender, to, renderer", "emit Activated(msg.sender, payout_, renderer"),
 ("act:can repeat", P, "if (windowEnd != 0) revert AlreadyActivated();", ""),
 ("act:late activation keeps the stale start", P, "scheduledStart < block.timestamp ? uint64(block.timestamp) : scheduledStart", "scheduledStart"),
 ("act:scheduled start ignored", P, "scheduledStart < block.timestamp ? uint64(block.timestamp) : scheduledStart", "uint64(block.timestamp)"),
 ("act:window start not stored", P, "        windowStart = start;\n", ""),
 ("act:window end off by one", P, "windowEnd = start + windowLength;", "windowEnd = start + windowLength - 1;"),
 ("act:activated view inverted", P, "return windowEnd != 0;", "return windowEnd == 0;"),
 ("act:mint check removed", P, "if (windowEnd == 0) revert NotActivated();\n        if (finalized || block.timestamp", "if (finalized || block.timestamp"),
 ("act:finalize before activation", P, "if (windowEnd == 0) revert NotActivated();\n        if (finalized) revert AlreadyFinalized();", "if (finalized) revert AlreadyFinalized();"),
 ("init:payout placeholder is the creator", P, "        payout = t.artist;\n", "        payout = msg.sender;\n"),
 ("init:payout placeholder dropped", P, "        payout = t.artist;\n", ""),
 ("init:payout event dropped", P, "        emit PayoutSet(t.artist);\n", ""),
 ("ctor:cap not stored", P, "        cap = t.cap;\n", ""),
 # mint
 ("mint:finalized check dropped", P, "if (finalized || block.timestamp < windowStart", "if (block.timestamp < windowStart"),
 ("mint:start < -> <=", P, "block.timestamp < windowStart || block.timestamp > windowEnd", "block.timestamp <= windowStart || block.timestamp > windowEnd"),
 ("mint:end > -> >=", P, "block.timestamp < windowStart || block.timestamp > windowEnd", "block.timestamp < windowStart || block.timestamp >= windowEnd"),
 ("mint:zero quantity allowed", P, "if (quantity == 0) revert ZeroQuantity();\n        uint256 minted", "uint256 minted"),
 ("mint:early limit > -> >=", P, "minted > earlyLimit", "minted >= earlyLimit"),
 ("mint:early limit removed", P, "if (earlyLimit != 0 && minted > earlyLimit) revert EarlyLimitReached();", ""),
 ("mint:payment != -> <", P, "if (msg.value != earlyPrice * quantity)", "if (msg.value < earlyPrice * quantity)"),
 ("mint:payment check removed", P, "if (msg.value != earlyPrice * quantity) revert WrongPayment();", ""),
 ("mint:wallet count dropped", P, "_countMint(to, quantity);\n\n        earlyMinted", "earlyMinted"),
 ("mint:wallet count on the payer", P, "_countMint(to, quantity);\n\n        earlyMinted", "_countMint(msg.sender, quantity);\n\n        earlyMinted"),
 ("mint:copies go to the payer", P, "firstId = _mintBatch(to, quantity);\n        emit EarlyMinted", "firstId = _mintBatch(msg.sender, quantity);\n        emit EarlyMinted"),
 ("mint:event names the payer", P, "emit EarlyMinted(to, firstId, quantity);", "emit EarlyMinted(msg.sender, firstId, quantity);"),
 ("mint:recipient ignored", P, "return _mintEarly(quantity, recipient);", "return _mintEarly(quantity, msg.sender);"),
 ("mint:caller form mints to the origin", P, "return _mintEarly(quantity, msg.sender);", "return _mintEarly(quantity, tx.origin);"),
 ("mint:earlyMinted not advanced", P, "        earlyMinted = minted;\n", ""),
 ("mint:liveEarly not advanced", P, "        liveEarly += quantity;\n", ""),
 ("mint:held not credited", P, "        held += msg.value;\n", ""),
 # finalize
 ("fin:once check removed", P, "if (finalized) revert AlreadyFinalized();", ""),
 ("fin:window <= -> <", P, "if (block.timestamp <= windowEnd && !soldOut) revert WindowStillOpen();", "if (block.timestamp < windowEnd && !soldOut) revert WindowStillOpen();"),
 ("fin:sellout ignored", P, "if (block.timestamp <= windowEnd && !soldOut) revert WindowStillOpen();", "if (block.timestamp <= windowEnd) revert WindowStillOpen();"),
 ("fin:window check removed", P, "if (block.timestamp <= windowEnd && !soldOut) revert WindowStillOpen();", ""),
 ("fin:flag not set", P, "        finalized = true;\n\n        uint256 sold", "        uint256 sold"),
 ("fin:minimum < -> <=", P, "if (sold < minCopies) {", "if (sold <= minCopies) {"),
 ("fin:minimum ignored", P, "if (sold < minCopies) {", "if (false) {"),
 ("fin:failed flag not set", P, "            failed = true;\n", ""),
 ("fin:uncapped cap ignores allotment", P, "cap = sold + publicAllotment;", "cap = sold;"),
 ("fin:uncapped cap never set", P, "if (earlyLimit == 0) cap = sold + publicAllotment;", ""),
 ("fin:fee stays in escrow", P, "        held -= fee;\n", ""),
 ("fin:fee not booked", P, "        feeOwed += fee;\n\n        uint64 start", "\n        uint64 start"),
 ("fin:stream start not set", P, "        streamStart = start;\n", ""),
 ("fin:stream end off by one", P, "streamEnd = start + streamLength;", "streamEnd = start + streamLength + 1;"),
 # failed raise
 ("ref:failed check removed", P, "if (!failed) revert NotFailed();\n        address holder", "address holder"),
 ("ref:owner check removed", P, "if (holder != msg.sender) revert NotTokenOwner();\n        _refund", "_refund"),
 ("ref:batch failed check removed", P, "if (!failed) revert NotFailed();\n        for", "for"),
 ("ref:batch skip removed", P, "if (holder == address(0)) continue;", ""),
 ("ref:pays locked not price", P, "uint256 amount = earlyPrice;", "uint256 amount = lockedPerToken;"),
 ("ref:does not burn", P, "_burn(tokenId);\n        liveEarly -= 1;\n        held -= amount;\n        emit Refunded", "liveEarly -= 1;\n        held -= amount;\n        emit Refunded"),
 ("ref:liveEarly not reduced", P, "liveEarly -= 1;\n        held -= amount;\n        emit Refunded", "held -= amount;\n        emit Refunded"),
 ("ref:held not reduced", P, "held -= amount;\n        emit Refunded", "emit Refunded"),
 ("ref:pays the caller", P, "emit Refunded(tokenId, holder, amount);\n        SafeTransferLib.forceSafeTransferETH(holder, amount);", "emit Refunded(tokenId, holder, amount);\n        SafeTransferLib.forceSafeTransferETH(msg.sender, amount);"),
 ("ref:guard removed", P, "function refund(uint256 tokenId) external nonReentrant {", "function refund(uint256 tokenId) external {"),
 ("ref:batch guard removed", P, "function refundBatch(uint256[] calldata tokenIds) external nonReentrant {", "function refundBatch(uint256[] calldata tokenIds) external {"),
 # exit
 ("exit:funded check removed", P, NF + "        address holder", "address holder"),
 ("exit:failed allowed", P, "if (!finalized || failed) revert NotFunded();\n        address holder", "if (!finalized) revert NotFunded();\n        address holder"),
 ("exit:owner check removed", P, "if (holder != msg.sender) revert NotTokenOwner();\n        if (!_isEarlyId", "if (!_isEarlyId"),
 ("exit:early check removed", P, "if (!_isEarlyId(tokenId)) revert NotEarly();", ""),
 ("exit:zero check removed", P, "if (amount == 0) revert NothingToExit();", ""),
 ("exit:pays full locked", P, "amount = exitValue();\n        if (amount == 0)", "amount = lockedPerToken;\n        if (amount == 0)"),
 ("exit:does not burn", P, "_burn(tokenId);\n        liveEarly -= 1;\n        held -= amount;\n        emit Exited", "liveEarly -= 1;\n        held -= amount;\n        emit Exited"),
 ("exit:liveEarly not reduced", P, "liveEarly -= 1;\n        held -= amount;\n        emit Exited", "held -= amount;\n        emit Exited"),
 ("exit:held not reduced", P, "held -= amount;\n        emit Exited", "emit Exited"),
 ("exit:pays the wrong address", P, "emit Exited(tokenId, holder, amount);\n        SafeTransferLib.forceSafeTransferETH(holder, amount);", "emit Exited(tokenId, holder, amount);\n        SafeTransferLib.forceSafeTransferETH(payout, amount);"),
 ("exit:guard removed", P, "function exit(uint256 tokenId) external nonReentrant returns", "function exit(uint256 tokenId) external returns"),
 # remint
 ("rem:funded check removed", P, NF + "        if (publicOpen || block.timestamp >= streamEnd) revert", "if (publicOpen || block.timestamp >= streamEnd) revert"),
 ("rem:open after public sale", P, "if (publicOpen || block.timestamp >= streamEnd) revert RemintClosed();", "if (block.timestamp >= streamEnd) revert RemintClosed();"),
 ("rem:open after the stream", P, "if (publicOpen || block.timestamp >= streamEnd) revert RemintClosed();", "if (publicOpen) revert RemintClosed();"),
 ("rem:end >= -> >", P, "if (publicOpen || block.timestamp >= streamEnd) revert RemintClosed();", "if (publicOpen || block.timestamp > streamEnd) revert RemintClosed();"),
 ("rem:spot >= -> >", P, "if (liveEarly >= earlyMinted) revert NoOpenSpot();", "if (liveEarly > earlyMinted) revert NoOpenSpot();"),
 ("rem:spot check removed", P, "if (liveEarly >= earlyMinted) revert NoOpenSpot();", ""),
 ("rem:payment check removed", P, "if (msg.value != earlyPrice) revert WrongPayment();", ""),
 ("rem:payment != -> <", P, "if (msg.value != earlyPrice) revert WrongPayment();", "if (msg.value < earlyPrice) revert WrongPayment();"),
 ("rem:wallet count dropped", P, "        _countMint(to, 1);\n", ""),
 ("rem:wallet count on the payer", P, "_countMint(to, 1);", "_countMint(msg.sender, 1);"),
 ("rem:copy goes to the payer", P, "tokenId = _mintBatch(to, 1);", "tokenId = _mintBatch(msg.sender, 1);"),
 ("rem:event names the payer", P, "emit Reminted(tokenId, to, exitValue());", "emit Reminted(tokenId, msg.sender, exitValue());"),
 ("rem:recipient ignored", P, "return _remint(recipient);", "return _remint(msg.sender);"),
 ("rem:caller form mints to the origin", P, "return _remint(msg.sender);", "return _remint(tx.origin);"),
 ("rem:recipient guard removed", P, "function remintTo(address recipient) external payable nonReentrant returns", "function remintTo(address recipient) external payable returns"),
 ("rem:liveEarly not advanced", P, "        liveEarly += 1;\n", ""),
 ("rem:fee not booked", P, "        feeOwed += feePerToken;\n", ""),
 ("rem:fee kept in escrow too", P, "held += msg.value - feePerToken;", "held += msg.value;"),
 ("rem:only locked enters escrow", P, "held += msg.value - feePerToken;", "held += lockedPerToken;"),
 ("rem:guard removed", P, "function remint() external payable nonReentrant returns", "function remint() external payable returns"),
 # claims
 ("claim:zero check removed", P, "if (amount == 0) revert NothingToClaim();\n\n        held -= fromEscrow;", "held -= fromEscrow;"),
 ("claim:held not reduced", P, "        held -= fromEscrow;\n", ""),
 ("claim:public proceeds not zeroed", P, "        publicProceeds = 0;\n", ""),
 ("claim:pays the caller", P, "address to = payout;", "address to = msg.sender;"),
 ("claim:pays the artist not payout", P, "address to = payout;", "address to = artist;"),
 ("claim:guard removed", P, "function claim() external nonReentrant returns", "function claim() external returns"),
 ("fee:zero check removed", P, "if (amount == 0) revert NothingToClaim();\n        feeOwed = 0;", "feeOwed = 0;"),
 ("fee:not zeroed", P, "        feeOwed = 0;\n", ""),
 ("fee:pays the caller", P, "SafeTransferLib.forceSafeTransferETH(feeRecipient, amount);", "SafeTransferLib.forceSafeTransferETH(msg.sender, amount);"),
 ("fee:guard removed", P, "function claimFee() external nonReentrant returns", "function claimFee() external returns"),
 # complete: the artist marks the work as done
 ("comp:not artist only", P, "function complete() external onlyArtist {", "function complete() external {"),
 ("comp:funded check removed", P, NF + "        if (completedAt != 0)", "if (completedAt != 0)"),
 ("comp:once check removed", P, "        if (completedAt != 0) revert AlreadyCompleted();\n", ""),
 ("comp:moment not recorded", P, "        completedAt = uint64(block.timestamp);\n", ""),
 ("comp:stream not ended", P, "        if (end < streamEnd) streamEnd = end;\n", ""),
 ("comp:end always overwritten", P, "if (end < streamEnd) streamEnd = end;", "streamEnd = end;"),
 ("comp:can extend the stream", P, "if (end < streamEnd) streamEnd = end;", "if (end > streamEnd) streamEnd = end;"),
 ("comp:no grace", P, "uint64 end = uint64(block.timestamp) + exitGrace;", "uint64 end = uint64(block.timestamp);"),
 ("comp:end lands a second late", P, "uint64 end = uint64(block.timestamp) + exitGrace;", "uint64 end = uint64(block.timestamp) + exitGrace + 1;"),
 ("comp:end lands a second early", P, "uint64 end = uint64(block.timestamp) + exitGrace;", "uint64 end = uint64(block.timestamp) + exitGrace - 1;"),
 ("comp:grace is the stream length", P, "uint64 end = uint64(block.timestamp) + exitGrace;", "uint64 end = uint64(block.timestamp) + streamLength;"),
 ("comp:event dropped", P, "        emit Completed(uint64(block.timestamp), streamEnd);\n", ""),
 ("comp:event reports the wrong end", P, "emit Completed(uint64(block.timestamp), streamEnd);", "emit Completed(uint64(block.timestamp), uint64(block.timestamp));"),
 ("comp:event reports the grace when the stream ends sooner", P, "emit Completed(uint64(block.timestamp), streamEnd);", "emit Completed(uint64(block.timestamp), end);"),
 # public sale
 ("pub:open not artist only", P, "function openPublic(uint256 price) external onlyArtist {", "function openPublic(uint256 price) external {"),
 ("pub:funded check removed", P, NF + "        if (publicOpen) revert", "if (publicOpen) revert"),
 ("pub:once check removed", P, "if (publicOpen) revert PublicAlreadyOpen();", ""),
 ("pub:floor < -> <=", P, "if (price < minPublicPrice) revert BelowFloor();", "if (price <= minPublicPrice) revert BelowFloor();"),
 ("pub:floor removed", P, "if (price < minPublicPrice) revert BelowFloor();", ""),
 ("pub:flag not set", P, "        publicOpen = true;\n", ""),
 ("pub:price not stored", P, "        publicPrice = price;\n", ""),
 ("pub:first public id off by one", P, "firstPublicId = nextId;", "firstPublicId = nextId + 1;"),
 ("pub:first public id not stored", P, "        firstPublicId = nextId;\n", ""),
 ("pub:mint open check removed", P, "if (!publicOpen) revert PublicNotOpen();\n        if (quantity == 0)", "if (quantity == 0)"),
 ("price:not artist only", P, "function setPublicPrice(uint256 price) external onlyArtist {", "function setPublicPrice(uint256 price) external {"),
 ("price:open check removed", P, "if (!publicOpen) revert PublicNotOpen();\n        _setPublicPrice(price);", "_setPublicPrice(price);"),
 ("price:change not applied", P, "_setPublicPrice(price);\n        emit PublicPriceSet(price);", "emit PublicPriceSet(price);"),
 ("price:event dropped", P, "        emit PublicPriceSet(price);\n", ""),
 ("price:open does not set it", P, "        _setPublicPrice(price);\n        emit PublicOpened", "        emit PublicOpened"),
 ("pub:zero quantity allowed", P, "if (quantity == 0) revert ZeroQuantity();\n        if (liveEarly + livePublic", "if (liveEarly + livePublic"),
 ("pub:cap > -> >=", P, "liveEarly + livePublic + quantity > cap", "liveEarly + livePublic + quantity >= cap"),
 ("pub:cap ignores early copies", P, "liveEarly + livePublic + quantity > cap", "livePublic + quantity > cap"),
 ("pub:cap removed", P, "if (liveEarly + livePublic + quantity > cap) revert CapReached();", ""),
 ("pub:payment check removed", P, "if (msg.value != publicPrice * quantity) revert WrongPayment();", ""),
 ("pub:payment at early price", P, "if (msg.value != publicPrice * quantity) revert WrongPayment();", "if (msg.value != earlyPrice * quantity) revert WrongPayment();"),
 ("pub:wallet count dropped", P, "_countMint(to, quantity);\n\n        livePublic", "livePublic"),
 ("pub:wallet count on the payer", P, "_countMint(to, quantity);\n\n        livePublic", "_countMint(msg.sender, quantity);\n\n        livePublic"),
 ("pub:copies go to the payer", P, "firstId = _mintBatch(to, quantity);\n        emit PublicMinted", "firstId = _mintBatch(msg.sender, quantity);\n        emit PublicMinted"),
 ("pub:event names the payer", P, "emit PublicMinted(to, firstId, quantity);", "emit PublicMinted(msg.sender, firstId, quantity);"),
 ("pub:recipient ignored", P, "return _mintPublic(quantity, recipient);", "return _mintPublic(quantity, msg.sender);"),
 ("pub:caller form mints to the origin", P, "return _mintPublic(quantity, msg.sender);", "return _mintPublic(quantity, tx.origin);"),
 ("pub:recipient guard removed", P, "function mintPublicTo(uint256 quantity, address recipient) external payable nonReentrant returns", "function mintPublicTo(uint256 quantity, address recipient) external payable returns"),
 ("pub:livePublic not advanced", P, "        livePublic += quantity;\n", ""),
 ("pub:proceeds enter the escrow", P, "publicProceeds += msg.value - fee;", "held += msg.value - fee;"),
 ("pub:fee not set at open", P, "        publicFeePerToken = (price * feeBps) / BPS;\n", ""),
 ("pub:fee on the early price", P, "publicFeePerToken = (price * feeBps) / BPS;", "publicFeePerToken = (earlyPrice * feeBps) / BPS;"),
 ("pub:fee rounds up", P, "publicFeePerToken = (price * feeBps) / BPS;", "publicFeePerToken = (price * feeBps + BPS - 1) / BPS;"),
 ("pub:fee uses the advance rate", P, "publicFeePerToken = (price * feeBps) / BPS;", "publicFeePerToken = (price * advanceBps) / BPS;"),
 ("pub:fee not booked", P, "        feeOwed += fee;\n        publicProceeds", "        publicProceeds"),
 ("pub:fee booked but also paid to the artist", P, "publicProceeds += msg.value - fee;", "publicProceeds += msg.value;"),
 ("pub:fee ignores quantity", P, "uint256 fee = publicFeePerToken * quantity;", "uint256 fee = publicFeePerToken;"),
 ("pub:fee is the early fee", P, "uint256 fee = publicFeePerToken * quantity;", "uint256 fee = feePerToken * quantity;"),
 ("pub:guard removed", P, "function mintPublic(uint256 quantity) external payable nonReentrant returns", "function mintPublic(uint256 quantity) external payable returns"),
 # art, notes, roles
 ("art:setRenderer not artist only", P, "function setRenderer(address renderer_) external onlyArtist {", "function setRenderer(address renderer_) external {"),
 ("art:frozen check removed", P, "if (rendererFrozen) revert RendererIsFrozen();\n        renderer = renderer_;", "renderer = renderer_;"),
 ("art:freeze not artist only", P, "function freezeRenderer() external onlyArtist {", "function freezeRenderer() external {"),
 ("art:freeze twice", P, "if (rendererFrozen) revert RendererIsFrozen();\n        // Covers", "// Covers"),
 ("art:freeze without renderer", P, "if (renderer.code.length == 0) revert NoRenderer();", ""),
 ("art:freeze checks the zero address only", P, "if (renderer.code.length == 0) revert NoRenderer();", "if (renderer == address(0)) revert NoRenderer();"),
 ("art:frozen not set", P, "        rendererFrozen = true;\n", ""),
 ("art:notify open to all", P, "if (msg.sender != artist && msg.sender != renderer) revert NotArtistOrRenderer();", ""),
 ("art:notify artist only", P, "msg.sender != artist && msg.sender != renderer", "msg.sender != artist"),
 ("art:notify renderer only", P, "msg.sender != artist && msg.sender != renderer", "msg.sender != renderer"),
 ("art:tokenURI skips existence", P, "_requireOwned(tokenId);\n        address r = renderer;", "address r = renderer;"),
 ("art:tokenURI ignores renderer", P, "if (r != address(0)) return ITBDRenderer(r).tokenURI(tokenId);", ""),
 ("art:contractURI ignores renderer", P, "if (r != address(0)) return ITBDRenderer(r).contractURI();", ""),
 ("art:fallback name not escaped", P, "LibString.escapeJSON(name()),\n            \" #\",", "name(),\n            \" #\","),
 ("art:fallback contract name not escaped", P, "'data:application/json;utf8,{\"name\":\"', LibString.escapeJSON(name()), '\"}'", "'data:application/json;utf8,{\"name\":\"', name(), '\"}'"),
 ("note:not artist only", P, "function note(string calldata text, string calldata mediaURI) external onlyArtist {", "function note(string calldata text, string calldata mediaURI) external {"),
 ("note:count not advanced", P, "        noteCount = index + 1;\n", ""),
 ("note:timestamp not set", P, "        lastNoteAt = uint64(block.timestamp);\n", ""),
 ("role:setPayout not artist only", P, "function setPayout(address payout_) external onlyArtist {", "function setPayout(address payout_) external {"),
 ("role:zero payout allowed", P, "if (payout_ == address(0)) revert ZeroAddress();", ""),
 ("role:payout not stored", P, "        payout = payout_;\n", ""),
 ("role:transfer not artist only", P, "function transferArtist(address newArtist) external onlyArtist {", "function transferArtist(address newArtist) external {"),
 ("role:transfer is one step", P, "        pendingArtist = newArtist;\n", "        artist = newArtist;\n"),
 ("role:accept open to all", P, "if (msg.sender != pendingArtist) revert NotPendingArtist();", ""),
 ("role:accept does not set artist", P, "        artist = msg.sender;\n", ""),
 ("role:pending not cleared", P, "        pendingArtist = address(0);\n", ""),
 ("role:onlyArtist removed", P, "        if (msg.sender != artist) revert NotArtist();\n", ""),
 # views and math
 ("view:inactive state dropped", P, "            if (windowEnd == 0) return State.Inactive;\n", ""),
 ("view:pending < -> <=", P, "if (block.timestamp < windowStart) return State.Pending;", "if (block.timestamp <= windowStart) return State.Pending;"),
 ("view:open <= -> <", P, "if (block.timestamp <= windowEnd && !soldOut) return State.Open;", "if (block.timestamp < windowEnd && !soldOut) return State.Open;"),
 ("view:open ignores sellout", P, "if (block.timestamp <= windowEnd && !soldOut) return State.Open;", "if (block.timestamp <= windowEnd) return State.Open;"),
 ("view:failed state dropped", P, "if (failed) return State.Failed;", ""),
 ("view:ended < -> <=", P, "return block.timestamp < streamEnd ? State.Streaming : State.Ended;", "return block.timestamp <= streamEnd ? State.Streaming : State.Ended;"),
 ("math:exit open at the end second", P, "if (block.timestamp >= streamEnd) return 0;\n        uint256 locked", "if (block.timestamp > streamEnd) return 0;\n        uint256 locked"),
 ("math:exit end check dropped", P, "        if (block.timestamp >= streamEnd) return 0;\n        uint256 locked", "        uint256 locked"),
 ("math:streamed part rounds up", P, "return locked - (locked * (block.timestamp - streamStart)) / streamLength;", "return locked - (locked * (block.timestamp - streamStart) + streamLength - 1) / streamLength;"),
 ("math:stream measured from the window", P, "(locked * (block.timestamp - streamStart)) / streamLength", "(locked * (block.timestamp - windowEnd)) / streamLength"),
 ("math:stream uses the early price", P, "uint256 locked = lockedPerToken;\n        return locked", "uint256 locked = earlyPrice;\n        return locked"),
 ("view:valueOf failed pays locked", P, "if (failed) return earlyPrice;", "if (failed) return lockedPerToken;"),
 ("view:valueOf failed branch dropped", P, "if (failed) return earlyPrice;", ""),
 ("view:valueOf public nonzero", P, "return _isEarlyId(tokenId) ? exitValue() : 0;", "return exitValue();"),
 ("view:valueOf skips existence", P, "_requireOwned(tokenId);\n        if (failed)", "if (failed)"),
 ("view:claimable ignores public", P, "return _escrowClaimable() + publicProceeds;", "return _escrowClaimable();"),
 ("view:isEarly ignores existence", P, "return _ownerOf(tokenId) != address(0) && _isEarlyId(tokenId);", "return _isEarlyId(tokenId);"),
 ("view:openSpots after public sale", P, "if (publicOpen || block.timestamp >= streamEnd) return 0;\n        return earlyMinted", "if (block.timestamp >= streamEnd) return 0;\n        return earlyMinted"),
 ("view:openSpots after the stream", P, "if (publicOpen || block.timestamp >= streamEnd) return 0;\n        return earlyMinted", "if (publicOpen) return 0;\n        return earlyMinted"),
 ("view:openSpots counts sold not open", P, "return earlyMinted - liveEarly;", "return earlyMinted;"),
 ("view:capacity ignores early", P, "return cap - liveEarly - livePublic;", "return cap - livePublic;"),
 ("view:capacity when failed", P, "if (!finalized || failed) return 0;\n        return cap", "if (!finalized) return 0;\n        return cap"),
 ("view:totalSupply ignores public", P, "return liveEarly + livePublic;", "return liveEarly;"),
 ("view:owner is payout", P, "    function owner() external view returns (address) {\n        return artist;", "    function owner() external view returns (address) {\n        return payout;"),
 ("view:royalty to artist", P, "return (payout, (salePrice * royaltyBps) / BPS);", "return (artist, (salePrice * royaltyBps) / BPS);"),
 ("view:royalty uses fee bps", P, "return (payout, (salePrice * royaltyBps) / BPS);", "return (payout, (salePrice * feeBps) / BPS);"),
 ("view:2981 not advertised", P, "return interfaceId == type(IERC2981).interfaceId || interfaceId == type(IERC721Value).interfaceId", "return interfaceId == type(IERC721Value).interfaceId"),
 ("view:8060 not advertised", P, "return interfaceId == type(IERC2981).interfaceId || interfaceId == type(IERC721Value).interfaceId", "return interfaceId == type(IERC2981).interfaceId"),
 ("view:4906 not advertised", P, "|| interfaceId == ERC4906_INTERFACE_ID || super.supportsInterface(interfaceId);", "|| super.supportsInterface(interfaceId);"),
 ("view:721 not advertised", P, "|| interfaceId == ERC4906_INTERFACE_ID || super.supportsInterface(interfaceId);", "|| interfaceId == ERC4906_INTERFACE_ID;"),
 # burn, the draft ERC-8060 path
 ("burn:owner check removed", P, "if (holder != msg.sender) revert NotTokenOwner();\n        if (!finalized) revert NotFinalized();", "if (!finalized) revert NotFinalized();"),
 ("burn:allowed during the raise", P, "        if (!finalized) revert NotFinalized();\n", ""),
 ("burn:failed raise burns for nothing", P, "        if (failed) {\n            _refund(tokenId, holder);\n            return;\n        }\n        bool early", "        bool early"),
 ("burn:failed raise refund pays the payout", P, "            _refund(tokenId, holder);\n            return;\n        }\n        bool early", "            _refund(tokenId, payout);\n            return;\n        }\n        bool early"),
 ("burn:public copy paid like an early one", P, "uint256 amount = early ? exitValue() : 0;", "uint256 amount = exitValue();"),
 ("burn:pays the full locked part", P, "uint256 amount = early ? exitValue() : 0;", "uint256 amount = early ? lockedPerToken : 0;"),
 ("burn:never pays", P, "uint256 amount = early ? exitValue() : 0;", "uint256 amount = 0;"),
 ("burn:paid burn falls through", P, "            _exit(tokenId, holder, amount);\n            return;\n", "            _exit(tokenId, holder, amount);\n"),
 ("burn:zero burn keeps the token", P, "        _burn(tokenId);\n        if (early) liveEarly -= 1;", "        if (early) liveEarly -= 1;"),
 ("burn:zero early burn not counted", P, "        if (early) liveEarly -= 1;\n        else livePublic -= 1;", "        if (!early) livePublic -= 1;"),
 ("burn:zero public burn not counted", P, "        if (early) liveEarly -= 1;\n        else livePublic -= 1;", "        if (early) liveEarly -= 1;"),
 ("burn:zero burn counts swapped", P, "        if (early) liveEarly -= 1;\n        else livePublic -= 1;", "        if (early) livePublic -= 1;\n        else liveEarly -= 1;"),
 ("burn:event dropped", P, "        emit Burned(tokenId, holder);\n", ""),
 ("burn:guard removed", P, "function burn(uint256 tokenId) external nonReentrant {", "function burn(uint256 tokenId) external {"),
 ("ledger:artist can claim holder money", P, "return held - liveEarly * exitValue();", "return held;"),
 ("ledger:artist owed one copy less", P, "return held - liveEarly * exitValue();", "return held - (liveEarly + 1) * exitValue();"),
 ("ledger:claimable after failure", P, "if (!finalized || failed) return 0;\n        return held - liveEarly", "if (!finalized) return 0;\n        return held - liveEarly"),
 ("ledger:claimable before finalize", P, "if (!finalized || failed) return 0;\n        return held - liveEarly", "if (failed) return 0;\n        return held - liveEarly"),
 ("early:id < -> <=", P, "return !publicOpen || tokenId < firstPublicId;", "return !publicOpen || tokenId <= firstPublicId;"),
 ("early:ignores sale state", P, "return !publicOpen || tokenId < firstPublicId;", "return tokenId < firstPublicId;"),
 ("early:always true", P, "return !publicOpen || tokenId < firstPublicId;", "return true;"),
 ("wallet:limit > -> >=", P, "count > maxPerAddress", "count >= maxPerAddress"),
 ("wallet:limit removed", P, "if (maxPerAddress != 0 && count > maxPerAddress) revert WalletLimitReached();", ""),
 ("wallet:count not stored", P, "        mintedBy[account] = count;\n", ""),
 ("ids:nextId advances by one", P, "nextId = firstId + quantity;", "nextId = firstId + 1;"),
 ("ids:start at zero", P, "        nextId = 1;\n", ""),
 # stock renderer
 ("rend:zero token allowed", R, "if (token_ == address(0)) revert ZeroToken();", ""),
 ("rend:artist check removed", R, "if (msg.sender != token.artist()) revert NotArtist();", ""),
 ("rend:lock check removed", R, "        if (artworkLocked) revert ArtworkIsLocked();\n", ""),
 ("rend:lock not set", R, "        artworkLocked = true;\n", ""),
 ("rend:lock without an artwork", R, "        if (!published()) revert NotPublished();\n", ""),
 ("rend:first publication not recorded", R, "if (firstPublishedAt == 0 && published()) firstPublishedAt = uint64(block.timestamp);", ""),
 ("rend:first publication overwritten", R, "if (firstPublishedAt == 0 && published())", "if (published())"),
 ("rend:first publication set while pending", R, "if (firstPublishedAt == 0 && published())", "if (firstPublishedAt == 0)"),
 ("rend:published ignores animation", R, "return bytes(image).length != 0 || bytes(animationUrl).length != 0;", "return bytes(image).length != 0;"),
 ("rend:published ignores image", R, "return bytes(image).length != 0 || bytes(animationUrl).length != 0;", "return bytes(animationUrl).length != 0;"),
 ("rend:existence check dropped", R, "token.ownerOf(tokenId); // reverts for a token that does not exist", ""),
 ("rend:early and public swapped", R, 'token.isEarly(tokenId) ? "Early" : "Public"', 'token.isEarly(tokenId) ? "Public" : "Early"'),
 ("rend:published and pending swapped", R, 'isPublished ? "Published" : "Pending"', 'isPublished ? "Pending" : "Published"'),
 ("rend:image choice flipped", R, "isPublished ? image : pendingImage", "isPublished ? pendingImage : image"),
 ("rend:artwork not stored", R, "        image = image_;\n", ""),
 ("rend:animation not stored", R, "        animationUrl = animationUrl_;\n", ""),
 ("rend:description not stored", R, "        description = description_;\n", ""),
 ("rend:pending image not stored", R, "        pendingImage = pendingImage_;\n", ""),
 ("rend:artwork set does not ping", R, "emit ArtworkSet(image_, animationUrl_);\n        _notify();", "emit ArtworkSet(image_, animationUrl_);"),
 ("rend:project set does not ping", R, "emit ProjectSet(description_, pendingImage_);\n        _notify();", "emit ProjectSet(description_, pendingImage_);"),
 ("rend:ping failure not swallowed", R, "try token.notifyMetadataUpdate() {} catch {}", "token.notifyMetadataUpdate();"),
 ("rend:description not escaped", R, "LibString.escapeJSON(description)", "description"),
 ("rend:image not escaped", R, "LibString.escapeJSON(img)", "img"),
 ("rend:token name not escaped", R, "'{\"name\":\"',\n            LibString.escapeJSON(token.name()),", "'{\"name\":\"',\n            token.name(),"),
 # deploy script
 ("deploy:u16 range check removed", DS, "if (value > type(uint16).max) revert ValueOutOfRange(name, value, type(uint16).max);", ""),
 ("script:payout placeholder not verified", DS, '        _same("payout", token.payout() == t.artist);\n', ""),
 ("deploy:u64 range check removed", DS, "if (value > type(uint64).max) revert ValueOutOfRange(name, value, type(uint64).max);", ""),
 ("deploy:u16 range > -> >=", DS, "if (value > type(uint16).max)", "if (value >= type(uint16).max)"),
 ("deploy:u64 range > -> >=", DS, "if (value > type(uint64).max)", "if (value >= type(uint64).max)"),
 ("deploy:mismatch does not revert", DS, "if (!ok) revert DeployedTermMismatch(name);", ""),
 ("deploy:fee rate not read from the factory", DS, "t.feeBps = factory.feeBps();", "t.feeBps = 0;"),
 ("deploy:fee recipient not read from the factory", DS, "t.feeRecipient = factory.feeRecipient();", "t.feeRecipient = address(0);"),
 ("deploy:exit grace not read from the factory", DS, "t.exitGrace = factory.exitGrace();", "t.exitGrace = 3 days;"),
 ("deploy:exit grace not verified", DS, '        _same("exitGrace", token.exitGrace() == t.exitGrace);\n', ""),
 ("deploy:factory project check removed", DS, '        _same("factory project", factory.isProject(address(token)));\n', ""),
 ("deployF:fee range check removed", DF, "if (bps > type(uint16).max) revert ValueOutOfRange(name, bps, type(uint16).max);", ""),
 ("deployF:fee range > -> >=", DF, "if (bps > type(uint16).max)", "if (bps >= type(uint16).max)"),
 ("deployF:grace range check removed", DF, "if (grace > type(uint64).max) revert ValueOutOfRange(name, grace, type(uint64).max);", ""),
 ("deployF:grace not verified", DF, '        _same("exitGrace", factory.exitGrace() == c.exitGrace);\n', ""),
 ("deployF:grace not passed on", DF, "c.feeRecipient, c.feeBps, c.exitGrace", "c.feeRecipient, c.feeBps, 3 days"),
 ("deployF:mismatch does not revert", DF, "if (!ok) revert DeployedValueMismatch(name);", ""),
 # initializers
 ("init:token implementation not locked", P, "    constructor() {\n        _disableInitializers();\n", "    constructor() {\n"),
 ("init:renderer implementation not locked", R, "    constructor() {\n        _disableInitializers();\n", "    constructor() {\n"),
 ("init:token can be initialized twice", P, "external initializer {\n        __ERC721_init(t.name, t.symbol);\n        __ReentrancyGuard_init();", "external {"),
 ("init:renderer can be initialized twice", R, "function initialize(address token_) external initializer {", "function initialize(address token_) external {"),
 ("init:name and symbol swapped", P, "__ERC721_init(t.name, t.symbol);", "__ERC721_init(t.symbol, t.name);"),
 ("init:starting renderer not set", P, "        renderer = renderer_;\n        emit ArtistTransferred", "        emit ArtistTransferred"),
 ("init:starting renderer event dropped", P, "emit PayoutSet(t.artist);\n        emit RendererSet(renderer_);", "emit PayoutSet(t.artist);"),
 ("init:renderer token not bound", R, "        token = ITBDToken(token_);\n", ""),
 # factory
 ("fac:pause check removed", F, "if (paused) revert FactoryPaused();", ""),
 ("fac:fee echo check removed", F, "if (t.feeRecipient != feeRecipient || t.feeBps != feeBps) revert FeeMismatch(feeRecipient, feeBps);", ""),
 ("fac:fee echo ignores the rate", F, "t.feeRecipient != feeRecipient || t.feeBps != feeBps", "t.feeRecipient != feeRecipient"),
 ("fac:fee echo ignores the recipient", F, "t.feeRecipient != feeRecipient || t.feeBps != feeBps", "t.feeBps != feeBps"),
 ("fac:fee echo || -> &&", F, "t.feeRecipient != feeRecipient || t.feeBps != feeBps", "t.feeRecipient != feeRecipient && t.feeBps != feeBps"),
 ("fac:nonce not bumped", F, "createNonce[msg.sender]++", "createNonce[msg.sender]"),
 ("fac:salt not namespaced by caller", F, "keccak256(abi.encode(msg.sender, createNonce[msg.sender]++))", "keccak256(abi.encode(createNonce[msg.sender]++))"),
 ("fac:implementation not recorded", F, "        implementationOf[project] = implementation_;\n", ""),
 ("fac:project count not bumped", F, "        projectCount += 1;\n", ""),
 ("fac:renderer not initialized", F, "        TBDRenderer(renderer).initialize(project);\n", ""),
 ("fac:renderer bound to itself", F, "TBDRenderer(renderer).initialize(project);", "TBDRenderer(renderer).initialize(renderer);"),
 ("fac:token created with no renderer", F, "TBD(project).initialize(t, renderer);", "TBD(project).initialize(t, address(0));"),
 ("fac:event names the creator as artist", F, "emit ProjectCreated(project, t.artist, msg.sender, renderer, implementation_);", "emit ProjectCreated(project, msg.sender, msg.sender, renderer, implementation_);"),
 ("fac:event dropped", F, "        emit ProjectCreated(project, t.artist, msg.sender, renderer, implementation_);\n", ""),
 ("fac:isProject inverted", F, "return implementationOf[project] != address(0);", "return implementationOf[project] == address(0);"),
 ("fac:predict uses the wrong nonce", F, "keccak256(abi.encode(creator, createNonce[creator]))", "keccak256(abi.encode(creator, createNonce[creator] + 1))"),
 ("fac:predict not namespaced", F, "keccak256(abi.encode(creator, createNonce[creator]))", "keccak256(abi.encode(createNonce[creator]))"),
 ("fac:setImplementation not owner only", F, "function setImplementation(address implementation_) external onlyOwner {", "function setImplementation(address implementation_) external {"),
 ("fac:setRendererImplementation not owner only", F, "function setRendererImplementation(address rendererImplementation_) external onlyOwner {", "function setRendererImplementation(address rendererImplementation_) external {"),
 ("fac:grace echo check removed", F, "        if (t.exitGrace != exitGrace) revert ExitGraceMismatch(exitGrace);\n", ""),
 ("fac:grace echo reports the caller's value", F, "revert ExitGraceMismatch(exitGrace);", "revert ExitGraceMismatch(t.exitGrace);"),
 ("fac:setExitGrace not owner only", F, "function setExitGrace(uint64 exitGrace_) external onlyOwner {", "function setExitGrace(uint64 exitGrace_) external {"),
 ("fac:grace not set in the constructor", F, "        _setFee(feeRecipient_, feeBps_);\n        _setExitGrace(exitGrace_);\n", "        _setFee(feeRecipient_, feeBps_);\n"),
 ("fac:grace bounds removed", F, "        if (exitGrace_ < MIN_EXIT_GRACE || exitGrace_ > MAX_EXIT_GRACE) revert InvalidExitGrace();\n", ""),
 ("fac:grace floor removed", F, "exitGrace_ < MIN_EXIT_GRACE || exitGrace_ > MAX_EXIT_GRACE", "exitGrace_ > MAX_EXIT_GRACE"),
 ("fac:grace ceiling removed", F, "exitGrace_ < MIN_EXIT_GRACE || exitGrace_ > MAX_EXIT_GRACE", "exitGrace_ < MIN_EXIT_GRACE"),
 ("fac:grace floor < -> <=", F, "exitGrace_ < MIN_EXIT_GRACE ||", "exitGrace_ <= MIN_EXIT_GRACE ||"),
 ("fac:grace ceiling > -> >=", F, "|| exitGrace_ > MAX_EXIT_GRACE", "|| exitGrace_ >= MAX_EXIT_GRACE"),
 ("fac:grace floor lowered", F, "MIN_EXIT_GRACE = 1 days;", "MIN_EXIT_GRACE = 1 days - 1;"),
 ("fac:grace ceiling raised", F, "MAX_EXIT_GRACE = 30 days;", "MAX_EXIT_GRACE = 30 days + 1;"),
 ("fac:grace not written", F, "        exitGrace = exitGrace_;\n", ""),
 ("fac:grace event dropped", F, "        emit ExitGraceSet(exitGrace_);\n", ""),
 ("fac:setFee not owner only", F, "function setFee(address feeRecipient_, uint16 feeBps_) external onlyOwner {", "function setFee(address feeRecipient_, uint16 feeBps_) external {"),
 ("fac:setPaused not owner only", F, "function setPaused(bool paused_) external onlyOwner {", "function setPaused(bool paused_) external {"),
 ("fac:implementation code check removed", F, "if (implementation_.code.length == 0) revert NotAContract(implementation_);", ""),
 ("fac:renderer implementation code check removed", F, "if (rendererImplementation_.code.length == 0) revert NotAContract(rendererImplementation_);", ""),
 ("fac:implementation not stored", F, "        implementation = implementation_;\n", ""),
 ("fac:renderer implementation not stored", F, "        rendererImplementation = rendererImplementation_;\n", ""),
 ("fac:implementation event dropped", F, "        emit ImplementationSet(implementation, implementation_);\n", ""),
 ("fac:renderer implementation event dropped", F, "        emit RendererImplementationSet(rendererImplementation, rendererImplementation_);\n", ""),
 ("fac:fee cap removed", F, "if (feeBps_ > MAX_FEE_BPS) revert InvalidFee();", ""),
 ("fac:fee cap > -> >=", F, "if (feeBps_ > MAX_FEE_BPS)", "if (feeBps_ >= MAX_FEE_BPS)"),
 ("fac:fee cap raised", F, "MAX_FEE_BPS = 1_000;", "MAX_FEE_BPS = 1_001;"),
 ("fac:fee recipient check removed", F, "if (feeBps_ != 0 && feeRecipient_ == address(0)) revert InvalidFee();", ""),
 ("fac:fee recipient not stored", F, "        feeRecipient = feeRecipient_;\n", ""),
 ("fac:fee rate not stored", F, "        feeBps = feeBps_;\n", ""),
 ("fac:fee event dropped", F, "        emit FeeSet(feeRecipient_, feeBps_);\n", ""),
 ("fac:pause not stored", F, "        paused = paused_;\n", ""),
 ("fac:pause event dropped", F, "        emit PausedSet(paused_);\n", ""),
]
SPARSE = dict(os.environ, FOUNDRY_SPARSE_MODE="true")
results = []
for index, (label, f, old, new) in enumerate(M):
    if FILTER and FILTER not in label: continue
    if index % SHARD_N != SHARD_I: continue
    path = os.path.join(D, f)
    src = open(path).read()
    n = src.count(old)
    if n != 1:
        results.append((label, f"BAD-PATTERN({n})")); print(f"{label}: BAD PATTERN ({n})", flush=True); continue
    open(path, "w").write(src.replace(old, new))
    try:
        first = ["forge", "test", "--match-path", quick(label, f), "--fail-fast"]
        p = subprocess.run(first, cwd=D, capture_output=True, text=True, timeout=900, env=SPARSE)
        out = p.stdout + p.stderr
        if failed_to_compile(out): verdict = "NO-COMPILE"
        elif p.returncode != 0: verdict = "killed"
        else:
            p = subprocess.run(UNIT, cwd=D, capture_output=True, text=True, timeout=900)
            out = p.stdout + p.stderr
            if failed_to_compile(out): verdict = "NO-COMPILE"
            elif p.returncode != 0: verdict = "killed by another unit suite"
            else:
                p = subprocess.run(DEEP, cwd=D, capture_output=True, text=True, timeout=900)
                verdict = "killed by invariants" if p.returncode != 0 else "SURVIVED"
    finally:
        open(path, "w").write(src)
    results.append((label, verdict)); print(f"{label}: {verdict}", flush=True)
os.makedirs(os.path.join(D, "cache"), exist_ok=True)
json.dump(results, open(os.path.join(D, "cache", "tbd-mutation-results.json"), "w"), indent=1)
k = sum(1 for _, v in results if v.startswith("killed")); print(f"\nkilled {k}/{len(results)}")
sys.exit(0 if k == len(results) else 1)
