import sys, numpy as np, audio, asr
lang, out = sys.argv[1], sys.argv[2]; w = asr.whisper(lang); z = np.zeros(int(.35*audio.SR), np.float32)
for sq in sys.argv[3:]:
    a = np.concatenate([np.concatenate([audio.load(f'{out}/{lang}/{i}.mp3'), z]) for i in sq.split('+')]); print(sq[:60], '=>', asr.hear(w, a, audio.SR), flush=True)
