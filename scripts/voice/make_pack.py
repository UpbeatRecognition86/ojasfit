"""Build the whole pack for one language. Stops and restarts safely: finished clips are kept.
   python tools/make_pack.py hi hm_psi            -> pack/hi/*.mp3 and pack/manifest.json
   python tools/make_pack.py hi st1 --speed 0.95  (a new voice or speed starts afresh)
   python tools/make_pack.py hi hm_psi --only ex_plank,cue_plank   (redo some)"""
import sys, os, json, shutil, argparse, hashlib
ap = argparse.ArgumentParser(); ap.add_argument('lang', choices=['hi', 'en']); ap.add_argument('voice'); ap.add_argument('--speed', type=float, default=1.0); ap.add_argument('--only', default=''); ap.add_argument('--out', default='pack')
A = ap.parse_args()
import lines, render, audio
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); d = f'{root}/{A.out}/{A.lang}'; made = f'{root}/{A.out}/{A.lang}.build.json'
cfg = f'{A.voice}@{A.speed}'; B = json.load(open(made)) if os.path.exists(made) else {}
if B.get('voice') != cfg: shutil.rmtree(d, ignore_errors=True); B = dict(voice=cfg, clips={})
os.makedirs(d, exist_ok=True); only = set(filter(None, A.only.split(',')))
for l in lines.L:
    i = l['id']; t = l['say_' + A.lang]; p = f'{d}/{i}.mp3'
    if os.path.exists(p) and B['clips'].get(i, {}).get('text') == t and i not in only: continue
    a = render.clip(i, A.voice, A.lang, A.speed); audio.mp3(a, p, 56)
    B['clips'][i] = dict(text=t, ms=round(len(a)/audio.SR*1000), lufs=round(float(audio.lufs(a)), 1), peak=round(float(audio.peak(a)), 1), bytes=os.path.getsize(p))
    json.dump(B, open(made, 'w'), ensure_ascii=False, indent=0); print(i, B['clips'][i]['ms'], flush=True)
ids = [l['id'] for l in lines.L]
for f in os.listdir(d):
    if f[:-4] not in ids: os.remove(f'{d}/{f}')
mf = f'{root}/{A.out}/manifest.json'; m = json.load(open(mf)) if os.path.exists(mf) else {}
m[A.lang] = ids; json.dump(m, open(mf, 'w')); print('DONE', A.lang, cfg, len(ids), 'clips', round(sum(os.path.getsize(f'{d}/{i}.mp3') for i in ids)/1024), 'KB')
