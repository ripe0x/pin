// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {LibString} from "solady/src/utils/LibString.sol";

/// @notice The nine automatic, uncolored table layouts from TBD's nested.mjs.
/// @dev The PRNG is only a visual sequence. The seed is the same ASCII string
/// as in the playground, including its "0x" prefix and leading zeroes.
contract SilverFrames {
    enum Style { Joints, Stacks, Inlay, Partitions, Fold, Courts, Steps, Pinwheel, Registers }

    struct Sequence { uint256 state; }
    struct Design {
        Style style;
        uint256 density;
        uint256 start;
        bool flip;
        bool reverse;
        uint256 offset;
        uint256 variant;
        uint256 balance;
        uint256 key;
    }
    struct Box { uint256 x; uint256 y; uint256 w; uint256 h; }
    struct Panel {
        bytes data;
        uint256 cursor;
        Sequence rng;
        uint256 side;
        uint256 index;
        bool rev;
        bool inv;
    }

    /// @return join 0 caps, 1 sides, 2 left, 3 right
    /// @return edges North, east, south, west. Each begins with 3 bytes:
    /// length, depth, thickness. Each following 6-byte record contains
    /// x, y, width, height, lip, child count. Children immediately follow
    /// their inset and use absolute edge coordinates. Ordinary cells have
    /// zero lip and zero children.
    function frame(string calldata seed, uint256 id)
        external pure returns (uint256 join, bytes[4] memory edges)
    {
        Design memory d;
        string memory number = LibString.toString(id);
        uint256 prefix = _hash(2166136261, bytes(seed));
        uint256 phase = _roll(Sequence(_hash(prefix, "/edge")), 9);
        d.style = Style((phase + id % 9) % 9);
        string[9] memory names = [
            "Joints", "Stacks", "Inlay", "Partitions", "Fold",
            "Courts", "Steps", "Pinwheel", "Registers"
        ];
        d.key = _hash(prefix, abi.encodePacked("/nested/", number, "/", names[uint256(d.style)]));
        Sequence memory r = Sequence(d.key);
        Sequence memory form = Sequence(_hash(prefix, abi.encodePacked("/compose/", number)));
        d.density = _roll(r, 3);
        d.start = _roll(r, 4);
        d.flip = _coin(r);
        d.reverse = _coin(r);
        d.offset = _roll(r, 3);
        d.variant = _roll(form, 4);
        d.balance = _roll(form, 4);
        // The JS object literal consumes all four draws, even though only
        // the choice for the current style is used.
        uint256 spin = d.flip ? 2 : 3;
        join = spin;
        uint256 partition = _roll(r, 3);
        bool joints = _coin(r);
        bool stacks = _coin(r);
        bool registers = _coin(r);
        if (d.style == Style.Partitions) join = partition == 2 ? spin : partition;
        else if (d.style == Style.Joints) join = joints ? 0 : 1;
        else if (d.style == Style.Stacks) join = stacks ? 1 : 0;
        else if (d.style == Style.Registers) join = registers ? 0 : 1;
        else if (d.style == Style.Courts) join = 0;
        for (uint256 i; i < 4; ++i) edges[i] = _edge(d, i, join, _roll(r, 3));
    }

    // FNV-1a and Mulberry32, preserving Math.imul and >>> truncation.
    function _hash(uint256 h, bytes memory s) private pure returns (uint256) {
        unchecked {
            for (uint256 i; i < s.length; ++i) {
                h = ((h ^ uint8(s[i])) * 16777619) & 0xffffffff;
            }
            return h;
        }
    }

    function _roll(Sequence memory seq, uint256 n) private pure returns (uint256) {
        unchecked {
            uint256 t = (seq.state + 0x6D2B79F5) & 0xffffffff;
            seq.state = t;
            t = ((t ^ (t >> 15)) * (t | 1)) & 0xffffffff;
            t ^= (t + (t ^ (t >> 7)) * (t | 61)) & 0xffffffff;
            return ((t ^ (t >> 14)) * n) >> 32;
        }
    }

    function _coin(Sequence memory r) private pure returns (bool) {
        return _roll(r, 2) != 0;
    }

    function _edge(Design memory d, uint256 i, uint256 join, uint256 jitter)
        private pure returns (bytes memory)
    {
        // Four (depth, thickness) pairs per style, before rotation.
        bytes memory sizes = hex"0611040c0611040c"
            hex"040d0613040d0613" hex"0613030a050f030a" hex"0613030a040d0510"
            hex"05100510030a030a" hex"0715030a0715030a" hex"0612040d0612040d"
            hex"0510051005100510" hex"030a0715030a040c";
        // Each tilt is offset by 4, so all intermediate arithmetic is unsigned.
        bytes16 tilt = hex"06020501040404040805000301080204";
        Panel memory p;
        p.side = i;
        p.index = (i + d.start) % 4;
        p.rev = d.reverse;
        p.rng = Sequence(_hash(d.key, abi.encodePacked("/", bytes1(uint8(48 + i)))));
        uint256 at = uint256(d.style) * 8 + 2 * p.index;
        uint256 k = uint8(sizes[at]);
        uint256 t = uint256(uint8(sizes[at + 1])) + 2 * (i % 2) + jitter
            + uint8(tilt[4 * d.balance + p.index]) - 6;
        uint256 len = ((i % 2 == 1 ? join == 0 : join == 1) ? 20 : 24) + 2 * d.density;
        // At most 28*7 unit cells with two additional inset records, plus
        // 32 bytes of slack for the last packed memory write.
        p.data = new bytes(3 + 6 * (28 * 7 + 2) + 32);
        p.data[0] = bytes1(uint8(len));
        p.data[1] = bytes1(uint8(k));
        p.data[2] = bytes1(uint8(t < 7 ? 7 : t > 24 ? 24 : t));
        p.cursor = 3;
        Box memory box = Box(0, 0, len, k);
        if (d.style == Style.Partitions) _partitions(p, box, d);
        else if (d.style == Style.Fold) _fold(p, box, d);
        else if (d.style == Style.Courts) _courts(p, box, d);
        else if (d.style == Style.Pinwheel) _pinwheel(p, box, d);
        else if (d.style == Style.Joints) _joints(p, box, d);
        else if (d.style == Style.Stacks) _stacks(p, box, d);
        else if (d.style == Style.Steps) _steps(p, box, d);
        else if (d.style == Style.Registers) _registers(p, box, d);
        else _inlay(p, box, d);
        return _finish(p, len, k);
    }

    function _finish(Panel memory p, uint256 len, uint256 depth) private pure returns (bytes memory data) {
        data = p.data;
        bool rev = p.rev != (p.side >= 2);
        bool inv = p.inv != (p.side == 1 || p.side == 2);
        uint256 end = p.cursor;
        assembly ("memory-safe") {
            mstore(data, end)
            if or(rev, inv) {
                let last := add(add(data, 32), end)
                for { let a := add(data, 35) } lt(a, last) { a := add(a, 6) } {
                    let cell := mload(a)
                    if rev { mstore8(a, sub(sub(len, byte(2, cell)), byte(0, cell))) }
                    if inv { mstore8(add(a, 1), sub(sub(depth, byte(3, cell)), byte(1, cell))) }
                }
            }
        }
    }

    function _pane(Panel memory p, Box memory b) private pure {
        _record(p, b.x, b.y, b.w, b.h);
    }

    function _record(Panel memory p, uint256 x, uint256 y, uint256 w, uint256 h) private pure {
        bytes memory data = p.data;
        uint256 pos = p.cursor;
        assembly ("memory-safe") {
            let a := add(add(data, 32), pos)
            mstore(a, or(or(shl(248, x), shl(240, y)), or(shl(232, w), shl(224, h))))
        }
        unchecked { p.cursor = pos + 6; }
    }

    function _begin(Panel memory p, Box memory b, uint256 lip) private pure returns (uint256 i) {
        i = p.cursor;
        _pane(p, b);
        p.data[i + 4] = bytes1(uint8(lip));
    }

    function _end(Panel memory p, uint256 i) private pure {
        // Only called for panels with at least two resulting panes.
        p.data[i + 5] = bytes1(uint8((p.cursor - i) / 6 - 1));
    }

    // Round nearest, ties upward. All panel dimensions and weights are small.
    function _round(uint256 n, uint256 d) private pure returns (uint256) {
        unchecked { return (n + d / 2) / d; }
    }

    function _tiles(Panel memory p, Box memory b, uint256 cols, uint256 rows) private pure {
        unchecked {
            if (cols > b.w) cols = b.w;
            if (rows > b.h) rows = b.h;
            uint256 y;
            for (uint256 j = 1; j <= rows; ++j) {
                uint256 endY = _round(b.h * j, rows);
                uint256 x;
                for (uint256 i = 1; i <= cols; ++i) {
                    uint256 endX = _round(b.w * i, cols);
                    _record(p, b.x + x, b.y + y, endX - x, endY - y);
                    x = endX;
                }
                y = endY;
            }
        }
    }

    // For weighted strips, always leave room for at least one unit per
    // remaining section. A trailing zero terminates the weights.
    function _parts(Box memory b, uint256[6] memory weights) private pure returns (Box[6] memory result) {
        unchecked {
            uint256 count;
            uint256 total;
            while (count < 6 && weights[count] != 0) total += weights[count++];
            uint256 used;
            uint256 done;
            for (uint256 i; i < count; ++i) {
                done += weights[i];
                uint256 end = _round(b.w * done, total);
                uint256 max = b.w - count + i + 1;
                if (end <= used) end = used + 1;
                if (end > max) end = max;
                result[i] = Box(b.x + used, b.y, end - used, b.h);
                used = end;
            }
        }
    }

    function _cut(Box memory b, bool along, uint256 first, uint256 second)
        private pure returns (Box memory a, Box memory c)
    {
        unchecked {
            uint256 span = along ? b.w : b.h;
            uint256 at = _round(span * first, first + second);
            if (at == 0) at = 1;
            if (at >= span) at = span - 1;
            if (along) return (Box(b.x,b.y,at,b.h), Box(b.x+at,b.y,b.w-at,b.h));
            return (Box(b.x,b.y,b.w,at), Box(b.x,b.y+at,b.w,b.h-at));
        }
    }

    function _trim(Box memory b, bool along)
        private pure returns (Box memory a, Box memory middle, Box memory c)
    {
        unchecked {
            if (along) return (
                Box(b.x,b.y,1,b.h), Box(b.x+1,b.y,b.w-2,b.h), Box(b.x+b.w-1,b.y,1,b.h)
            );
            return (Box(b.x,b.y,b.w,1), Box(b.x,b.y+1,b.w,b.h-2), Box(b.x,b.y+b.h-1,b.w,1));
        }
    }

    function _split(Panel memory p, Box memory b, uint256 n) private pure {
        if (b.h < 2) { _tiles(p, b, n, 1); return; }
        (Box memory a, Box memory c) = _cut(b, false, _coin(p.rng) ? 1 : 2, 1);
        if (_coin(p.rng)) { _pane(p,a); _tiles(p,c,n,1); }
        else { _tiles(p,a,n,1); _pane(p,c); }
    }

    function _inset(Panel memory p, Box memory b, uint256 level) private pure {
        if (b.w < 3 || b.h < 3) { _split(p,b,level+2); return; }
        (Box memory a, Box memory m, Box memory c) = _trim(b,false);
        (Box memory l, Box memory core, Box memory h) = _trim(m,true);
        _pane(p,a); _pane(p,l); _pane(p,h); _pane(p,c);
        if (level > 1 && core.w >= 5 && core.h >= 3) _inset(p,core,level-2);
        else if (level > 0 && core.w >= 3) _tiles(p,core,level+1,1);
        else _pane(p,core);
    }

    function _divide(Panel memory p, Box memory b, uint256 steps, bool along) private pure {
        if (steps == 0 || b.w*b.h <= 2) { _pane(p,b); return; }
        if ((along ? b.w : b.h) < 2) along = !along;
        uint256 wa = 1 + _roll(p.rng,3);
        uint256 wb = 1 + _roll(p.rng,3);
        (Box memory a, Box memory c) = _cut(b,along,wa,wb);
        if (a.w*a.h >= c.w*c.h) (a,c) = (c,a);
        if (steps > 2 && _coin(p.rng)) _divide(p,a,steps-2,!along);
        else _pane(p,a);
        _divide(p,c,steps-1,!along);
    }

    function _partitions(Panel memory p, Box memory b, Design memory d) private pure {
        uint256[6] memory w;
        w[0] = 5 + _roll(p.rng,4);
        w[1] = 3 + _roll(p.rng,3);
        w[2] = 6 + _roll(p.rng,4);
        w[3] = 2 + _roll(p.rng,2);
        w[4] = 5 + _roll(p.rng,3);
        Box[6] memory parts = _parts(b,w);
        uint256 pos = _roll(p.rng,5);
        for (uint256 j; j < 5; ++j) {
            uint256 mode = (j + pos) % 5;
            if (mode == 0) _pane(p,parts[j]);
            else if (mode == 1) _split(p,parts[j],2+d.density);
            else if (mode == 2) _divide(p,parts[j],3+d.density*2,false);
            else if (mode == 3) {
                uint256 cols = 1 + _roll(p.rng,2);
                _tiles(p,parts[j],cols,1+_roll(p.rng,2));
            } else _divide(p,parts[j],2+d.density,true);
        }
        p.rev = _coin(p.rng);
        p.inv = _coin(p.rng);
    }

    function _fold(Panel memory p, Box memory b, Design memory d) private pure {
        Box[6] memory parts = _parts(b,[7+d.offset+d.variant*2,5+_roll(p.rng,4),4,3,2,1+d.density]);
        _pane(p,parts[0]);
        _tiles(p,parts[1],1,2);
        _split(p,parts[2],2);
        if (p.index < 2) {
            _tiles(p,parts[3],2,2+d.density);
            _tiles(p,parts[4],1+d.density,b.h);
            _tiles(p,parts[5],1+d.density,1);
        } else {
            _pane(p,parts[3]);
            _tiles(p,parts[4],1,2+d.density);
            _tiles(p,parts[5],2,1);
        }
        p.rev = p.index % 2 == 1;
        p.inv = d.flip;
    }

    function _courts(Panel memory p, Box memory b, Design memory d) private pure {
        uint256 w1 = 8+d.variant*2+_roll(p.rng,3);
        uint256 w3 = 6+_roll(p.rng,3);
        Box[6] memory parts = _parts(b,[3+d.offset,w1,2,w3,3,0]);
        _pane(p,parts[0]);
        uint256 at;
        if (b.h >= 5) at = _begin(p,parts[1],3);
        _inset(p,parts[1],d.density);
        if (at != 0) _end(p,at);
        _tiles(p,parts[2],1,2+d.density);
        if (b.h >= 5 && d.variant != 1) _inset(p,parts[3],d.density+1);
        else _split(p,parts[3],d.density+2);
        _tiles(p,parts[4],1+d.density,1);
        p.rev = p.side % 2 == 0 ? d.flip : d.reverse;
    }

    function _spiral(Panel memory p, Box memory b, uint256 steps) private pure {
        if (b.w < 3 || b.h < 3) { _split(p,b,2); return; }
        unchecked {
            uint256 dx = b.w < 4 ? 1 : b.w / 4;
            uint256 dy = b.h < 4 ? 1 : b.h / 4;
            _record(p,b.x,b.y,b.w-dx,dy);
            _record(p,b.x+b.w-dx,b.y,dx,b.h-dy);
            _record(p,b.x+dx,b.y+b.h-dy,b.w-dx,dy);
            _record(p,b.x,b.y+dy,dx,b.h-dy);
            Box memory core = Box(b.x+dx,b.y+dy,b.w-2*dx,b.h-2*dy);
            if (steps > 0) _spiral(p,core,steps-1);
            else _pane(p,core);
        }
    }

    function _pinwheel(Panel memory p, Box memory b, Design memory d) private pure {
        bytes20 table = hex"08020605030a0404030605030b04010504030902";
        uint256[6] memory w;
        for (uint256 j; j < 5; ++j) w[j] = uint8(table[d.variant*5+j]) + _roll(p.rng,3);
        Box[6] memory parts = _parts(b,w);
        if (d.variant == 3 && p.index % 2 == 1) _divide(p,parts[0],2+d.density,false);
        else _spiral(p,parts[0],d.density > 1 ? 1 : 0);
        if (d.variant == 1) _split(p,parts[1],2+d.density);
        else _tiles(p,parts[1],1,1+d.density);
        _pane(p,parts[2]);
        if (d.variant == 1 || (d.variant == 2 && p.index % 2 == 1)) _tiles(p,parts[3],1,d.density+2);
        else {
            uint256 at;
            if (d.variant == 3) at = _begin(p,parts[3],2);
            _spiral(p,parts[3],d.density);
            if (at != 0) _end(p,at);
        }
        _tiles(p,parts[4],d.density+1,1);
        p.rev = d.flip;
        p.inv = d.reverse;
    }

    function _joints(Panel memory p, Box memory b, Design memory d) private pure {
        uint256 w0 = 5+_roll(p.rng,3);
        Box[6] memory parts = _parts(b,[w0,11+d.offset,4+_roll(p.rng,2),0,0,0]);
        (Box memory u, Box memory v) = _cut(parts[0],false,2,1);
        uint256 at;
        if (d.variant > 1) at = _begin(p,u,2);
        _tiles(p,u,2+d.density,2+d.density);
        if (at != 0) _end(p,at);
        _tiles(p,v,1+d.density,1);
        (Box memory a, Box memory m, Box memory c) = _trim(parts[1],false);
        _pane(p,a); _pane(p,c);
        if (d.density > 0) _split(p,m,d.density+1);
        else _pane(p,m);
        (Box memory l, Box memory h) = _cut(parts[2],true,1,3);
        _tiles(p,l,1,2+d.density);
        _divide(p,h,2+d.density,false);
        p.rev = p.index % 2 == 0 ? d.flip : !d.flip;
    }

    function _stacks(Panel memory p, Box memory b, Design memory d) private pure {
        (Box memory outer, Box memory middle, Box memory inner) = _trim(b,false);
        Box[6] memory parts = _parts(outer,[uint256(4),6+d.offset,1,6,4,0]);
        for (uint256 j; j < 5; ++j) _tiles(p,parts[j],j == 1 ? 3+d.density : 1,1);
        uint256 w0 = 5+_roll(p.rng,4);
        parts = _parts(middle,[w0,2+_roll(p.rng,3),4+d.variant,3+d.offset,3,0]);
        _pane(p,parts[0]);
        _tiles(p,parts[1],1,2+d.density);
        if (b.h > 4 && d.variant == 3) {
            uint256 at = _begin(p,parts[2],2);
            _divide(p,parts[2],3+d.density,false);
            _end(p,at);
        } else _split(p,parts[2],2+d.density);
        _tiles(p,parts[3],2+d.density,1);
        _pane(p,parts[4]);
        parts = _parts(inner,[uint256(1),8+_roll(p.rng,6),2,3,0,0]);
        for (uint256 j; j < 4; ++j) _tiles(p,parts[j],j == 3 ? 2+d.density : 1,1);
        p.rev = p.side % 2 == 1 ? d.flip : d.reverse;
        p.inv = p.side % 2 == 0;
    }

    function _steps(Panel memory p, Box memory b, Design memory d) private pure {
        Box memory gap = b;
        for (uint256 s; s < b.h - 1; ++s) {
            uint256 step = 1+(s+d.variant)%3+_roll(p.rng,2);
            (Box memory head, Box memory tail) = _cut(gap,true,step,gap.w-step);
            if (d.density > 0 && s % 2 == 0) _tiles(p,head,1,d.density+1);
            else _pane(p,head);
            Box memory bar;
            (bar,gap) = _cut(tail,false,1,tail.h-1);
            if (d.density > 0) {
                (Box memory rest, Box memory end) = _cut(bar,true,bar.w-(2+d.density),2+d.density);
                _pane(p,rest);
                _tiles(p,end,1+d.density,1);
            } else _pane(p,bar);
        }
        _tiles(p,gap,1+d.density,1);
        p.rev = d.flip;
        p.inv = d.reverse;
    }

    function _registers(Panel memory p, Box memory b, Design memory d) private pure {
        uint256 w0 = 6+_roll(p.rng,4);
        uint256 w2 = 3+d.variant+_roll(p.rng,2);
        Box[6] memory parts = _parts(b,[w0,3+d.density,w2,5+_roll(p.rng,2),3,0]);
        if (b.h > 4) {
            (Box memory s, Box memory blank) = _cut(parts[0],false,1,3);
            _tiles(p,s,3+d.density,1); _pane(p,blank);
            _tiles(p,parts[1],3+d.density,1);
            _split(p,parts[2],2+d.density);
            _tiles(p,parts[3],1,b.h-2+d.density);
        } else {
            _pane(p,parts[0]); _tiles(p,parts[1],2+d.density,1);
            _tiles(p,parts[2],1,2+d.density);
            _divide(p,parts[3],2+d.density,false);
        }
        _pane(p,parts[4]);
        p.rev = p.index % 2 == 0 ? d.flip : !d.flip;
        p.inv = d.reverse;
    }

    function _inlay(Panel memory p, Box memory b, Design memory d) private pure {
        uint256 w1 = 13+_roll(p.rng,4);
        Box[6] memory parts = _parts(b,[5+d.offset,w1,4+_roll(p.rng,2),0,0,0]);
        _split(p,parts[0],2+d.density);
        (Box memory s, Box memory m, Box memory e) = _trim(parts[1],false);
        (Box memory l, Box memory core, Box memory r) = _trim(m,true);
        _pane(p,s); _pane(p,l); _pane(p,r); _pane(p,e);
        (Box memory h, Box memory g) = _cut(core,true,3+_roll(p.rng,3),2);
        if (b.h > 3) {
            uint256 at = _begin(p,h,3);
            _divide(p,h,3+d.density*2,false);
            _end(p,at);
            at = _begin(p,g,2);
            _tiles(p,g,2+d.density,1+d.density);
            _end(p,at);
        } else {
            _tiles(p,h,2+d.density,1);
            _tiles(p,g,2+d.density,1+d.density);
        }
        if (d.variant == 1) _split(p,parts[2],d.density+1);
        else _pane(p,parts[2]);
        p.rev = _coin(p.rng);
        p.inv = p.index % 2 == 1;
    }
}
