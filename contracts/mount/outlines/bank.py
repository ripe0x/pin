"""Generate the onchain vector glyph pages from local OFL fonts, without shaping a project title."""
import struct, pathlib, json, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
root=pathlib.Path(os.environ.get("TBD_FONT_DIR","/usr/share/fonts/truetype/liberation"))
folder=pathlib.Path("outlines")
series=["Sans-Regular","Sans-Bold","Serif-Regular","Serif-Italic","Mono-Regular"]
pages=[bytearray(5*256*8),bytearray()]
pages[0].extend((folder/"OFL.txt").read_bytes()+b"\n")
def path(font,glyphs,g):
    p=SVGPathPen(glyphs,ntos=lambda x: '%g'%x)
    glyphs[g].draw(p)
    return p.getCommands().encode('ascii')
for face,f in enumerate(series):
    font=TTFont(root/("Liberation"+f+".ttf"))
    assert font['head'].unitsPerEm==2048
    cmap=font.getBestCmap()
    glyphs=font.getGlyphSet()
    chars=list(range(32,127))+list(range(160,256))+[0x2018,0x2019,0x201c,0x201d,0x2013,0x2014,0x2026,0x20ac,0x2122,0x2022]
    if face==4: chars=[ord(x) for x in '#0123456789']
    ids={cp:cp for cp in chars if cp<256}
    ids.update({cp:128+j for j,cp in enumerate([c for c in chars if c>255])})
    kern=font["kern"].kernTables[0].kernTable if "kern" in font else {}
    for ch in chars:
        glyph=cmap[ch]
        d=path(font,glyphs,glyph)
        pairs=b''.join(struct.pack('>Bh',ids[cp],kern[(glyph,cmap[cp])]) for cp in chars if (glyph,cmap[cp]) in kern)
        data=pairs+d
        if len(pages[-1])+len(data)>24500:pages.append(bytearray())
        assert len(pairs)%3==0
        index=8*(256*face+ids[ch])
        pages[0][index:index+8]=struct.pack('>BHBHH',len(pages)-1,len(pages[-1]),len(pairs)//3,len(d),font["hmtx"].metrics[glyph][0])
        pages[-1].extend(data)
(folder/'pages.json').write_text(json.dumps([v.hex() for v in pages]))
print(len(pages), 'pages,',sum(map(len,pages)),'bytes')
