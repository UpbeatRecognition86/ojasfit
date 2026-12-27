# Makes landing/landing-hi.woff2: Anek Devanagari with only the letters hi/index.html uses.
# Run it after changing that page's words (npm test says when):
#   pip install fonttools brotli uharfbuzz
#   python3 scripts/landing-font.py
import html, io, re
from pathlib import Path
import uharfbuzz as hb
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
FULL = ROOT / 'node_modules/@fontsource-variable/anek-devanagari/files/anek-devanagari-devanagari-wght-normal.woff2'

page = (ROOT / 'hi/index.html').read_text(encoding='utf-8')
body = re.sub(r'(?s)<(script|style)\b.*?</\1>', ' ', page.split('<body>')[1])
attrs = ' '.join(re.findall(r'data-\w+="([^"]*)"', body))  # button labels set by the script
words = sorted(set(re.findall(r'[\u0900-\u097f\u200c\u200d]+', html.unescape(re.sub(r'<[^>]+>', ' ', body) + ' ' + attrs))))

font = TTFont(FULL)
font.flavor = None
raw = io.BytesIO(); font.save(raw)
face = hb.Face(raw.getvalue())
used = set()
for wght in (400, 600, 800):
    f = hb.Font(face); f.set_variations({'wght': wght})
    for w in words:
        buf = hb.Buffer(); buf.add_str(w); buf.guess_segment_properties()
        # Joined letters are built in steps, and the shapes in between are needed too.
        seen = lambda *_: (used.update(g.codepoint for g in buf.glyph_infos), True)[1]
        buf.set_message_func(seen); hb.shape(f, buf); seen()
# Before the first step HarfBuzz lists letters, not shapes: keep only real glyph numbers.
used = {g for g in used if g < face.glyph_count}

o = subset.Options(layout_features=['*'], layout_closure=False, flavor='woff2', hinting=False, name_IDs=[0, 1, 2, 13, 14])
s = subset.Subsetter(o)
s.populate(gids=sorted(used), unicodes={ord(c) for w in words for c in w})
s.subset(font)
instancer.instantiateVariableFont(font, {'wght': (400, 800)}, inplace=True)
font.flavor = 'woff2'
out = ROOT / 'landing/landing-hi.woff2'
font.save(out)
(ROOT / 'landing/landing-hi.txt').write_text(' '.join(words) + '\n', encoding='utf-8')
print(f'{len(words)} words, {len(used)} glyphs, {out.stat().st_size / 1024:.0f} KB')
