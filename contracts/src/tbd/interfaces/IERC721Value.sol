// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

/// @title IERC721Value
/// @notice Draft ERC-8060: an ERC721 token that carries redeemable native
///         ETH. Interface id `0x88495fe7`. The standard is still a draft, so
///         this pins the revision Shapes implements.
interface IERC721Value {
    /// @notice Native ETH the current owner would receive by burning `tokenId` now.
    /// @dev Reverts for nonexistent token IDs.
    function valueOf(uint256 tokenId) external view returns (uint256);

    /// @notice Destroy `tokenId` and pay its current `valueOf` to its owner.
    /// @dev Only the current owner may burn. An approved operator must first
    ///      take ownership through an ERC721 transfer. A zero value token is
    ///      destroyed with no ETH transfer.
    function burn(uint256 tokenId) external;
}
