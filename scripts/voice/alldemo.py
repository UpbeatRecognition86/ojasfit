import os, json, demo
os.makedirs('samples/all', exist_ok=True)
for l, vs in (('hi', 'hf_alpha hm_psi st1 st6 hf_beta hm_omega st0 st5'), ('en', 'af_heart am_michael hm_psi hf_alpha af_bella am_fenrir bf_emma bm_george hm_omega st1 st6')):
    for v in vs.split(): print(json.dumps(demo.build(l, v, f'samples/all/{l}_{v}.mp3')), flush=True)
