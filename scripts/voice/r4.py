import numpy as np,engine,asr,audio,lines
om=asr.omni(); k=engine.kokoro()
W=['ex_squat','ex_pushup','ex_plank','ex_mountain_climbers','num_7']
for v in ('hf_alpha','hm_psi'):
  for row in (None,25,50,90):
    o=[]
    for w in W:
      p=engine.phon(lines.BY[w]['say_hi'],'hi'); vs=k.voices[v]; vs=vs if row is None else np.repeat(vs[row:row+1],510,0)
      a,sr=k.create(p,voice=vs,is_phonemes=True); a=audio.finish(a,sr); o.append(f"{len(a)/sr:.2f}s {asr.hear(om,a,sr)}")
    print(v,'row',row,' | '.join(o),flush=True)
  for sep in ('. ','... ',' — ','. — ','! … '):
    o=[]
    for w in W:
      p=engine.phon('बहुत बढ़िया','hi')+sep+engine.phon(lines.BY[w]['say_hi'],'hi')
      a,sr=k.create(p,voice=v,is_phonemes=True); b,g=audio.after_pause(a); b=audio.finish(b,sr); o.append(f"gap{g:.2f} {len(b)/sr:.2f}s {asr.hear(om,b,sr)}")
    print(v,repr(sep),' | '.join(o),flush=True)
