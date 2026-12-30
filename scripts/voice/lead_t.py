import numpy as np, render, engine, audio, asr, lines
z=np.zeros(1400,np.float32); w=asr.whisper('hi'); V='hm_psi'
name=render.clip('ex_shoulder_taps',V,'hi')
for l in lines.L:
    if l['then']:
        a=render.clip(l['id'],V,'hi'); print(l['id'],l['hi'],round(len(a)/audio.SR,2),'=>',asr.hear(w,np.concatenate([a,z,name]),audio.SR),flush=True)
lead=render.clip('next_is_3',V,'hi')
for p in ('skʋˈɛːʈ','skwˈɛːʈ','skwˈæt','skʋˈɑːʈ','səkʋˈɛːʈ','ɪskʋˈɛːʈ','skʋˈɛːʈʰ'):
    a=audio.finish(*engine.synth_name(f'[[स्क्वैट|{p}]]।',V,'hi')); print(p,round(len(a)/audio.SR,2),'=>',asr.hear(w,np.concatenate([lead,z,a]),audio.SR),flush=True)
