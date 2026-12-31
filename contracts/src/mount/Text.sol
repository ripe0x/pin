// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Text metrics, wrapping and XML string validation for Empty Mount.
/// All advances and width limits are in 1/10000 em. A run owns its token array.
library Text {
    error InvalidCaption();
    error LineTooNarrow();

    struct Run {
        string s;
        uint256 width;
        uint256 n;
        bool high;
        bool complex;
        bool desc;
        bool fj;
        bool j;
        uint256 chars;
        uint256 maxWord;
        uint256[] words;
    }

    // 95 uint16 advances per face, indexed by codepoint minus 32.
    bytes private constant ADVANCE =
        hex"0ada0ada0dde15ba15ba22bc1a0e07750d020d020f3416d00ada0d020ada0ada15ba15ba15ba15ba15ba15ba15ba15ba15ba15ba0ada0ada16d016d016d015ba27a71a0e1a0e1c361c361a0e17dc1e621c360ada13881a0e15ba208a1c361e621a0e1e621c361a0e17dc1c361a0e24de1a0e1a0e17dc0ada0ada0ada125415ba0d0215ba15ba138815ba15ba0ada15ba15ba08ae08ae138808ae208a15ba15ba15ba15ba0d0213880ada15ba13881c361388138813880d0c0a260d0c16d00ada0d02128515ba15ba22bc1c36094a0d020d020f3416d00ada0d020ada0ada15ba15ba15ba15ba15ba15ba15ba15ba15ba15ba0d020d0216d016d016d017dc26171c361c361c361c361a0e17dc1e621c360ada15ba1c3617dc208a1c361e621a0e1e621c361a0e17dc1c361a0e24de1a0e1a0e17dc0d020ada0d0216d015ba0d0215ba17dc15ba17dc15ba0d0217dc17dc0ada0ada15ba0ada22bc17dc17dc17dc17dc0f3415ba0d0217dc15ba1e6215ba15ba13880f340aee0f3416d009c40d020ff213881388208a1e62070a0d020d021388160809c40d0209c40ada13881388138813881388138813881388138813880ada0ada160816081608115623f91c361a0e1a0e1c3617dc15ba1c361c360d020f341c3617dc22bc1c361c3615ba1c361a0e15ba17dc1c361c3624de1c361c3617dc0d020ada0d02125413880d02115613881156138811560d02138813880ada0ada13880ada1e6213881388138813880d020f340ada138813881c3613881388115612c007d212c0152209c40d02106713881388208a1e62085b0d020d0213881a5c09c40d0209c40ada13881388138813881388138813881388138813880d020d021a5c1a5c1a5c138823ef17dc17dc1a0e1c3617dc17dc1c361c360d0211561a0e15ba208a1a0e1c3617dc1c3617dc138815ba1c3617dc208a17dc15ba15ba0f340ada0f34107b13880d02138813881156138811560ada138813880ada0ada11560ada1c3613881388138813880f340f340ada138811561a0e115611560f340f9f0abd0f9f1522";
    // Base letters for precomposed Latin characters. 0 marks no accent, 0xff a non-ASCII base.
    bytes private constant BASE =
        hex"41414141414100434545454549494949004e4f4f4f4f4f00005555555559000061616161616100636565656569696969006e6f6f6f6f6f000075757575790079416141614161436343634363436344640000456545654565456545654767476747674767486800004969496949694969490000004a6a4b6b004c6c4c6c4c6c000000004e6e4e6e4e6e0000004f6f4f6f4f6f0000527252725272537353735373537354745474000055755575557555755575557557775979595a7a5a7a5a7a004161426242624262436344644464446444644464456545654565456545654666476748684868486848684868496949694b6b4b6b4b6b4c6c4c6c4c6c4c6c4d6d4d6d4d6d4e6e4e6e4e6e4e6e4f6f4f6f4f6f4f6f5070507052725272527252725373537353735373537354745474547454745575557555755575557556765676577757775777577757775878587859795a7a5a7a5a7a6874777900ff0000000041614161416141614161416141614161416141614161416145654565456545654565456545654565496949694f6f4f6f4f6f4f6f4f6f4f6f4f6f4f6f4f6f4f6f4f6f4f6f55755575557555755575557555755979597959795979000000000000";
    // Which Latin decompositions contain a mark below the baseline (U+0316..U+0333).
    uint256 private constant LOW_LATIN = 0xc000cc0c0006018c0c00c030000300000008000000080;
    uint256 private constant LOW_EXTENDED = 0x33ff3fff003cc003c03003007c0300c0fff30cfc000fcc3ffc3f303f0ff3f3;
    uint256 private constant DESCENDERS = 0x4000000000000000816000c2000000003a030480a80200010800130000000000;
    uint256 private constant EDGE_DESC = 0x800000008000000000000000002a030480280200000800130000000000;
    uint256 private constant PUNCT = 0x8c00520200000000;
    uint256 private constant BREAK_AFTER = 0x800000000000e00000000000;

    // Reject malformed UTF-8, including surrogate code points and overlong encodings.
    function _read(bytes memory b, uint256 i) private pure returns (uint256 c, uint256 end) {
        unchecked {
            c = uint8(b[i]);
            if (c < 128) return (c, i + 1);
            if (c < 0xc2 || c > 0xf4) revert InvalidCaption();
            uint256 len = c < 0xe0 ? 2 : c < 0xf0 ? 3 : 4;
            end = i + len;
            if (end > b.length) revert InvalidCaption();
            c &= 127 >> len;
            while (++i < end) {
                uint256 d = uint8(b[i]);
                if (d & 192 != 128) revert InvalidCaption();
                c = (c << 6) | (d & 63);
            }
            if (
                (len == 3 && c < 0x800) || (len == 4 && c < 0x10000) || (c >= 0xd800 && c <= 0xdfff) || c > 0x10ffff
                    || c == 0xfffe || c == 0xffff
            ) revert InvalidCaption();
        }
    }

    /// @dev Enforce the authoring limit on raw UTF-16 code units and collapse
    /// whitespace. Input should be NFC. This routine does not rewrite accents.
    function clean(string memory s, uint256 maxChars) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        if (b.length > maxChars * 3) revert InvalidCaption();
        bytes memory dst = new bytes(b.length);
        uint256 pos;
        uint256 chars;
        bool gap;
        unchecked {
            for (uint256 i; i < b.length;) {
                (uint256 c, uint256 end) = _read(b, i);
                chars += c > 65535 ? 2 : 1;
                if (
                    c <= 32 || c == 0xa0 || c == 0xfeff || c == 0x1680 || (c >= 0x2000 && c <= 0x200a) || c == 0x2028
                        || c == 0x2029 || c == 0x202f || c == 0x205f || c == 0x3000
                ) {
                    if (c < 32 && c != 9 && c != 10 && c != 13) revert InvalidCaption();
                    gap = pos != 0;
                } else {
                    if (gap) dst[pos++] = " ";
                    gap = false;
                    assembly ("memory-safe") {
                        mcopy(add(add(dst, 32), pos), add(add(b, 32), i), sub(end, i))
                    }
                    pos += end - i;
                }
                i = end;
            }
        }
        if (chars > maxChars || pos == 0) revert InvalidCaption();
        assembly ("memory-safe") {
            mstore(dst, pos)
        }
        return string(dst);
    }

    function _base(uint256 c) private pure returns (uint256) {
        if (c >= 192 && c < 384) return uint8(BASE[c - 192]);
        if (c >= 0x1e00 && c <= 0x1eff) return uint8(BASE[c - 0x1e00 + 192]);
        if (c == 0x1a0 || c == 0x1a1 || c == 0x1af || c == 0x1b0) return 255;
        return 0;
    }

    function _mark(uint256 c) private pure returns (bool) {
        return (c >= 0x300 && c <= 0x36f) || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0x1ab0 && c <= 0x1aff)
            || (c >= 0x1dc0 && c <= 0x1dff);
    }

    function _kern(uint256 f) private pure returns (uint256) {
        return f == 0 ? 310 : f == 1 ? 520 : 430;
    }

    function _advance(bytes memory table, uint256 c, uint256 f, uint256 base) private pure returns (uint256 a) {
        if (c >= 127) {
            if (c == 176) return 4000;
            if (c == 0x2019 || c == 0x2018) {
                return f == 0 ? 2230 : f == 1 ? 2780 : 3330;
            }
            if (c == 0x201c || c == 0x201d) {
                return f == 0 ? 3400 : f == 1 ? 5000 : f == 2 ? 4500 : 5600;
            }
            if (c == 0x2013) return f < 2 ? 5600 : 5000;
            if (c == 223) return f < 2 ? 6110 : 5000;
            if (c == 248) return f < 2 ? 6200 : 5000;
            if (c == 215) {
                return f < 2 ? 5840 : f == 2 ? 5640 : 6750;
            }
            if (c == 271 || c == 318 || c == 357 || c == 416 || c == 417 || c == 431 || c == 432) return 8600;
            if (_mark(c)) return 0;
            if (base == 105 && f == 0) return 2800;
            c = base;
        }
        if (c < 32 || c > 126) return 11200;
        // Read the two low bytes. Index zero therefore ends at table + 33.
        assembly ("memory-safe") {
            a := and(65535, mload(add(add(table, 2), mul(2, add(mul(f, 95), sub(c, 32))))))
        }
    }

    function measure(string memory s, uint256 f) internal pure returns (uint256 w) {
        bytes memory b = bytes(s);
        bytes memory table = ADVANCE;
        uint256 k = _kern(f);
        w = k;
        unchecked {
            for (uint256 i; i < b.length;) {
                (uint256 c, uint256 end) = _read(b, i);
                uint256 a = _advance(table, c, f, c < 192 ? 0 : _base(c));
                if (a != 0) w += a - k;
                i = end;
            }
        }
    }

    function extent(string memory s, uint256 f) internal pure returns (uint256 asc, uint256 desc) {
        bytes memory b = bytes(s);
        asc = f == 1 ? 7050 : 6900;
        desc = 300;
        for (uint256 i; i < b.length;) {
            (uint256 c, uint256 end) = _read(b, i);
            uint256 base = c < 192 ? 0 : _base(c);
            if (base != 0 || _mark(c)) asc = 9400;
            if ((EDGE_DESC >> c) & 1 != 0 || (EDGE_DESC >> base) & 1 != 0 || c == 402 || (f == 3 && c == 102)) {
                desc = 2450;
            }
            i = end;
        }
    }

    // Bit packing, low to high: left and right cumulative advances (2 x 32),
    // start and end byte offsets (2 x 16), break penalty in thousandths. Before
    // compacting to tokens we use the spare high bits for CJK and subword flags.
    uint256 private constant CJK = 1 << 112;
    uint256 private constant PART = 1 << 113;
    uint256 private constant START = 0xffff00000000ffffffff;
    uint256 private constant END = (0xffff << 80) | (0xffffffff << 32);

    struct Cursor {
        uint256 start;
        uint256 next;
        uint256 last;
        uint256 x;
        bool cjk;
    }

    function parse(string memory s, uint256 f, bool force) internal pure returns (Run memory t) {
        bytes memory b = bytes(s);
        t.s = s;
        t.words = new uint256[](b.length);
        bytes memory table = ADVANCE;
        uint256 k = _kern(f);
        Cursor memory cur;
        cur.x = k;
        unchecked {
            for (uint256 i; i < b.length;) {
                (uint256 c, uint256 end) = _read(b, i);
                uint256 base;
                t.chars += c > 65535 ? 2 : 1;
                if (c >= 127) {
                    base = _base(c);
                    if (base != 0 || _mark(c)) t.high = true;
                    if (c > 0x17f && (c < 0x2000 || c > 0x206f)) t.complex = true;
                    if (
                        c == 307 || c == 331 || c == 383 || (c >= 790 && c <= 819) || (LOW_LATIN >> (c - 192)) & 1 != 0
                            || (LOW_EXTENDED >> (c - 0x1e00)) & 1 != 0
                    ) t.desc = true;
                }
                if (c == 106) t.j = true;
                if (c == 102 || c == 106) t.fj = true;
                if ((DESCENDERS >> (base == 0 ? c : base)) & 1 != 0 || (f == 3 && c == 102)) t.desc = true;
                uint256 a = _advance(table, c, f, base);
                uint256 left = cur.x - k;
                if (a != 0) cur.x += a - k;
                if (c == 32) {
                    _compact(t, cur.start, cur.next, force, cur.cjk);
                    cur.start = t.n;
                    cur.next = cur.start;
                    cur.cjk = false;
                } else if ((a == 0 || c == 0x200d || cur.last == 0x200d) && cur.next > cur.start) {
                    t.words[cur.next - 1] = (t.words[cur.next - 1] & ~END) | (cur.x << 32) | (end << 80);
                } else {
                    uint256 packed = left | (cur.x << 32) | (i << 64) | (end << 80);
                    if ((BREAK_AFTER >> cur.last) & 1 != 0 || (cur.last >= 97 && cur.last <= 122 && c >= 65 && c <= 90))
                    packed |= PART;
                    if (c >= 0x3040 && (c <= 0x30ff || (c >= 0x3400 && c <= 0x9fff) || (c >= 0x20000 && c <= 0x323af)))
                    {
                        packed |= CJK;
                        cur.cjk = true;
                    }
                    t.words[cur.next++] = packed;
                }
                cur.last = c;
                i = end;
            }
        }
        _compact(t, cur.start, cur.next, force, cur.cjk);
        t.width = cur.x;
    }

    function _emit(Run memory t, uint256 first, uint256 end, uint256 cost) private pure {
        uint256 a = t.words[first];
        uint256 b = t.words[end - 1];
        uint256 w = uint32(b >> 32) - uint32(a);
        if (w > t.maxWord) t.maxWord = w;
        t.words[t.n++] = (a & START) | (b & END) | (cost << 96);
    }

    function _compact(Run memory t, uint256 start, uint256 end, bool force, bool cjk) private pure {
        if (start == end) return;
        if (!force && !cjk && uint32(t.words[end - 1] >> 32) - uint32(t.words[start]) <= 118000) {
            _emit(t, start, end, 0);
            return;
        }
        unchecked {
            for (uint256 i = start; i < end;) {
                uint256 j = i + 1;
                bool han = t.words[i] & CJK != 0;
                while (j < end && t.words[j] & PART == 0) {
                    if (t.words[j++] & CJK != 0) han = true;
                }
                if (!force && !han && uint32(t.words[j - 1] >> 32) - uint32(t.words[i]) <= 118000) {
                    _emit(t, i, j, i == start ? 0 : 40);
                } else {
                    for (uint256 z = i; z < j; z++) {
                        _emit(t, z, z + 1, z == start || (t.words[z] & CJK != 0) ? 0 : z == i ? 40 : 1200);
                    }
                }
                i = j;
            }
        }
    }

    function count(Run memory t, uint256 limit) internal pure returns (uint256 lines) {
        if (t.width <= limit) return 1;
        if (t.maxWord > limit) return 10000;
        uint256[] memory words = t.words;
        uint256 n = t.n;
        assembly ("memory-safe") {
            lines := 1
            let right := limit
            let last := add(words, shl(5, n))
            for {
                let p := add(words, 32)
            } iszero(gt(p, last)) {
                p := add(p, 32)
            } {
                let v := mload(p)
                if gt(and(shr(32, v), 0xffffffff), right) {
                    right := add(limit, and(v, 0xffffffff))
                    lines := add(lines, 1)
                }
            }
        }
    }

    function _weak(bytes memory b, uint256 word) private pure returns (bool) {
        uint256 start = uint16(word >> 64);
        uint256 len = uint16(word >> 80) - start;
        if (len > 4) return false;
        uint256 x;
        assembly ("memory-safe") {
            x := shr(sub(256, mul(len, 8)), or(mload(add(add(b, 32), start)), shl(224, 0x20202020)))
        }
        // a, an, of, in, to, on, at, the, for, and, from, with.
        return x == 0x61 || x == 0x616e || x == 0x6f66 || x == 0x696e || x == 0x746f || x == 0x6f6e || x == 0x6174
            || x == 0x746865 || x == 0x666f72 || x == 0x616e64 || x == 0x66726f6d || x == 0x77697468;
    }

    // Solve from right to left. Scores are scaled by limit² * 1000 so the
    // line-length, punctuation and orphan costs are integer-exact. A DP cell
    // stores the best score for its suffix and the next index in its low 16 bits.
    function balance(Run memory t, uint256 limit) internal pure returns (string[] memory lines) {
        if (t.width <= limit) {
            lines = new string[](1);
            lines[0] = t.s;
            return lines;
        }
        if (t.maxWord > limit) revert LineTooNarrow();
        bytes memory b = bytes(t.s);
        uint256 n = t.n;
        uint256[] memory words = t.words;
        uint256[] memory dp = new uint256[](n + 1);
        uint256 scale = limit * limit;
        for (uint256 i = n; i != 0;) {
            unchecked {
                --i;
            }
            uint256 token = words[i];
            uint256 penalty;
            if (i != 0) {
                penalty = token >> 96;
                if ((PUNCT >> uint8(b[uint16(token >> 64)])) & 1 != 0) penalty += 2000;
                if (_weak(b, words[i - 1])) penalty += 45;
            }
            assembly ("memory-safe") {
                let best := not(0)
                let next := 0
                let edge := add(limit, and(token, 0xffffffff))
                for {
                    let j := add(i, 1)
                } iszero(gt(j, n)) {
                    j := add(j, 1)
                } {
                    let right := and(shr(32, mload(add(words, shl(5, j)))), 0xffffffff)
                    if gt(right, edge) {
                        break
                    }
                    let free := sub(edge, right)
                    let back := shr(16, mload(add(dp, shl(5, add(j, 1)))))
                    let loss := add(back, mul(1000, mul(free, free)))
                    if and(eq(j, n), and(iszero(iszero(i)), gt(mul(free, 100), mul(limit, 62)))) {
                        loss := add(loss, mul(450, scale))
                    }
                    if lt(loss, best) {
                        best := loss
                        next := j
                    }
                }
                let score := add(best, mul(add(100000, penalty), scale))
                mstore(add(dp, shl(5, add(i, 1))), or(shl(16, score), next))
            }
        }
        uint256 size;
        for (uint256 i; i < n; i = uint16(dp[i])) {
            ++size;
        }
        lines = new string[](size);
        uint256 at;
        for (uint256 i; i < size; ++i) {
            uint256 first = uint16(words[at] >> 64);
            at = uint16(dp[at]);
            uint256 len = uint16(words[at - 1] >> 80) - first;
            bytes memory line = new bytes(len);
            assembly ("memory-safe") {
                mcopy(add(line, 32), add(add(b, 32), first), len)
            }
            lines[i] = string(line);
        }
    }
}
