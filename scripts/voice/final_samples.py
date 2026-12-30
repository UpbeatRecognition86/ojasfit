import json, demo, os
P = [('hi','st1','hindi-female-1'),('hi','hm_psi','hindi-male-1'),('hi','hf_alpha','hindi-female-2'),('hi','st5','hindi-male-2'),
     ('en','af_heart','english-female-1'),('en','am_michael','english-male-1'),('en','st1','english-female-2'),('en','hm_psi','english-male-2')]
os.makedirs('samples/clips', exist_ok=True)
for l, v, n in P:
    r = demo.build(l, v, f'samples/{n}.mp3'); os.rename(f'samples/{n}.npz', f'samples/clips/{l}_{v}.npz'); r['file'] = n; print(json.dumps(r), flush=True)
