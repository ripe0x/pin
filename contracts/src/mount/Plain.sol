// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Text} from "./Text.sol";
import {Line, Layout, U} from "./Layout.sol";

/// @notice Deterministic open mounts, paired horizontal titles and bylines.
/// @dev The caller cleans strings and supplies the usable height after credits.
///      Opening geometry uses whole pixels. Fit sizes use half-pixels. Glyph
///      advances are in 1/10000 em. Final coordinates use U ticks per pixel.
contract Plain {
    error NoRoom();

    struct Sequence {
        uint256 state;
    }

    struct Box {
        uint256 x;
        uint256 y;
        uint256 w;
        uint256 h;
    }

    struct Metrics {
        Text.Run words;
        Text.Run chars;
        uint256 face;
        uint256 top;
        uint256 bottom;
        uint256 lead;
        uint256 inset;
        uint256 cap;
    }

    struct Fit {
        uint256 size2;
        uint256 limit;
        bool split;
    }

    struct Placement {
        Fit fit;
        uint256 x;
        uint256 y;
        int256 rot;
    }

    /// @dev Uses the same wrapping 32-bit arithmetic as the JS reference.
    function _next(Sequence memory seq, uint256 n) private pure returns (uint256) {
        unchecked {
            uint256 a = uint32(seq.state + 0x9e3779b9);
            seq.state = a;
            a = uint32((a ^ (a >> 16)) * 0x7feb352d);
            a = uint32((a ^ (a >> 15)) * 0x846ca68b);
            return (a ^ (a >> 16)) % n;
        }
    }

    function _opening(uint256 seed, uint256 room) private pure returns (Box memory b) {
        Sequence memory seq = Sequence(seed);
        uint256 mode = seed % 7;
        bool vertical = mode == 2 || mode == 5;
        bool reverse = mode == 0 || mode == 2 || mode == 4;
        uint256 full = vertical ? room : 352;
        uint256 depth = vertical ? 352 : room;
        uint256 spanAcross = full;
        if (_next(seq, 100) >= 51) {
            uint256 low = (full * 39 + 99) / 100;
            spanAcross = low + _next(seq, (full * 91) / 100 - low + 1);
        }
        uint256 span = (depth * 29 + 50) / 100;
        span += _next(seq, (depth * (vertical ? 73 : 79) + 50) / 100 - span + 1);
        uint256 difference = full - spanAcross;
        // JS builds the array of possible positions before sampling its index.
        uint256 slide = _next(seq, difference + 1);
        uint256 pick = _next(seq, 4);
        if (pick == 0) slide = 0;
        else if (pick == 1) slide = difference;
        else if (pick == 2) slide = (difference + 1) / 2;
        uint256 offset;
        if (_next(seq, 5) == 4) offset = 6 + _next(seq, (depth * 85 + 500) / 1000 - 5);
        if (vertical) return Box(reverse ? 376 - offset - span : 24 + offset, 24 + slide, span, spanAcross);
        return Box(24 + slide, reverse ? 24 + offset : 24 + room - offset - span, spanAcross, span);
    }

    function _metrics(string memory title, uint256 f) private pure returns (Metrics memory m) {
        Text.Run memory t = Text.parse(title, f, false);
        m.words = t;
        m.face = f;
        m.top = t.complex ? 9800 : t.high ? 9400 : 7100;
        m.bottom = t.complex ? 2700 : t.desc ? 2450 : 850;
        m.lead = m.top + m.bottom + 550;
        uint256 natural = f == 1 ? 9200 : 9500;
        if (m.lead < natural) m.lead = natural;
        m.inset = t.complex ? 15 : f == 3 && t.fj ? 6 : 0;
        m.cap = f == 3 && t.j ? 262 : 366;
    }

    /// @dev +0.02 em above, 10px of descender allowance, 0.01px tolerance.
    function _height(Metrics memory m, uint256 size2, uint256 n) private pure returns (uint256) {
        unchecked {
            uint256 tail = m.bottom * size2;
            return ((m.top + 200 + m.lead * (n - 1)) * size2 + (tail > 200000 ? tail - 200000 : 0)) * (U / 20000);
        }
    }

    function _fit(Metrics memory m, uint256 width, uint256 height, bool rot, bool relaxed)
        private
        pure
        returns (Fit memory best)
    {
        if (rot && (m.words.width > 118000 || m.words.chars > 30)) return best;
        uint256 capacity = (width - m.inset) * 20000;
        for (uint256 pass; pass < 2; ++pass) {
            if (pass == 1 && m.chars.n == 0) m.chars = Text.parse(m.words.s, m.face, true);
            Text.Run memory t = pass == 0 ? m.words : m.chars;
            uint256 lo = 16;
            uint256 hi = m.cap;
            if (t.maxWord * hi > capacity) hi = capacity / t.maxWord;
            if (t.n == 1 && hi >= lo && _height(m, hi, 1) <= height + U / 100) {
                return Fit(hi, capacity / hi, pass != 0);
            }
            while (lo <= hi) {
                uint256 z = (lo + hi) >> 1;
                uint256 limit = capacity / z;
                uint256 n = t.width <= limit ? 1 : Text.count(t, limit);
                if ((rot && n > 2) || _height(m, z, n) > height + U / 100) {
                    hi = z - 1;
                } else {
                    best.size2 = z;
                    best.limit = limit;
                    best.split = pass != 0;
                    lo = z + 1;
                }
            }
            if (!relaxed || best.size2 >= 40 || pass == 1) return best;
            best.size2 = 0;
        }
    }

    function _lines(Metrics memory m, Fit memory fit) private pure returns (string[] memory) {
        if (fit.size2 == 0) revert NoRoom();
        return Text.balance(fit.split ? m.chars : m.words, fit.limit);
    }

    function _compose(Metrics memory m, Box memory b, uint256 floor) private pure returns (Placement memory p) {
        uint256 best;
        for (uint256 i; i < 4; ++i) {
            bool rot = i >= 2;
            uint256 space = i == 0 ? b.y - 24 : i == 1 ? floor - b.y - b.h : i == 2 ? b.x - 24 : 376 - b.x - b.w;
            if (space < 42) continue;
            Fit memory fit = _fit(m, rot ? floor - 22 : 358, (space - 22) * U, rot, false);
            uint256 score = fit.size2 * (rot ? 86 : 100);
            if (score <= best) continue;
            best = score;
            p.fit = fit;
            p.x = i < 2 ? 21 : i == 2 ? 24 : 376;
            p.y = i == 0 ? 24 : i == 1 ? b.y + b.h + 22 : i == 2 ? floor + 1 : 23;
            p.rot = i < 2 ? int256(0) : i == 2 ? int256(-90) : int256(90);
        }
    }

    // Width is the full 358px for this fallback. Compute a minimum required
    // height once instead of re-fitting each 6px change to the opening.
    function _need(Metrics memory m, Text.Run memory t, uint256 z) private pure returns (uint256) {
        return _height(m, z, Text.count(t, ((358 - m.inset) * 20000) / z));
    }

    function _shrink(Metrics memory m, uint256 avail, uint256 target) private pure returns (uint256) {
        uint256 initial = avail * U + U / 100;
        uint256 required = _need(m, m.words, target < 20 ? 40 : target * 2);
        if (required <= initial) return 0;
        uint256 shrink = (required - initial + 6 * U - 1) / (6 * U);
        // In the reference a failed 20px fit triggers a character-wise retry.
        // It can only win if it reaches the target before whole words fit at
        // 20px. Check that branch at the same increments as the reference.
        uint256 whole = _need(m, m.words, 40);
        if (initial < whole) {
            if (m.chars.n == 0) m.chars = Text.parse(m.words.s, m.face, true);
            uint256 forced = _need(m, m.chars, target < 8 ? 16 : target * 2);
            if (forced <= initial) return 0;
            uint256 steps = (forced - initial + 6 * U - 1) / (6 * U);
            if (initial + steps * 6 * U < whole) shrink = steps;
        }
        return 6 * shrink;
    }

    /// @dev Trade up to 6px at a time for a larger title, as in the JS
    ///      reference. Skip all sizes where even the target cannot fit.
    function _adapt(Metrics memory m, Box memory b, Placement memory p, uint256 room, uint256 seed) private pure {
        if (p.fit.size2 >= 86) return;
        uint256 minH = (room * 30 + 50) / 100;
        Fit memory largest = _fit(m, 358, (room - minH - 22) * U, false, true);
        if (largest.size2 == 0) revert NoRoom();
        uint256 target = (largest.size2 * 44) / 100;
        if (target > 43) target = 43;
        if (p.fit.size2 != 0 && p.fit.size2 >= target * 2) return;
        bool high = 2 * b.y + b.h < room + 48 || (b.h == room && seed % 2 == 0);
        uint256 proposed = (room * (31 + _next(Sequence(seed ^ 0x3f4a89b), 14)) + 50) / 100;
        uint256 shrink = _shrink(m, room - proposed - 22, target);
        b.h = shrink >= proposed - minH ? minH : proposed - shrink;
        Fit memory chosen = b.h == minH ? largest : _fit(m, 358, (room - b.h - 22) * U, false, true);
        if (b.w < 150) b.w = 150;
        if (b.x > 376 - b.w) b.x = 376 - b.w;
        b.y = high ? 24 : room + 24 - b.h;
        p.fit = chosen;
        p.x = 21;
        p.y = high ? 46 + b.h : 24;
        p.rot = 0;
    }

    function plain(string memory title, uint256 seed, uint256 h) external pure returns (Layout memory out) {
        if (
            h < 300 * U || h > 424 * U || bytes(title).length == 0 || bytes(title).length > 300
                || seed > type(uint32).max
        ) revert NoRoom();
        uint256 room = h / U;
        out.face = 1 + (((seed % 3) + ((seed / 7) % 3)) % 3);
        Box memory box = _opening(seed, room);
        Metrics memory m = _metrics(title, out.face);
        Placement memory p = _compose(m, box, room + 24);
        _adapt(m, box, p, room, seed);
        out.x = box.x * U;
        out.y = box.y * U;
        out.w = box.w * U;
        out.h = box.h * U;
        string[] memory lines = _lines(m, p.fit);
        uint256 size = p.fit.size2 * (U / 2);
        out.lines = new Line[](lines.length);
        for (uint256 i; i < lines.length; ++i) {
            uint256 baseline = (size * (m.top + i * m.lead)) / 10000;
            uint256 x = p.x * U;
            uint256 y = p.y * U;
            if (p.rot < 0) x += baseline;
            else if (p.rot > 0) x -= baseline;
            else y += baseline;
            out.lines[i] = Line(lines[i], size, x, y, p.rot);
        }
    }

    function book(string memory title, uint256 f, uint256 h) external pure returns (Layout memory out) {
        if (h < 300 * U || h > 424 * U || bytes(title).length == 0 || bytes(title).length > 300 || f == 0 || f > 3) {
            revert NoRoom();
        }
        Metrics memory m = _metrics(title, f);
        uint256 maxH = (h * 325) / 1000;
        if (maxH > 139 * U) maxH = 139 * U;
        Fit memory fit = _fit(m, 350, maxH, false, true);
        string[] memory lines = _lines(m, fit);
        uint256 n = lines.length;
        (uint256 asc,) = Text.extent(lines[0], f);
        (, uint256 desc) = Text.extent(lines[n - 1], f);
        uint256 size = fit.size2 * (U / 2);
        uint256 height = (size * (asc + m.lead * (n - 1) + desc)) / 10000;
        out.kind = 5;
        out.face = f;
        out.x = 24 * U;
        out.y = 40 * U + height;
        out.w = 352 * U;
        out.h = h - 2 * (height + 16 * U);
        out.lines = new Line[](2 * n);
        for (uint256 i; i < n; ++i) {
            uint256 y = 24 * U + (size * (asc + i * m.lead)) / 10000;
            out.lines[i] = Line(lines[i], size, 23 * U, y, 0);
            out.lines[n + i] = Line(lines[i], size, 23 * U, y + h - height, 0);
        }
    }

    function credit(string memory artist)
        external
        pure
        returns (string[] memory lines, uint256 size, uint256 step, uint256 extra)
    {
        if (bytes(artist).length == 0 || bytes(artist).length > 216) revert NoRoom();
        uint256 w = Text.measure(artist, 0);
        if (w <= 180000) {
            lines = new string[](1);
            lines[0] = artist;
            size = w * 26 <= 2880000 ? 26 * U : (2880000 * U + w / 2) / w;
            return (lines, size, 0, 0);
        }
        for (uint256 pass; pass < 2; ++pass) {
            Text.Run memory t = Text.parse(artist, 0, pass != 0);
            for (uint256 z = 38; z >= 24; --z) {
                uint256 limit = (279 * 20000) / z;
                uint256 n = Text.count(t, limit);
                if (n > 4 || (n == 4 && z > 28) || (n == 3 && z > 32)) continue;
                lines = Text.balance(t, limit);
                step = ((z * 61 + 99) / 100) * U;
                return (lines, z * (U / 2), step, (lines.length - 1) * step);
            }
        }
        revert NoRoom();
    }
}
