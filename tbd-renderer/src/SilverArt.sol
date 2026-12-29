// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {LibString} from "solady/src/utils/LibString.sol";

interface ISilverFrames {
    function frame(string calldata seed, uint256 id) external pure returns (uint256 join, bytes[4] memory edges);
}

interface ISilverType {
    function validate(string calldata title, string calldata artist) external pure;
    function layout(string calldata title, string calldata artist, uint256 id, uint256[4] calldata thickness, uint256[4] calldata box)
        external pure returns (uint256 foot, string memory text);
}

/// @notice Draws the uncolored TBD card from its project data and edition number.
/// @dev The two stateless modules are fixed at deployment. No SVGs are stored.
contract SilverArt {
    ISilverFrames public immutable frames;
    ISilverType public immutable typography;

    constructor(ISilverFrames frames_, ISilverType typography_) {
        require(address(frames_).code.length != 0 && address(typography_).code.length != 0);
        frames = frames_;
        typography = typography_;
    }

    struct Rect { uint256 x; uint256 y; uint256 r; uint256 b; }
    struct Paths {
        string light;
        string dark;
        bytes inset;
        bytes rim;
        uint256 insetLen;
        uint256 rimLen;
    }

    function svg(string memory seed, string memory title, string memory artist, uint256 id)
        external view returns (string memory)
    {
        require(bytes(seed).length <= 66 && id > 0);
        (uint256 join, bytes[4] memory edges) = frames.frame(seed, id);
        uint256[4] memory widths;
        uint256 count = 8; // Four sides, central well, title and two credits.
        for (uint256 i; i < 4; ++i) {
            widths[i] = uint8(edges[i][2]);
            count += (edges[i].length - 3) / 6;
        }
        Paths memory p;
        // Each corner path uses 4 commands and up to 4 four-digit coordinates.
        p.inset = new bytes(count * 20);
        p.rim = new bytes(count * 20);
        Rect memory center = _border(p, join, widths, edges);
        uint256[4] memory box = [center.x+7, center.y+7, center.r-7, center.b-7];
        (uint256 foot, string memory text) = typography.layout(
            bytes(title).length == 0 ? "Untitled" : title,
            bytes(artist).length == 0 ? "Anon" : artist, id, widths, box
        );
        uint256 split = box[0] + _round((box[2]-box[0]-3)*72, 100);
        _recess(p, Rect(box[0],box[1],box[2],foot-3));
        _recess(p, Rect(box[0],foot,split,box[3]));
        _recess(p, Rect(split+3,foot,box[2],box[3]));
        return _assemble(p, text);
    }

    function _assemble(Paths memory p, string memory text) private pure returns (string memory) {
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 520" width="1200" height="1560">',
            '<rect width="400" height="520" fill="#c0c0c0"/>',
            '<path fill="#fff" d="', p.light, '"/><path fill="#111" d="', p.dark, '"/>',
            '<g transform="scale(.5)" stroke-width="2" fill="none" stroke-linecap="square">',
            '<path stroke="#111" d="', _finish(p.inset,p.insetLen), '"/>',
            '<path stroke="#fff" d="', _finish(p.rim,p.rimLen), '"/></g>',
            '<g fill="#000080" text-anchor="middle" font-family="Times New Roman,Liberation Serif,Times,serif">',
            text, '</g></svg>'
        );
    }

    function _round(uint256 a, uint256 b) private pure returns (uint256) { return (a+b/2)/b; }

    function _border(Paths memory p, uint256 join, uint256[4] memory w, bytes[4] memory edges)
        private pure returns (Rect memory center)
    {
        _raise(p, Rect(0,0,400,520), 6);
        uint256 l = 14 + _round(372*w[3],100);
        uint256 r = 386 - _round(372*w[1],100);
        uint256 t = 14 + _round(492*w[0],100);
        uint256 b = 506 - _round(492*w[2],100);
        bool nw = join == 0 || join == 3;
        bool ne = join == 0 || join == 2;
        _side(p, edges[0], false, Rect(nw?10:l,10,ne?390:r,t-4));
        _side(p, edges[1], true,  Rect(r+4,ne?t:10,390,nw?b:510));
        _side(p, edges[2], false, Rect(ne?10:l,b+4,nw?390:r,510));
        _side(p, edges[3], true,  Rect(10,nw?t:10,l-4,ne?b:510));
        center = Rect(l,t,r,b);
        _well(p,center,3);
    }

    struct Panel {
        Rect rect;
        uint256 x;
        uint256 y;
        uint256 w;
        uint256 h;
        uint256 gap;
    }

    function _side(Paths memory p, bytes memory data, bool vertical, Rect memory rect) private pure {
        uint256 w = uint8(data[0]);
        uint256 h = uint8(data[1]);
        Panel memory out = Panel(_well(p,rect,2),0,0,w,h,h>2 || w>18 ? 1 : 2);
        Panel memory inner;
        uint256 left;
        for (uint256 pos = 3; pos < data.length; pos += 6) {
            uint256 x = uint8(data[pos]);
            uint256 y = uint8(data[pos+1]);
            w = uint8(data[pos+2]);
            h = uint8(data[pos+3]);
            uint256 lip = uint8(data[pos+4]);
            Rect memory cell = _place(left == 0 ? out : inner,x,y,w,h,vertical);
            if (lip == 0) {
                _recess(p,cell);
                if (left != 0) --left;
            } else {
                // Insets in the nine motifs are always one level deep.
                require(left == 0);
                inner = Panel(_well(p,cell,lip),x,y,w,h,h>2 || w>18 ? 1 : 2);
                left = uint8(data[pos+5]);
            }
        }
        require(left == 0);
    }

    function _place(Panel memory a, uint256 x, uint256 y, uint256 w, uint256 h, bool vertical)
        private pure returns (Rect memory)
    {
        x -= a.x;
        y -= a.y;
        uint256 cols = a.w;
        uint256 rows = a.h;
        if (vertical) (x,y,w,h,cols,rows) = (y,x,h,w,rows,cols);
        Rect memory base = a.rect;
        uint256 dx = base.r-base.x-a.gap;
        uint256 dy = base.b-base.y-a.gap;
        return Rect(base.x+_round(x*dx,cols)+a.gap,base.y+_round(y*dy,rows)+a.gap,
                    base.x+_round((x+w)*dx,cols),base.y+_round((y+h)*dy,rows));
    }

    function _well(Paths memory p, Rect memory a, uint256 lip) private pure returns (Rect memory) {
        _recess(p,a);
        _raise(p,Rect(a.x+1,a.y+1,a.r-1,a.b-1),lip);
        return Rect(a.x+1+lip,a.y+1+lip,a.r-1-lip,a.b-1-lip);
    }

    function _raise(Paths memory p, Rect memory a, uint256 w) private pure {
        string memory x = LibString.toString(a.x);
        string memory y = LibString.toString(a.y);
        string memory r = LibString.toString(a.r);
        string memory b = LibString.toString(a.b);
        string memory v = LibString.toString(w);
        p.light = string.concat(p.light,'M',x,' ',b,'V',y,'H',r,'l-',v,' ',v,
                               'H',LibString.toString(a.x+w),'V',LibString.toString(a.b-w),'Z');
        p.dark = string.concat(p.dark,'M',r,' ',y,'V',b,'H',x,'l',v,'-',v,
                              'H',LibString.toString(a.r-w),'V',LibString.toString(a.y+w),'Z');
    }

    function _recess(Paths memory p, Rect memory a) private pure {
        uint256 x = a.x*2+1;
        uint256 y = a.y*2+1;
        uint256 r = a.r*2-1;
        uint256 b = a.b*2-1;
        p.insetLen = _corner(p.inset,p.insetLen,x,b,y,r);
        p.rimLen = _corner(p.rim,p.rimLen,r,y,b,x);
    }

    // Write the two short paths for each cell directly into the final buffers.
    // Bounds are checked for the longest command, M9999 9999V9999H9999.
    function _corner(bytes memory dst, uint256 pos, uint256 a, uint256 b, uint256 c, uint256 d)
        private pure returns (uint256 end)
    {
        require(pos + 20 <= dst.length && (a | b | c | d) < 2048);
        assembly ("memory-safe") {
            function write(q,n) -> next {
                if gt(n,999) { mstore8(q,add(48,div(n,1000))) q := add(q,1) }
                if gt(n,99) { mstore8(q,add(48,mod(div(n,100),10))) q := add(q,1) }
                if gt(n,9) { mstore8(q,add(48,mod(div(n,10),10))) q := add(q,1) }
                mstore8(q,add(48,mod(n,10)))
                next := add(q,1)
            }
            let base := add(dst,32)
            let q := add(base,pos)
            mstore8(q,77)
            q := write(add(q,1),a)
            mstore8(q,32)
            q := write(add(q,1),b)
            mstore8(q,86)
            q := write(add(q,1),c)
            mstore8(q,72)
            end := sub(write(add(q,1),d),base)
        }
    }

    function _finish(bytes memory dst, uint256 n) private pure returns (string memory) {
        require(n <= dst.length);
        assembly ("memory-safe") { mstore(dst,n) }
        return string(dst);
    }
}
