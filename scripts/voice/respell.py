import engine,asr,audio
om=asr.omni()
print(engine.phon('स्क्वैट। वज़न एड़ियों पर। पुश-अप। प्लैंक। क्रंचेस।','hi'))
for v in ('hf_alpha','hm_psi'):
  for t in ('स्क्वैट।','स्क्वॉट।','स्कवॉट्स।','[[x|skwˈɑːʈ]]।','[[x|skʋˈɛːʈ]].','[[x|skwˈɔːʈ]].','[[x|sᵊkwˈɔʈs]].','पुश अप्स।','पुश-अप।'):
    a,sr=engine.synth(t,v,'hi'); a=audio.finish(a,sr); print(v,t,round(len(a)/audio.SR,2),asr.hear(om,a,audio.SR),flush=True)
