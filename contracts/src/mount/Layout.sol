// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Coordinates and point sizes use 100,000 units per SVG pixel.
uint256 constant U = 100000;

struct Line {
    string text;
    uint256 size;
    uint256 x;
    uint256 y;
    int256 rot;
}

// 0 original, 1 grid, 2 stack, 3 sides, 4 paired phrases, 5 bookends.
struct Layout {
    uint256 kind;
    uint256 face;
    uint256 x;
    uint256 y;
    uint256 w;
    uint256 h;
    Line[] lines;
}
