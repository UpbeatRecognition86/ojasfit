import engine,asr,audio
om=asr.omni()
for v in ('hf_alpha','hm_psi','hm_omega'):
  for t in ('[[x|skʋˈɛːʈ]]','[[x|skwˈɑːt]]','[[x|skʋˈɛːʈs]]','[[x|skwˈɛːts]]','[[x|pˈʊʃˌʌp]]','[[x|pˈʊʃˌʌps]]','प्लैंक','क्रंचेस','लंजेस'):
    a,sr=engine.synth('बहुत बढ़िया। अगला है। '+t+'।',v,'hi'); a,g=audio.after_pause(audio.resample(a,sr)); a=audio.finish(a,audio.SR); print(v,t,g,round(len(a)/audio.SR,2),asr.hear(om,a,audio.SR),flush=True)
