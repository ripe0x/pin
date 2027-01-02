// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Plain} from "./Plain.sol";
import {Repeat} from "./Repeat.sol";
import {Text} from "./Text.sol";
import {Draw} from "./Draw.sol";
import {Layout, Line, U} from "./Layout.sol";

/// A STOP-prefixed code page. A data page is immutable, shared and cannot be called to execute data.
contract GlyphPage {
    constructor(bytes memory data) {
        require(data.length <= 24575);
        bytes memory code = abi.encodePacked(bytes1(0), data);
        assembly ("memory-safe") {
            return(add(code, 32), mload(code))
        }
    }
}

/// Shared outline renderer. Only fields outside the bank use native SVG text.
/// Page 0 holds the directory, copyright and OFL text. The remaining
/// pages contain precomputed contours and kerning, never project-specific data.
contract Outline {
    error UnsupportedGlyph(uint256 codepoint);
    error WrongBank();
    // keccak256 of the ordered runtime code hashes, including each STOP.
    bytes32 public constant BANK = 0xbdb1b194b58f21dca2ca2ae11dde2e7711d7208690edae00e9a52ed8b829750b;
    Plain public immutable plain;
    Repeat public immutable repeat;
    address private immutable directory;
    address[] private pages;

    struct Glyph {
        uint256 width;
        bytes pairs;
        string tag;
    }

    struct Cache {
        uint256[] glyph;
        string[] defs;
        uint256 count;
        uint256 groups;
    }

    constructor(Plain normal, Repeat frames, address[] memory bank) {
        require(address(normal).code.length > 0 && address(frames).code.length > 0);
        bytes32[] memory hashes = new bytes32[](bank.length);
        for (uint256 i; i < bank.length; ++i) {
            hashes[i] = bank[i].codehash;
        }
        if (keccak256(abi.encodePacked(hashes)) != BANK) revert WrongBank();
        directory = bank[0];
        pages = bank;
        plain = normal;
        repeat = frames;
    }

    /// @notice The glyph pages in bank order. Page 0 is the directory. Their
    ///         code hashes, in this order, hash to `BANK`.
    function glyphPages() external view returns (address[] memory) {
        return pages;
    }

    /// @notice The bank slot for a Unicode scalar: itself below 256, 128 to 137
    ///         for the ten extra punctuation marks, 256 when the bank lacks it.
    function slot(uint256 codepoint) external pure returns (uint256) {
        return _slot(codepoint);
    }

    /// @notice One glyph, in font units: 2,048 per em, y pointing up.
    /// @param face 0 Sans, 1 Sans Bold, 2 Serif, 3 Serif Italic, 4 Mono (digits and # only).
    /// @return advance Horizontal advance. TBD layouts add their own tracking.
    /// @return path SVG path data, empty for a space.
    /// @return kerning 3-byte records: the next glyph's slot, then a signed
    ///         16-bit adjustment added to the advance before that glyph.
    function glyph(uint256 face, uint256 codepoint)
        external
        view
        returns (uint256 advance, string memory path, bytes memory kerning)
    {
        uint256 key = _slot(codepoint);
        if (face > 4 || key == 256) revert UnsupportedGlyph(codepoint);
        address page;
        uint256 start;
        uint256 len;
        (page, start, kerning, len, advance) = _record(face * 256 + key);
        bytes memory contour = new bytes(len);
        assembly ("memory-safe") {
            extcodecopy(page, add(contour, 32), add(start, mload(kerning)), len)
        }
        path = string(contour);
    }

    /// @notice Preflight both fields. A false result means the field needs a
    ///         viewer font. Invalid UTF-8 or out-of-range lengths revert.
    function coverage(string memory title, string memory artist) external pure returns (bool, bool) {
        return (_covered(Text.clean(title, 100)), bytes(artist).length == 0 || _covered(Text.clean(artist, 72)));
    }

    function _covered(string memory s) private pure returns (bool) {
        bytes memory b = bytes(s);
        for (uint256 i; i < b.length;) {
            (uint256 key, uint256 next) = _key(b, i);
            if (key == 256) return false;
            i = next;
        }
        return true;
    }

    /// @notice Id zero renders the collection cover without an edition number.
    ///         An empty credit leaves that space blank until the artist opts in.
    function svg(string memory title, string memory artist, uint32 seed, uint256 id)
        external
        view
        returns (string memory)
    {
        title = Text.clean(title, 100);
        string[] memory credit;
        uint256 size;
        uint256 step;
        uint256 extra;
        if (bytes(artist).length != 0) {
            artist = Text.clean(artist, 72);
            (credit, size, step, extra) = plain.credit(artist);
        }
        uint256 h = 424 * U - extra;
        Layout memory p;
        if (seed % 3 == 1) {
            uint256 key = uint256(seed) / 3;
            p = repeat.repeated(title, key, h);
            if (p.kind == 0) p = plain.book(title, (key % 3) + 1, h);
        } else {
            p = plain.plain(title, seed, h);
        }
        string memory token = id == 0 ? "" : string.concat("#", Draw._digits(id, 0));
        Cache memory c;
        c.glyph = new uint256[](1280);
        c.defs = new string[](320);
        string memory art = _covered(title) ? _body(c, p) : Draw._type(p.face, p.lines);
        string memory byline;
        if (!_covered(artist)) {
            byline = Draw._author(credit, size, step, extra);
        } else {
            for (uint256 i; i < credit.length; ++i) {
                byline = string.concat(
                    byline, _draw(c, Line(credit[i], size, 24 * U, 492 * U - extra + i * step, 0), 0, "")
                );
            }
        }
        string memory number = id == 0 ? "" : _number(c, bytes(token));
        string[] memory defs = c.defs;
        uint256 count = c.count;
        assembly ("memory-safe") {
            mstore(defs, count)
        }
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="1560" viewBox="0 0 400 520" role="img">',
            "<title>",
            Draw.escape(artist),
            bytes(artist).length == 0 ? "" : unicode" · ",
            Draw.escape(title),
            id == 0 ? "" : " ",
            token,
            "</title>",
            "<defs>",
            Draw._join(defs),
            '</defs><rect width="400" height="520" fill="#f6f4eb"/><g fill="#171715">',
            Draw._mount(p),
            art,
            '<g id="footer">',
            byline,
            number,
            "</g></g></svg>"
        );
    }

    function _number(Cache memory c, bytes memory s) private view returns (string memory out) {
        uint256 n = s.length;
        uint256 rows = n <= 10 ? 1 : n <= 24 ? 2 : n <= 45 ? 3 : 4;
        uint256 cols = (n + rows - 1) / rows;
        uint256 cap = rows == 1 ? 170 : (23 / rows) * 10;
        uint256 tenths = 56000 / (61 * cols);
        uint256 size = (tenths < cap ? tenths : cap) * (U / 10);
        for (uint256 i; i < rows; ++i) {
            uint256 start = i * cols;
            uint256 len = n - start < cols ? n - start : cols;
            bytes memory chunk = new bytes(len);
            assembly ("memory-safe") {
                mcopy(add(chunk, 32), add(add(s, 32), start), len)
            }
            uint256 x = 376 * U - (size * 1229 * len) / 2048;
            out = string.concat(
                out, _draw(c, Line(string(chunk), size, x, 491 * U - (rows - i - 1) * (size + U), 0), 4, "")
            );
        }
    }

    // Resolve a scalar after Text.clean has validated UTF-8.
    function _key(bytes memory s, uint256 at) private pure returns (uint256 cp, uint256 next) {
        cp = uint8(s[at]);
        next = at + 1;
        if (cp < 127) return (cp, next);
        if (cp == 127) return (256, next);
        uint256 num = cp < 224 ? 1 : cp < 240 ? 2 : 3;
        cp &= (63 >> num);
        for (uint256 j; j < num; ++j) {
            cp = (cp << 6) | (uint8(s[next++]) & 63);
        }
        return (cp < 160 ? 256 : _slot(cp), next);
    }

    function _slot(uint256 cp) private pure returns (uint256) {
        if (cp < 127 || (cp >= 160 && cp < 256 && cp != 173)) return cp;
        if (cp == 8216) return 128;
        if (cp == 8217) return 129;
        if (cp == 8220) return 130;
        if (cp == 8221) return 131;
        if (cp == 8211) return 132;
        if (cp == 8212) return 133;
        if (cp == 8230) return 134;
        if (cp == 8364) return 135;
        if (cp == 8482) return 136;
        if (cp == 8226) return 137;
        return 256;
    }

    // 8-byte directory records: page number, byte offset, kerning count, path
    // length, advance. A zero advance marks a slot the face does not cover.
    function _record(uint256 key)
        private
        view
        returns (address page, uint256 start, bytes memory pairs, uint256 len, uint256 width)
    {
        address index = directory;
        uint256 rec;
        assembly ("memory-safe") {
            extcodecopy(index, 0, add(1, mul(8, key)), 8)
            rec := shr(192, mload(0))
        }
        width = uint16(rec);
        if (width == 0) revert UnsupportedGlyph(key % 256);
        page = pages[rec >> 56];
        start = 1 + uint256(uint16(rec >> 40));
        uint256 kerning = 3 * uint256(uint8(rec >> 32));
        len = uint16(rec >> 16);
        pairs = new bytes(kerning);
        assembly ("memory-safe") {
            extcodecopy(page, add(pairs, 32), start, kerning)
        }
    }

    function _lookup(Cache memory c, uint256 key) private view returns (Glyph memory g) {
        // Keep one pointer per possible code instead of allocating 1,280 structs.
        // Pointers only reference memory allocated in this SVG call.
        uint256 ptr = c.glyph[key];
        if (ptr != 0) {
            assembly ("memory-safe") { g := ptr }
            return g;
        }
        assembly ("memory-safe") { ptr := g }
        c.glyph[key] = ptr;
        (address page, uint256 start, bytes memory pairs, uint256 len, uint256 width) = _record(key);
        g.width = width;
        bytes memory contour = new bytes(len);
        assembly ("memory-safe") {
            extcodecopy(page, add(contour, 32), add(start, mload(pairs)), len)
        }
        g.pairs = pairs;
        g.tag = string.concat("p", Draw._digits(key, 0));
        if (len != 0) c.defs[c.count++] = string.concat('<path id="', g.tag, '" d="', string(contour), '"/>');
    }

    function _adjust(bytes memory pairs, uint256 cp) private pure returns (int256 amount) {
        assembly ("memory-safe") {
            let last := add(add(pairs, 32), mload(pairs))
            for {
                let p := add(pairs, 32)
            } lt(p, last) {
                p := add(p, 3)
            } {
                let v := mload(p)
                if eq(byte(0, v), cp) {
                    amount := signextend(1, shr(232, v))
                    break
                }
            }
        }
    }

    function _letters(Cache memory c, bytes memory s, uint256 f) private view returns (string memory) {
        uint256 gap = f == 4 ? 0 : f == 0 ? 31 : f == 1 ? 52 : 43;
        string[] memory chunks = new string[](s.length);
        uint256 count;
        uint256 pen;
        bytes memory prev;
        for (uint256 i; i < s.length;) {
            (uint256 cp, uint256 next) = _key(s, i);
            Glyph memory g = _lookup(c, f * 256 + cp);
            if (prev.length != 0) pen = uint256(int256(pen) + 1000 * _adjust(prev, cp));
            if (cp != 32) {
                chunks[count++] = string.concat('<use xlink:href="#', g.tag, '" x="', Draw._digits(pen, 3), '"/>');
            }
            pen += 1000 * g.width - 2048 * gap;
            prev = g.pairs;
            i = next;
        }
        assembly ("memory-safe") {
            mstore(chunks, count)
        }
        return Draw._join(chunks);
    }

    function _draw(Cache memory c, Line memory ln, uint256 f, string memory reuse)
        private
        view
        returns (string memory)
    {
        string memory scale = Draw._digits((ln.size * 10000 + 1024) / 2048, 9);
        string memory start = string.concat(' transform="translate(', Draw._px(ln.x), " ", Draw._px(ln.y), ")");
        if (ln.rot != 0) start = string.concat(start, ln.rot < 0 ? " rotate(-90)" : " rotate(90)");
        start = string.concat(start, " scale(", scale, " -", scale, ')"');
        if (bytes(reuse).length != 0) return string.concat('<use xlink:href="#', reuse, '"', start, "/>");
        return string.concat("<g", start, ">", _letters(c, bytes(ln.text), f), "</g>");
    }

    function _body(Cache memory c, Layout memory p) private view returns (string memory) {
        uint256 n = p.lines.length;
        bytes32[] memory hashes = new bytes32[](n);
        string[] memory refs = new string[](n);
        string[] memory chunks = new string[](n);
        for (uint256 i; i < n; ++i) {
            Line memory ln = p.lines[i];
            if (p.kind != 0) {
                bytes32 hash = keccak256(bytes(ln.text));
                uint256 j;
                while (j < c.groups && hashes[j] != hash) ++j;
                if (j == c.groups) {
                    hashes[j] = hash;
                    refs[j] = string.concat("l", Draw._digits(j, 0));
                    string memory content = _letters(c, bytes(ln.text), p.face);
                    c.defs[c.count++] = string.concat('<g id="', refs[j], '">', content, "</g>");
                    ++c.groups;
                }
                chunks[i] = _draw(c, ln, p.face, refs[j]);
            } else {
                chunks[i] = _draw(c, ln, p.face, "");
            }
        }
        return Draw._join(chunks);
    }
}
