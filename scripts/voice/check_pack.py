"""Check a finished pack: python tools/check_pack.py hi [--out pack]. Writes check-<lang>.json, worst first."""
import sys, json, os, numpy as np, audio, asr, lines
from score import norm, cer
lang = sys.argv[1]; out = sys.argv[sys.argv.index('--out')+1] if '--out' in sys.argv else 'pack'
om = asr.omni(); rows = []; lead = audio.load(f'{out}/{lang}/next_is_1.mp3'); NL = norm(lines.BY['next_is_1'][lang], lang)
import re
NUM = {}  # the recogniser writes some numbers as digits; those are read as words
for n, l in enumerate(lines.L):
    if n % 40 == 0: print(".", n, file=sys.stderr, flush=True)
    a = audio.load(f"{out}/{lang}/{l['id']}.mp3"); ctx = l['group'] in ('name', 'num', 'reps', 'secs')
    x = np.concatenate([lead, np.zeros(1500, np.float32), a]) if ctx else a
    h = asr.hear(om, x, audio.SR); w = (NL if ctx else '') + norm(l[lang], lang)
    q = [e-s for s, e in audio.quiet_runs(a) if s > .05 and e < len(a)/audio.SR-.05]
    rows.append(dict(id=l['id'], want=l[lang], heard=h, cer=round(cer(w, norm(h, lang)), 2), s=round(len(a)/audio.SR, 2), lufs=round(float(audio.lufs(a)), 1), peak=round(float(audio.peak(a)), 1), clip=int((np.abs(a) > .995).sum()), gap=round(max(q, default=0), 2), cps=round(len(l[lang].replace(' ', ''))/(len(a)/audio.SR), 1)))
rows.sort(key=lambda r: -r['cer']); json.dump(rows, open(f'check-{lang}-{out}.json', 'w'), ensure_ascii=False, indent=0)
v = lambda k: [r[k] for r in rows]
print(lang, 'clips', len(rows), 'mean mismatch', round(np.mean(v('cer')), 3), 'over .4:', sum(c > .4 for c in v('cer')), '| lufs', min(v('lufs')), max(v('lufs')), '| peak max', max(v('peak')), '| clipped', sum(v('clip')), '| longest inner gap', max(v('gap')), '| cues max s', max(r['s'] for r in rows if r['id'].startswith('cue_')), 'over 3 s:', [r['id'] for r in rows if r['id'].startswith('cue_') and r['s'] > 3])
for r in rows[:45]: print(r['cer'], r['id'], '|', r['want'], '|', r['heard'], '|', r['s'])
