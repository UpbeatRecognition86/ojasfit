"""Transcribe the demo clips: joined scenes, as the app plays them. Whisper large-v3 + Omnilingual."""
import sys, glob, os, json, re, numpy as np, asr, audio, lines, demo
from score import norm, cer
FAST = '--fast' in sys.argv; files = [f for f in sys.argv[1:] if f[0] != '-']; WO = '--whisper' in sys.argv; om = None if WO else asr.omni(); W = {}
for f in files:
    lang, v = os.path.basename(f)[:-4].split('_', 1); z = np.load(f); FAST or W.setdefault(lang, asr.whisper(lang)); cw = []; co = []
    for sc in demo.SCENES:
        a = np.concatenate([np.concatenate([z[i], np.zeros(1400, np.float32)]) for i in sc]); want = norm(' '.join(lines.BY[i][lang] for i in sc), lang)
        h, o = '' if FAST else asr.hear(W[lang], a, audio.SR), '' if WO else asr.hear(om, a, audio.SR); cw.append(cer(want, norm(h, lang))); co.append(cer(want, norm(o, lang)))
        print('   ', v, '|', ' '.join(lines.BY[i][lang] for i in sc), '|', h, '|', o, flush=True)
    print('SCORE', lang, v, f'whisper {np.mean(cw):.2f} omni {np.mean(co):.2f}', flush=True)
