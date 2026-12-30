import re
def indic(t):   # Bengali..Malayalam blocks share the Devanagari layout
    t=t.replace('ൻ','न').replace('ർ','र').replace('ൽ','ल').replace('ൾ','ळ').replace('ൺ','ण')
    return ''.join(chr(0x900+(ord(c)-0x980)%0x80) if 0x980<=ord(c)<0xD80 else c for c in t)
