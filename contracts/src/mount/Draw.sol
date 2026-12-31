// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Line, Layout, U} from "./Layout.sol";

/// @dev SVG text retains the reference's local fallback fonts. No external assets.
///      Text must already be valid XML characters: escape() handles element content.
library Draw {
    string private constant SANS = ' font-family="Arial,Liberation Sans,Helvetica,sans-serif"';
    string private constant SERIF = ' font-family="Times New Roman,Liberation Serif,Times,serif"';

    // Upper bound for any XML text replacement is five bytes per input byte.
    function escape(string memory text) internal pure returns (string memory out) {
        assembly ("memory-safe") {
            let src := add(text, 32)
            let end := add(src, mload(text))
            out := mload(0x40)
            let start := add(out, 32)
            let dst := start
            for {} lt(src, end) {
                src := add(src, 1)
            } {
                let c := byte(0, mload(src))
                switch c
                case 38 {
                    mstore(dst, "&amp;")
                    dst := add(dst, 5)
                }
                case 60 {
                    mstore(dst, "&lt;")
                    dst := add(dst, 4)
                }
                case 62 {
                    mstore(dst, "&gt;")
                    dst := add(dst, 4)
                }
                default {
                    mstore8(dst, c)
                    dst := add(dst, 1)
                }
            }
            mstore(out, sub(dst, start))
            mstore(0x40, and(add(dst, 31), not(31)))
        }
    }

    function _mount(Layout memory p) internal pure returns (string memory) {
        uint256 d = p.w < p.h ? p.w : p.h;
        uint256 leg = (d * (p.kind == 0 ? 170 : 175) + 500) / 1000;
        if (p.kind == 0 && leg < 24 * U) leg = 24 * U;
        string memory a = _px(p.x);
        string memory b = _px(p.x + p.w);
        string memory top = _px(p.y);
        string memory bottom = _px(p.y + p.h);
        string memory l = _px(leg);
        string memory innerTop = _px(p.y + leg);
        string memory innerBottom = _px(p.y + p.h - leg);
        return string.concat(
            '<path id="mount" data-box="',
            a,
            " ",
            top,
            " ",
            _px(p.w),
            " ",
            _px(p.h),
            '" d="',
            "M",
            a,
            " ",
            top,
            "h",
            l,
            "L",
            a,
            " ",
            innerTop,
            "Z",
            "M",
            b,
            " ",
            top,
            "h-",
            l,
            "L",
            b,
            " ",
            innerTop,
            "Z",
            "M",
            a,
            " ",
            bottom,
            "h",
            l,
            "L",
            a,
            " ",
            innerBottom,
            "Z",
            "M",
            b,
            " ",
            bottom,
            "h-",
            l,
            "L",
            b,
            " ",
            innerBottom,
            'Z"/>'
        );
    }

    // Inherited attributes save a full copy of the font definition per repeated line.
    function _style(uint256 face, uint256 size) private pure returns (string memory) {
        uint256 track = face == 0 ? 31 : face == 1 ? 52 : 43;
        return string.concat(' font-size="', _px(size), '" letter-spacing="-', _px((size * track + 500) / 1000), '"');
    }

    function _type(uint256 face, Line[] memory lines) internal pure returns (string memory) {
        string memory weight = face == 1 ? ' font-weight="bold"' : face == 3 ? ' font-style="italic"' : "";
        uint256 base = lines[0].size;
        string[] memory chunks = new string[](lines.length);
        bytes32 prev;
        string memory safe;
        for (uint256 i; i < lines.length; ++i) {
            Line memory ln = lines[i];
            bytes32 key = keccak256(bytes(ln.text));
            if (i == 0 || key != prev) {
                safe = escape(ln.text);
                prev = key;
            }
            string memory pos = ln.rot == 0
                ? string.concat(' x="', _px(ln.x), '" y="', _px(ln.y), '"')
                : string.concat(
                    ' transform="translate(', _px(ln.x), " ", _px(ln.y), ln.rot < 0 ? ') rotate(-90)"' : ') rotate(90)"'
                );
            chunks[i] = string.concat("<text", pos, ln.size == base ? "" : _style(face, ln.size), ">", safe, "</text>");
        }
        return
            string.concat(
                '<g id="type"', face == 1 ? SANS : SERIF, weight, _style(face, base), ">", _join(chunks), "</g>"
            );
    }

    function _author(string[] memory lines, uint256 size, uint256 step, uint256 extra)
        internal
        pure
        returns (string memory)
    {
        string memory out = string.concat("<g", SANS, _style(0, size), ">");
        for (uint256 i; i < lines.length; ++i) {
            out = string.concat(
                out, '<text x="24" y="', _px(492 * U - extra + i * step), '">', escape(lines[i]), "</text>"
            );
        }
        return string.concat(out, "</g>");
    }

    // Avoid quadratic string concatenation when the frame contains dozens of words.
    function _join(string[] memory chunks) internal pure returns (string memory out) {
        assembly ("memory-safe") {
            out := mload(0x40)
            let ptr := add(out, 32)
            let i := add(chunks, 32)
            let end := add(i, mul(32, mload(chunks)))
            for {} lt(i, end) {
                i := add(i, 32)
            } {
                let item := mload(i)
                let len := mload(item)
                mcopy(ptr, add(item, 32), len)
                ptr := add(ptr, len)
            }
            mstore(out, sub(ptr, add(out, 32)))
            mstore(0x40, and(add(ptr, 31), not(31)))
        }
    }

    function _px(uint256 n) internal pure returns (string memory) {
        return _digits(n, 5);
    }

    // Integer or fixed point. A uint256 uses at most 78 digits plus one decimal point.
    function _digits(uint256 n, uint256 places) internal pure returns (string memory out) {
        assembly ("memory-safe") {
            for {} and(gt(places, 0), iszero(mod(n, 10))) {} {
                n := div(n, 10)
                places := sub(places, 1)
            }
            let end := add(mload(0x40), 128)
            let ptr := end
            for {} gt(places, 0) {} {
                ptr := sub(ptr, 1)
                mstore8(ptr, add(48, mod(n, 10)))
                n := div(n, 10)
                places := sub(places, 1)
            }
            if lt(ptr, end) {
                ptr := sub(ptr, 1)
                mstore8(ptr, 46)
            }
            for {} 1 {} {
                ptr := sub(ptr, 1)
                mstore8(ptr, add(48, mod(n, 10)))
                n := div(n, 10)
                if iszero(n) {
                    break
                }
            }
            out := sub(ptr, 32)
            mstore(out, sub(end, ptr))
            mstore(0x40, end)
        }
    }
}
