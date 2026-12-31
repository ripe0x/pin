// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {Line, Layout, U} from "./Layout.sol";
import {Text} from "./Text.sol";

/// Repeated project titles. Input seed is the project seed divided by three.
/// All dimensions in SVG units * U, all font metrics in ten-thousandths of an em.
/// A zero kind requests the full-width, double-title fallback in Plain.
contract Repeat {
    uint256 constant W = 352 * U;
    uint256 constant P = 24 * U;
    uint256 constant R = 376 * U;
    uint256 constant HALF = U / 2;
    uint256 constant E = 10000;

    struct Context {
        Text.Run t;
        uint256 f;
        uint256 h;
        uint256 pad;
        uint256 asc;
        uint256 em;
    }

    struct Option {
        uint256 top;
        uint256 side;
        uint256 band;
        uint256 space;
        uint256 border;
        uint256 repeats;
        uint256 advance;
        int256 score;
    }

    function min(uint256 x, uint256 y) private pure returns (uint256) {
        return x < y ? x : y;
    }

    function max(uint256 x, uint256 y) private pure returns (uint256) {
        return x > y ? x : y;
    }

    function snap(uint256 v, uint256 step) private pure returns (uint256) {
        return (v / step) * step;
    }

    function limit(uint256 w, uint256 s, uint256 pad) private pure returns (uint256) {
        return (w * E) / s - pad;
    }

    function _empty() private pure returns (Layout memory p) {
        p.lines = new Line[](0);
    }

    function repeated(string memory title, uint256 seed, uint256 h) external pure returns (Layout memory p) {
        require(h >= 300 * U && h <= 424 * U && bytes(title).length <= 400 && bytes(title).length != 0);
        Context memory c;
        c.f = (seed % 3) + 1;
        c.h = h;
        c.t = Text.parse(title, c.f, false);
        c.pad = c.f == 3 ? (c.t.fj ? 1800 : 1000) : 250;
        (c.asc, c.em) = Text.extent(title, c.f);
        c.em += c.asc;
        uint256 w = c.t.width;
        if (w > 340000) return _empty();
        uint256 k = (seed / 3) % 2;
        if (w <= 23000) {
            p = _grid(c, k);
        } else if (w < 52000 && k == 0) {
            p = _stack(c);
        } else if (w > 55000 && w < 150000 && k == 0) {
            p = _pair(c);
        }
        if (p.kind == 0) p = _edges(c);
    }

    // The least measure that accommodates n lines. This replaces a search
    // over hundreds of fractional point sizes at each candidate position.
    function least(Text.Run memory t, uint256 n) private pure returns (uint256) {
        if (n == 1) return t.width;
        uint256 l = t.maxWord;
        uint256 r = t.width;
        while (l < r) {
            uint256 m = (l + r) / 2;
            if (Text.count(t, m) <= n) r = m;
            else l = m + 1;
        }
        return l;
    }

    function _grid(Context memory c, uint256 k) private pure returns (Layout memory p) {
        uint256 cols = (c.t.width < 8800 ? 6 : c.t.width < 18500 ? 4 : 3) + k;
        uint256 gap = cols > 4 ? 7 * U : 11 * U;
        uint256 width = (W - gap * (cols - 1)) / cols;
        uint256 lead = max(c.em + 500, 9300);
        uint256 best;
        uint256 size;
        uint256 rows;
        uint256 height;
        for (uint256 n = 1; n <= min(c.t.n, 2); ++n) {
            uint256 z = min(95 * U, snap((width * E) / (least(c.t, n) + c.pad), U / 8));
            if (z < 24 * U) continue;
            uint256 lines = Text.count(c.t, limit(width, z, c.pad));
            uint256 ink = ((c.em + (lines - 1) * lead) * z) / E;
            uint256 count = max(3, min(19, (c.h + 8 * U) / (ink + 8 * U)));
            uint256 score = z * (1000 - 18 * n);
            if (ink * count + 5 * U * (count - 1) <= c.h && score > best) {
                best = score;
                size = z;
                rows = count;
                height = ink;
            }
        }
        if (size == 0) return _empty();
        string[] memory words = Text.balance(c.t, limit(width, size, c.pad));
        uint256 pitch = (c.h - height + ((rows - 1) / 2)) / (rows - 1);
        uint256 side = width + gap + U;
        p = Layout(
            1, c.f, P + side, P + pitch, W - 2 * side, c.h - 2 * pitch, new Line[](2 * (cols + rows - 2) * words.length)
        );
        uint256[] memory offset = new uint256[](words.length);
        for (uint256 i; i < words.length; ++i) {
            offset[i] = (width - (Text.measure(words[i], c.f) * size) / E) / 2;
        }
        uint256 ix;
        for (uint256 j; j < rows; ++j) {
            uint256 y = P + ((c.h - height) * j + (rows - 1) / 2) / (rows - 1);
            for (uint256 m; m < cols; ++m) {
                if (j != 0 && j + 1 != rows && m != 0 && m + 1 != cols) continue;
                uint256 x = P + m * (width + gap);
                for (uint256 i; i < words.length; ++i) {
                    p.lines[ix++] = Line(words[i], size, x + offset[i], y + (size * (c.asc + lead * i)) / E, 0);
                }
            }
        }
    }

    // Natural log multiplied by 1e6. The input scale cancels between
    // alternatives. Atanh expansion on [1,2) keeps the scoring deterministic
    // without fractional powers or storing an offchain solution.
    function ln(uint256 x) private pure returns (int256 out) {
        assembly ("memory-safe") {
            let k := 0
            if gt(x, 0xffffffff) {
                k := 32
            }
            if gt(shr(k, x), 0xffff) {
                k := add(k, 16)
            }
            if gt(shr(k, x), 0xff) {
                k := add(k, 8)
            }
            if gt(shr(k, x), 0xf) {
                k := add(k, 4)
            }
            if gt(shr(k, x), 3) {
                k := add(k, 2)
            }
            if gt(shr(k, x), 1) {
                k := add(k, 1)
            }
            let base := shl(k, 1)
            let z := div(mul(1000000, sub(x, base)), add(x, base))
            let z2 := div(mul(z, z), 1000000)
            let v := add(142857, div(mul(z2, 111111), 1000000))
            v := add(200000, div(mul(z2, v), 1000000))
            v := add(333333, div(mul(z2, v), 1000000))
            out := add(mul(k, 693147), add(mul(z, 2), div(mul(mul(2, z), div(mul(z2, v), 1000000)), 1000000)))
        }
    }

    // Position n centered lines. Rotations are around the computed baseline,
    // so renderers do not need a nested transform for every cell.
    struct Strip {
        uint256 x;
        uint256 y;
        uint256 w;
        int256 rot;
        uint256 asc;
        uint256 lead;
    }

    function _place(Layout memory p, uint256 at, string[] memory lines, uint256 size, Strip memory s)
        private
        pure
        returns (uint256)
    {
        for (uint256 i; i < lines.length; ++i) {
            uint256 textW = (Text.measure(lines[i], p.face) * size) / E;
            uint256 dx = (max(s.w, textW) - textW) / 2;
            uint256 dy = (size * (s.asc + s.lead * i)) / E;
            uint256 xx = s.rot == 0 ? s.x + dx : s.rot > 0 ? s.x - dy : s.x + dy;
            uint256 yy = s.rot == 0 ? s.y + dy : s.rot > 0 ? s.y + dx : s.y - dx;
            p.lines[at++] = Line(lines[i], size, xx, yy, s.rot);
        }
        return at;
    }

    // Upright stacks. At a fixed row count the score increases up to the
    // largest fitting heading. Test those endpoints and each change in count.
    function _stack(Context memory c) private pure returns (Layout memory p) {
        Option memory b;
        uint256 lead = max(c.em + 680, 9450);
        uint256 nMax = min(4, c.t.n);
        uint256[] memory need = new uint256[](nMax + 1);
        for (uint256 i = 1; i <= nMax; ++i) {
            need[i] = least(c.t, i) + c.pad;
        }
        for (uint256 w = 60 * U; w <= 106 * U; w += 2 * U) {
            uint256 z;
            uint256 nh;
            for (uint256 i = 1; i <= nMax; ++i) {
                uint256 cand = min(47 * U, snap((w * E) / need[i], HALF));
                if (cand > z) {
                    z = cand;
                    nh = i;
                }
                if (z == 47 * U) break;
            }
            if (z < 22 * U) continue;
            uint256 sh = (z * (c.em + lead * (nh - 1))) / E;
            int256 sx = 125 * int256(z);
            int256 sw = 24 * ln(W - 2 * (w + 13 * U));
            for (uint256 tn = 1; tn <= min(2, nMax); ++tn) {
                uint256 unit = c.em + (tn - 1) * lead;
                uint256 top = min(105 * U, min((W * E) / need[tn], (c.h * 2900) / unit));
                uint256 roof = c.h - 26 * U;
                if (top < 25 * U || sh > roof) continue;
                uint256 first = max(1, (roof - 2 * ((top * unit) / E) + 6 * U) / (sh + 6 * U));
                uint256 last = (roof - 2 * ((25 * U * unit) / E) + 6 * U) / (sh + 6 * U);
                // A change of count is evaluated in addition to the widest title.
                for (uint256 k = first; k <= last; ++k) {
                    uint256 ink = k * (sh + 6 * U) - 6 * U;
                    uint256 ts = snap(min(top, ((roof - ink) * E) / (2 * unit)), U);
                    if (ts < 25 * U || (tn > 1 && ts * need[tn - 1] <= W * E)) continue;
                    uint256 band = (ts * unit) / E;
                    uint256 rem = roof - 2 * band;
                    uint256 times = (rem + 6 * U) / (sh + 6 * U);
                    int256 score = 100 * ln(uint256(50 * int256(ts) + sx)) + sw + 5 * ln(rem) + 29
                        * ln(times * (sh + 6 * U) - 6 * U);
                    if (score > b.score) b = Option(ts, z, band, rem, w, times, sh, score);
                }
            }
        }
        if (b.side < 23 * U || b.repeats < 2) return _empty();
        string[] memory topLines = Text.balance(c.t, limit(W, b.top, c.pad));
        string[] memory sides = Text.balance(c.t, limit(b.border, b.side, c.pad));
        uint256 side = b.border + 13 * U;
        p = Layout(
            2,
            c.f,
            P + side,
            P + b.band + 13 * U,
            W - 2 * side,
            b.space,
            new Line[](2 * (topLines.length + sides.length * b.repeats))
        );
        uint256 ix;
        for (uint256 i; i < 2; ++i) {
            ix = _place(p, ix, topLines, b.top, Strip(P, P + i * (c.h - b.band), W, 0, c.asc, lead));
            for (uint256 j; j < b.repeats; ++j) {
                uint256 y = p.y + (j * (b.space - b.advance)) / (b.repeats - 1);
                ix = _place(p, ix, sides, b.side, Strip(P + i * (W - b.border), y, b.border, 0, c.asc, lead));
            }
        }
    }

    // Four reading directions. Test the maximum size for each line count,
    // the point at which the two type sizes coincide, and whole side repeats.
    function _edges(Context memory c) private pure returns (Layout memory p) {
        uint256 lead = max(c.em + 550, 9480);
        uint256 nMax = min(4, c.t.n);
        uint256[] memory need = new uint256[](nMax + 1);
        for (uint256 i = 1; i <= nMax; ++i) {
            need[i] = least(c.t, i) + c.pad;
        }
        Option memory b;
        for (uint256 tn = 1; tn <= nMax; ++tn) {
            uint256 unit = c.em + (tn - 1) * lead;
            uint256 top = snap(min(107 * U, min((W * E) / need[tn], (c.h * 2900) / unit)), HALF);
            if (top < 16 * U || (tn > 1 && top * need[tn - 1] <= W * E)) continue;
            for (uint256 n = 1; n <= min(4, nMax); ++n) {
                uint256 depth = c.em + (n - 1) * lead;
                if (21 * depth > 94 * E) continue;
                uint256 threshold = ((c.h - 26 * U) * E) / (need[n] + 2 * unit);
                for (uint256 attempt; attempt < 7; ++attempt) {
                    uint256 ts = attempt == 6 ? snap(threshold, HALF) : top - attempt * HALF;
                    if (attempt > 0 && ts >= top) continue;
                    if (ts < 16 * U || (tn > 1 && ts * need[tn - 1] <= W * E)) continue;
                    uint256 band = (ts * unit) / E;
                    uint256 rem = c.h - 2 * (band + 13 * U);
                    uint256 z = snap(min(min(ts, 91 * U), min((94 * U * E) / depth, (rem * E) / need[n])), HALF);
                    if (z < 21 * U || (n > 1 && z * need[n - 1] <= rem * E)) continue;
                    uint256 times = max(1, ((rem + 13 * U) * E) / (z * need[1] + 13 * U * E));
                    uint256 stop = n == 1 ? ((rem + 13 * U) * E) / (21 * U * need[1] + 13 * U * E) : 1;
                    for (uint256 copies = times; copies <= max(times, stop); ++copies) {
                        if (copies != times) {
                            z = snap(((rem + 13 * U - 13 * U * copies) * E) / (copies * need[1]), HALF);
                        }
                        if (z < 21 * U) break;
                        uint256 sz = (z * depth) / E;
                        uint256 span = (z * need[1]) / E;
                        uint256 fill = span * copies + 13 * U * (copies - 1);
                        int256 score = 100 * ln(ts * 58 + z * 78) + 20 * ln(W - 2 * (sz + 13 * U)) - 8 * ln(rem) + 50
                            * ln(ts / tn) + 36 * ln(fill / n);
                        if (score > b.score) b = Option(ts, z, band, rem, sz, copies, span, score);
                    }
                }
            }
        }
        if (b.top < 25 * U || Text.count(c.t, limit(b.space, b.side, c.pad)) > 2) return _empty();
        string[] memory topLines = Text.balance(c.t, limit(W, b.top, c.pad));
        string[] memory sides = Text.balance(c.t, limit(b.space, b.side, c.pad));
        uint256 side = b.border + 13 * U;
        p = Layout(
            3,
            c.f,
            P + side,
            P + b.band + 13 * U,
            W - 2 * side,
            b.space,
            new Line[](2 * (topLines.length + b.repeats * sides.length))
        );
        uint256 ix;
        for (uint256 i; i < 2; ++i) {
            ix = _place(p, ix, topLines, b.top, Strip(P, P + i * (c.h - b.band), W, 0, c.asc, lead));
            for (uint256 j; j < b.repeats; ++j) {
                uint256 shift = b.repeats == 1 ? 0 : (j * (b.space - b.advance)) / (b.repeats - 1);
                uint256 y = p.y + (i == 0 ? b.space - shift : shift);
                ix = _place(
                    p,
                    ix,
                    sides,
                    b.side,
                    Strip(
                        i == 0 ? P : R,
                        y,
                        b.repeats == 1 ? b.space : b.advance,
                        i == 0 ? int256(-90) : int256(90),
                        c.asc,
                        lead
                    )
                );
            }
        }
    }

    function _slice(bytes memory b, uint256 start, uint256 end) private pure returns (string memory) {
        bytes memory part = new bytes(end - start);
        assembly ("memory-safe") {
            mcopy(add(part, 32), add(add(b, 32), start), sub(end, start))
        }
        return string(part);
    }

    function _weak(bytes memory raw, uint256 end) private pure returns (bool) {
        uint256 word;
        for (uint256 j = end; j > 0 && raw[j - 1] != 0x20; --j) {
            if (end - j >= 4) return false;
            word |= uint256(uint8(raw[j - 1]) | 32) << ((end - j) * 8);
        }
        return word == 0x61 || word == 0x746865 || word == 0x6f66 || word == 0x6f6e || word == 0x616e64
            || word == 0x746f || word == 0x666f72 || word == 0x66726f6d || word == 0x74686174 || word == 0x616e
            || word == 0x77697468;
    }

    struct Fragment {
        Text.Run words;
        uint256 depth;
        uint256 step;
    }

    struct PairChoice {
        int256 best;
        uint256 index;
        uint256 top;
        uint256 side;
        bool wrap;
    }

    function _fragment(string memory s, uint256 f) private pure returns (Fragment memory t) {
        t.words = Text.parse(s, f, false);
        (uint256 a, uint256 d) = Text.extent(s, f);
        t.depth = a + d;
        t.step = max(9430, t.depth + 550);
    }

    // A valid candidate can lose to a wrapped pair. As in the browser, a
    // wrapped winner sends the entire title to the four-edge solver.
    function _searchPair(Context memory c, PairChoice memory best, Fragment memory a, Fragment memory d, uint256 j)
        private
        pure
    {
        uint256 both = a.depth + d.depth;
        uint256 sum = a.words.width + d.words.width;
        uint256 longest = max(a.words.maxWord, d.words.maxWord) + c.pad;
        int256 penalty = _weak(bytes(c.t.s), j) ? int256(8338161) : int256(0);
        uint256 first = min(86 * U, min((W * E) / longest, ((c.h / 2 - 28 * U) * E) / both));
        for (uint256 ts = snap(first, HALF); ts >= 18 * U; ts -= HALF) {
            uint256 lim = limit(W, ts, c.pad);
            uint256 u = Text.count(a.words, lim) - 1;
            uint256 v = Text.count(d.words, lim) - 1;
            uint256 depth = both + u * a.step + v * d.step;
            if (depth * ts > (c.h / 2 - 28 * U) * E) continue;
            uint256 hh = c.h - 28 * U - (ts * depth) / E;
            uint256 z = snap(min(78 * U, min(ts, min((hh * E) / longest, (171 * U * E) / both))), HALF);
            uint256 sideLines;
            uint256 ww;
            // Line count is monotone, so the highest fitting side can be found
            // by bisection. Test the upper bound first (often already fits).
            uint256 lo = 32;
            uint256 hi = z / HALF;
            while (lo <= hi) {
                uint256 mid = hi == z / HALF ? hi : (lo + hi + 1) / 2;
                uint256 l = limit(hh, mid * HALF, c.pad);
                uint256 e = Text.count(a.words, l) - 1;
                uint256 g = Text.count(d.words, l) - 1;
                uint256 width = ((both + e * a.step + g * d.step) * mid * HALF) / E;
                if (width <= 171 * U) {
                    sideLines = e + g + 2;
                    ww = 324 * U - width;
                    z = mid * HALF;
                    lo = mid + 1;
                } else {
                    hi = mid - 1;
                }
            }
            if (sideLines > 0) {
                int256 score = 100 * ln(ts * 60 + z * 70) + 19 * ln(ww) - 8 * ln(hh) + 28 * ln((sum * ts) / (2 + u + v))
                    + 32 * ln((sum * z) / sideLines) - penalty;
                if (score > best.best) {
                    best.best = score;
                    best.index = j;
                    best.top = ts;
                    best.side = z;
                    best.wrap = u + v > 0 || sideLines > 2;
                }
            }
            if (best.top > ts + 12 * U) break;
        }
    }

    function _pair(Context memory c) private pure returns (Layout memory p) {
        bytes memory b = bytes(c.t.s);
        PairChoice memory best;
        for (uint256 j = 1; j < b.length; ++j) {
            if (b[j] != 0x20) continue;
            string memory a = _slice(b, 0, j);
            uint256 l = Text.measure(a, c.f);
            if (l * 100 < c.t.width * 32 || l * 100 > c.t.width * 66) continue;
            string memory d = _slice(b, j + 1, b.length);
            uint256 r = Text.measure(d, c.f);
            if (min(l, r) * 100 < max(l, r) * 56) continue;
            _searchPair(c, best, _fragment(a, c.f), _fragment(d, c.f), j);
        }
        uint256 pos = best.index;
        uint256 top = best.top;
        uint256 side = best.side;
        if (pos == 0 || best.wrap || side < 25 * U) return _empty();
        string memory first = _slice(b, 0, pos);
        string memory second = _slice(b, pos + 1, b.length);
        (uint256 aa, uint256 ad) = Text.extent(first, c.f);
        (uint256 ba, uint256 bd) = Text.extent(second, c.f);
        uint256 left = (side * (aa + ad)) / E + 14 * U;
        uint256 above = (top * (aa + ad)) / E + 14 * U;
        uint256 below = (top * (ba + bd)) / E + 14 * U;
        p = Layout(
            4, c.f, P + left, P + above, W - left - 14 * U - (side * (ba + bd)) / E, c.h - above - below, new Line[](4)
        );
        string[] memory str = new string[](1);
        for (uint256 i; i < 2; ++i) {
            str[0] = i == 0 ? first : second;
            _place(p, i * 2, str, top, Strip(P, i == 0 ? P : p.y + p.h + 14 * U, W, 0, i == 0 ? aa : ba, 0));
            _place(
                p,
                i * 2 + 1,
                str,
                side,
                Strip(
                    i == 0 ? P : R,
                    i == 0 ? p.y + p.h : p.y,
                    p.h,
                    i == 0 ? int256(-90) : int256(90),
                    i == 0 ? aa : ba,
                    0
                )
            );
        }
    }
}
