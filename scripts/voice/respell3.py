import engine,asr,audio,lines
om=asr.omni()
for l,v in (('hi','hf_alpha'),('hi','hm_psi'),('hi','hm_omega'),('en','am_michael')):
  for i in ('ex_squat','ex_pushup','ex_plank','ex_hindu_pushup','ex_hindu_squat','ex_mountain_climbers'):
    try: a,sr=engine.synth_name(lines.BY[i]['say_'+l],v,l)
    except RuntimeError as e: print(e); continue
    a=audio.finish(a,sr); print(v,i,round(len(a)/audio.SR,2),asr.hear(om,a,audio.SR),flush=True)
