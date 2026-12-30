import time, engine, asr, soundfile as sf
k=engine.kokoro(); print('timings', k.has_timings)
T={'hi':['चलिए, तैयार हो जाइए। सबसे पहले, जंपिंग जैक।','माउंटेन क्लाइंबर','बस पाँच सेकंड और।'],'en':['Get ready. First up, jumping jacks.','Mountain climbers.','Shabash! Workout complete.']}
for l in T: print([k.tokenizer.phonemize(t,'hi' if l=='hi' else 'en-us') for t in T[l]])
out=[]
for l,vs in (('hi',['hf_alpha','hm_omega','st0','st5']),('en',['af_heart','am_michael','hm_omega','st0'])):
  for v in vs:
    for t in T[l]:
      s=time.time()
      try: a,sr=engine.synth(t,v,l)
      except Exception as e: print(v,repr(e)); break
      out.append((l,v,t,a,sr)); print(l,v,round(len(a)/sr,2),'s in',round(time.time()-s,2))
om=asr.omni()
for l in T:
  w=asr.whisper(l)
  for o in out:
    if o[0]==l:
      s=time.time(); x=asr.hear(w,o[3],o[4]); print(o[1],'|',o[2],'|',x,'|',asr.hear(om,o[3],o[4]),'|',round(time.time()-s,1))
