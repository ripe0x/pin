// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

/// @title IPremintRenderer
/// @notice Metadata renderer for one Premint token. A renderer is deployed
///         for a single token, stores that token's address itself, and reads
///         from it. It never trusts `msg.sender`, so anyone can `eth_call` it.
interface IPremintRenderer {
    function tokenURI(uint256 tokenId) external view returns (string memory);
    function contractURI() external view returns (string memory);
}
