// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {LibString} from "solady/src/utils/LibString.sol";

/// @notice Deterministic typography for the silver edition card.
/// @dev Words use thousandths of an em. Title heights and widths use fixed-point
///      integers. The viewer draws explicit lines, never measures or fits them.
contract SilverType {
    using LibString for uint256;

    error InvalidText();

    // One five-byte record per Latin-1 scalar, beginning at U+0020.
    // [bold advance, italic advance, rough artist width] = [u16,u16,u8].
    // The first two match the reference's NFD-base-letter lookup. Zero in
    // bold means the fallback is 700 for title sizing and 1000 for wrapping.
    bytes private constant METRICS =
        hex"00fa00fa1e014d014d1e022c01a44401f401f44401f401f44403e803415b0341030a44011600d61e014d014d44014d014d4401f401f444000002a344"
        hex"00fa00fa1e014d014d4400fa00fa1e011601164401f401f43201f401f43201f401f43201f401f43201f401f43201f401f43201f401f43201f401f432"
        hex"01f401f43201f401f432014d014d1e014d014d1e000002a344000002a344000002a34401f401f44403b003985b02d2026344029b02634402d2029b44"
        hex"02d202d244029b0263440263026344030a02d244030a02d2440185014d1e01f401bc44030a029b44029b022c4403b003415b02d2029b44030a02d244"
        hex"0263026344030a02d24402d2026344022c01f444029b022c4402d202d24402d202634403e803415b02d202634402d2022c44029b022c44014d018544"
        hex"0116011644014d018544000003e84401f401f444014d03e84401f401f432022c01f43201bc01bc32022c01f43201bc01bc32014d01163201f401f432"
        hex"022c01f432011601161e014d01161e022c01bc32011601161e034102d25b022c01f43201f401f432022c01f432022c01f43201bc0185320185018532"
        hex"014d011632022c01f43201f401bc3202d2029b5b01f401bc3201f401bc3201bc018532000003e844000003e81e000003e844000003e844000003e844"
        hex"000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844"
        hex"000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844"
        hex"000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e81e000003e844000003e844000003e844"
        hex"000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844"
        hex"000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844000003e844"
        hex"000003e844000003e844000003e844000003e84402d202634402d202634402d202634402d202634402d202634402d2026344000003e84402d2029b44"
        hex"029b026344029b026344029b026344029b0263440185014d440185014d440185014d440185014d44000003e84402d2029b44030a02d244030a02d244"
        hex"030a02d244030a02d244030a02d244000003e844000003e84402d202d24402d202d24402d202d24402d202d24402d2022c44000003e844000003e844"
        hex"01f401f44401f401f44401f401f44401f401f44401f401f44401f401f444000003e84401bc01bc4401bc01bc4401bc01bc4401bc01bc4401bc01bc44"
        hex"0116011644011601164401160116440116011644000003e844022c01f44401f401f44401f401f44401f401f44401f401f44401f401f444000003e844"
        hex"000003e844022c01f444022c01f444022c01f444022c01f44401f401bc44000003e84401f401bc44"
        ;

    struct Words {
        uint256[] runs;       // [start byte:32 | end byte:32 | advance:32]
        uint256 count;
        uint256 widest;
        uint256[] fit;        // widths used only to pick the title size
        uint256 fitCount;
        uint256 maxFit;
        uint256 measured;     // rough credit width, hundredths of an em
        uint256 longest;      // rough credit width of the longest word
    }

    /// @param thickness North, east, south and west band percentages.
    /// @param box Inner title and footer bounds [left,top,right,bottom].
    /// @return foot Top coordinate of the credit and edition cells.
    /// @return text Exactly three SVG text groups, with XML-escaped content.
    function layout(
        string calldata title,
        string calldata artist,
        uint256 id,
        uint256[4] calldata thickness,
        uint256[4] calldata box
    ) external pure returns (uint256 foot, string memory text) {
        if (bytes(title).length > 720 || bytes(artist).length > 288) revert InvalidText();
        bytes memory table = METRICS;
        string memory number = string.concat("#",id.toString());
        Words memory by = _scan(bytes(artist), table, false, type(uint256).max);
        Words memory heading = _scan(bytes(title), table, true, type(uint256).max);

        uint256 available = 37 * (100 - thickness[1] - thickness[3]) - 270; // tenths
        uint256 credit = _clamp(available * 67 / (5 * _max(_min(by.longest,1600)*2,by.measured)),8,23);
        uint256 rows = _ceil(bytes(number).length, available * 26 / 5300);
        uint256 digits = _clamp(available * 26 / (620 * _ceil(bytes(number).length,rows)),8,18);
        uint256 body = 492 * (100 - thickness[0] - thickness[2]) - 1800; // hundredths
        uint256 creditRows = by.measured * credit * 10 >= available * 67 ? 2 : 1;
        uint256 estimate = _max(body * 15, 100 * _max(rows*digits*120 + 400,creditRows*credit*117 + 1000));
        uint256 height = body * 100 - estimate - 160000; // ten-thousandths
        uint256 size = _titleSize(heading, (available-100)*100, height*76/1020000);

        uint256 x = box[0];
        uint256 y = box[1];
        uint256 r = box[2];
        uint256 b = box[3];
        uint256 split = x + _round((r-x-3)*72);
        string[] memory names = _wrap(bytes(artist),by,table,(split-x-10)*1000/credit,false);
        string[] memory ids = _idLines(bytes(number),_max(1,(r-split-5)*100/(digits*61)));
        foot = b - _max(_round((b-y-3)*15),_max(_round(credit*115*names.length)+10,_round(digits*120*ids.length)+4));
        string[] memory lines = _wrap(bytes(title),heading,table,(r-x-16)*1000/size,true);
        text = string.concat(
            _block(lines,size,x+r,y+foot-3,102,'font-weight="bold"'),
            _block(names,credit,x+split,foot+b,115,'font-style="italic"'),
            _block(ids,digits,r+split+3,foot+b,120,'font-family="monospace" font-weight="bold"')
        );
    }

    // UTF-8 is retained verbatim. Reject malformed code units and XML controls.
    /// @dev Check the input once at setup without laying out a dummy card.
    function validate(string calldata title, string calldata artist) external pure {
        _validate(bytes(title), 180);
        _validate(bytes(artist), 72);
    }

    function _validate(bytes calldata raw, uint256 cap) private pure {
        bool nonempty;
        if (raw.length > 4*cap) revert InvalidText();
        for (uint256 i; i < raw.length;) {
            if (cap == 0) revert InvalidText();
            --cap;
            (uint256 c, uint256 next) = _scalar(raw, i);
            if (!nonempty && !_space(c)) nonempty = true;
            i = next;
        }
        if (!nonempty) revert InvalidText();
    }

    function _scalar(bytes calldata raw, uint256 at) private pure returns (uint256 c, uint256 next) {
        c = uint8(raw[at]);
        next = at + 1;
        if(c < 128) {
            if(c < 32 && c != 9 && c != 10 && c != 13) revert InvalidText();
            return (c,next);
        }
        if(c < 194 || c > 244) revert InvalidText();
        uint256 n = c < 224 ? 1 : c < 240 ? 2 : 3;
        if(next+n>raw.length) revert InvalidText();
        c &= 0x3f >> n;
        for(uint256 j;j<n;++j) {
            uint256 unit = uint8(raw[next++]);
            if(unit >> 6 != 2) revert InvalidText();
            c = (c<<6) | (unit&63);
        }
        if((n==2 && c<2048) || (n==3 && c<65536) || (c>=0xd800 && c<=0xdfff)
            || c==65534 || c==65535 || c>0x10ffff) revert InvalidText();
    }

    function _advance(bytes memory table,uint256 c) private pure returns (uint256 bold,uint256 italic,uint256 estimate) {
        if(c<256) {
            assembly ("memory-safe") {
                // Load ending at the last byte of the record. The first load
                // overlaps the bytes length prefix and never reads before it.
                let v := mload(add(table,mul(sub(c,31),5)))
                bold := and(shr(24,v),65535)
                italic := and(shr(8,v),65535)
                estimate := and(v,255)
            }
            return (bold,italic,estimate);
        }
        if(c==0x2018 || c==0x2019) return (333,333,100);
        if(c==0x201c || c==0x201d) return (667,1000,100);
        if(c>=0x300 && c<=0x36f) return (0,0,100);
        return (1000,1000,100);
    }

    function _space(uint256 c) private pure returns (bool) {
        return c<=32 || c==160 || c==0x1680 || (c>=0x2000 && c<=0x200a) || c==0x2028 ||
            c==0x2029 || c==0x202f || c==0x205f || c==0x3000 || c==0xfeff;
    }

    function _fitWord(Words memory out,uint256 w) private pure {
        if(w!=0) {
            out.fit[out.fitCount++]=w;
            if(w>out.maxFit) out.maxFit=w;
        }
    }

    function _add(Words memory out,uint256 start,uint256 end,uint256 width) private pure {
        if(start<end) {
            out.runs[out.count++]=(start<<64)|(end<<32)|width;
            if(width>out.widest) out.widest=width;
        }
    }

    function _scan(bytes calldata raw,bytes memory table,bool bold,uint256 limit) private pure returns(Words memory out) {
        uint256 cap = bold ? 180 : 72;
        out.runs = new uint256[](_min(raw.length,cap));
        if(bold) out.fit = new uint256[](out.runs.length);
        uint256 start;
        uint256 width;
        uint256 fit;
        uint256 rough;
        uint256 characters;
        for(uint256 i;i<raw.length;) {
            if(++characters>cap) revert InvalidText();
            (uint256 c,uint256 next)=_scalar(raw,i);
            if(c==32 || (c>126 || c<32) && _space(c)) {
                _add(out,start,i,width);
                if(bold) _fitWord(out,fit);
                out.longest=_max(out.longest,rough);
                out.measured+=30;
                start=next; width=0; fit=0; rough=0;
            } else {
                (uint256 a,uint256 k,uint256 m)=_advance(table,c);
                uint256 w = bold ? (a==0 && c<256 ? 1000 : a) : k;
                if(width+w>limit) {
                    _add(out,start,i,width);
                    start=i; width=0;
                }
                width+=w;
                if(bold) {
                    if(c>=0x3040 && (c<=0x30ff || (c>=0x3400 && c<=0x9fff) ||
                        (c>=0xac00 && c<=0xd7af) || (c>=0x20000 && c<=0x323af))) {
                        _fitWord(out,fit);
                        _fitWord(out,1000);
                        fit=0;
                    } else fit+=a==0 && c<256 ? 700 : a;
                } else {
                    out.measured+=m;
                    rough+=m;
                }
            }
            i=next;
        }
        _add(out,start,raw.length,width);
        if(bold) _fitWord(out,fit);
        out.longest=_max(out.longest,rough);
        if(out.count==0) revert InvalidText();
    }

    // The number of lines cannot decrease as the font grows. Search the
    // scale interval, preserving the whole-word preference above 19px.
    function _titleSize(Words memory w,uint256 width,uint256 cap) private pure returns(uint256) {
        uint256 hi=_clamp(width/_max(1,w.maxFit),19,55);
        if(_fits(w,width,hi,cap)) return hi;
        uint256 lo=8;
        while(hi>lo+1) {
            uint256 mid=(lo+hi)>>1;
            if(_fits(w,width,mid,cap)) lo=mid;
            else hi=mid;
        }
        return lo;
    }

    function _fits(Words memory w,uint256 width,uint256 size,uint256 cap) private pure returns(bool) {
        uint256 limit=width/size;
        uint256 lines=1;
        uint256 used;
        unchecked {
            for(uint256 i;i<w.fitCount;++i) {
                uint256 word=w.fit[i];
                if(used!=0 && used+250+word>limit) { ++lines;used=0; }
                if(word>limit) {
                    lines+=(word*size-1)/(width-size*1000);
                    used=limit;
                }else used+=word+(used==0 ? 0 : 250);
            }
            return lines*size<=cap;
        }
    }

    function _lineCount(Words memory w,uint256 limit) private pure returns(uint256 n) {
        uint256[] memory runs=w.runs;
        uint256 count=w.count;
        // Runs keep the unsigned advance in their low 32 bits. Appending a
        // space after each word makes the first word of a row free of a gap.
        assembly ("memory-safe") {
            let total := 0
            let end := add(runs,shl(5,count))
            n := 1
            for {} lt(runs,end) {} {
                runs := add(runs,32)
                let word := and(mload(runs),0xffffffff)
                total := add(total,word)
                if gt(total,limit) {
                    n := add(n,1)
                    total := word
                }
                total := add(total,250)
            }
        }
    }

    function _wrap(bytes calldata raw,Words memory w,bytes memory table,uint256 limit,bool balance)
        private pure returns(string[] memory lines)
    {
        if(w.widest>limit) w=_scan(raw,table,balance,limit);
        uint256 n=_lineCount(w,limit);
        if(balance && n>1 && n<=6) {
            uint256 lo=w.widest;
            while(lo<limit) {
                uint256 mid=(lo+limit)>>1;
                if(_lineCount(w,mid)>n) lo=mid+1;
                else limit=mid;
            }
        }
        lines=new string[](n);
        uint256 total;
        uint256 row;
        uint256 first;
        for(uint256 i;i<w.count;++i) {
            uint256 run=w.runs[i];
            uint256 word=uint32(run);
            if(total+word>limit) {
                lines[row++]=_slice(raw,w.runs,first,i);
                total=0;
                first=i;
            }
            total+=word+250;
        }
        lines[row]=_slice(raw,w.runs,first,w.count);
    }

    // Preserve the original UTF-8 bytes of each word. The reference collapses
    // any whitespace between words, including tabs and non-breaking spaces.
    function _slice(bytes calldata raw,uint256[] memory runs,uint256 first,uint256 stop)
        private pure returns(string memory)
    {
        uint256 start=runs[first]>>64;
        uint256 end=uint32(runs[stop-1]>>32);
        bytes memory prefix;
        for(uint256 i=first+1;i<stop;++i) {
            uint256 prev=uint32(runs[i-1]>>32);
            uint256 next=runs[i]>>64;
            if(next!=prev+1 || raw[prev]!=0x20) {
                prefix=bytes.concat(prefix,raw[start:prev],hex"20");
                start=next;
            }
        }
        return prefix.length==0 ? string(raw[start:end]) : string(bytes.concat(prefix,raw[start:end]));
    }

    function _idLines(bytes memory raw,uint256 width) private pure returns(string[] memory rows) {
        rows=new string[](_ceil(raw.length,width));
        for(uint256 i;i<rows.length;++i) {
            uint256 k=i*width;
            uint256 len=_min(width,raw.length-k);
            bytes memory row=new bytes(len);
            assembly ("memory-safe") { mcopy(add(row,32),add(add(raw,32),k),len) }
            rows[i]=string(row);
        }
    }

    function _block(string[] memory lines,uint256 size,uint256 x2,uint256 y2,uint256 leading,string memory style)
        private pure returns(string memory text)
    {
        text=string.concat('<g font-size="',size.toString(),'" ',style,'>');
        string memory left=string.concat('<text x="',((x2+1)/2).toString(),'" y="');
        for(uint256 i;i<lines.length;++i) {
            int256 y=int256(y2*100+size*(66+(2*i+1)*leading))-int256(lines.length*size*leading);
            int256 baseline=(y+100)/200;
            text=string.concat(text,left,LibString.toString(baseline),'">',LibString.escapeHTML(lines[i]),'</text>');
        }
        text=string.concat(text,'</g>');
    }

    function _min(uint256 a,uint256 b) private pure returns(uint256){return a<b?a:b;}
    function _max(uint256 a,uint256 b) private pure returns(uint256){return a>b?a:b;}
    function _clamp(uint256 a,uint256 lo,uint256 hi) private pure returns(uint256){return _min(hi,_max(lo,a));}
    function _round(uint256 n) private pure returns(uint256){return (n+50)/100;}
    function _ceil(uint256 n,uint256 m) private pure returns(uint256){return (n+m-1)/m;}
}
