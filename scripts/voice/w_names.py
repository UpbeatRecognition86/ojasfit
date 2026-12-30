"""Whisper check of every name after a lead-in, four to a take: python tools/w_names.py hi pack"""
import sys, numpy as np, audio, asr, lines
lang, out = sys.argv[1:3]; w = asr.whisper(lang); z = lambda s: np.zeros(int(s*audio.SR), np.float32)
G = lambda i: audio.load(f'{out}/{lang}/{i}.mp3'); n = [l for l in lines.L if l['group'] == 'name']; lead = [G(f'next_is_{k}') for k in (1, 2, 3)]
for i in range(0, len(n), 4):
    a = np.concatenate([np.concatenate([lead[(i+j) % 3], z(.06), G(l['id']), z(.6)]) for j, l in enumerate(n[i:i+4])])
    print(' / '.join(l[lang] for l in n[i:i+4]), '=>', asr.hear(w, a, audio.SR), flush=True)
