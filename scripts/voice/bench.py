import json, os, sys, numpy as np, librosa, engine, lines, audio
IDS=['get_ready','ex_squat','cue_squat','cheer_a','halfway','last_5','rest_next','ex_pushup','cue_pushup','ex_mountain_climbers','cheer_d','round_final','done']
V={'hi':['hf_alpha','hf_beta','hm_omega','hm_psi']+[f'st{i}' for i in range(10)],
   'en':['af_heart','af_bella','am_michael','am_fenrir','am_puck','bf_emma','bm_george','hf_alpha','hf_beta','hm_omega','hm_psi']+['st1','st3','st6','st8']}
os.makedirs('bench',exist_ok=True)
for lang in ('en',):
  for v in V[lang]:
    cl=[]
    for i in IDS:
      raw,sr=engine.synth(lines.BY[i]['say_'+lang],v,lang); cl.append(audio.finish(raw,sr))
    np.savez(f'bench/{lang}_{v}.npz',**dict(zip(IDS,cl)))
    f=[]
    for c in cl:
      p=librosa.yin(c,fmin=65,fmax=450,sr=audio.SR,frame_length=1024,hop_length=512); r=librosa.feature.rms(y=c,frame_length=1024,hop_length=512)[0]; f.append(p[:len(r)][r[:len(p)]>r.max()*.25])
    st=12*np.log2(f/np.median(f)); syl=sum(len(c) for c in cl)/audio.SR
    ch=sum(len(lines.BY[i][lang].replace(' ','')) for i in IDS)
    print(lang,v,f'pitch {np.median(f):.0f}Hz spread {np.percentile(st,95)-np.percentile(st,5):.1f}st total {syl:.1f}s chars/s {ch/syl:.1f}',flush=True)
