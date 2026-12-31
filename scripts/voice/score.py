import glob, re, sys, unicodedata, numpy as np, asr, audio, lines, os, json
from difflib import SequenceMatcher
def norm(t,lang):
    from fold import indic
    t=indic(unicodedata.normalize('NFC',t.lower()))
    if lang=='hi':
        for a,b in (('ँ','ं'),('़',''),('ः','')): t=t.replace(a,b)
        t=unicodedata.normalize('NFD',t).replace('़','')
    return re.sub(r'[^\wऀ-ॿ]|[।]','',t)
def cer(a,b):
    d=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        p,d[0]=d[0],i
        for j,y in enumerate(b,1): p,d[j]=d[j],min(d[j]+1,d[j-1]+1,p+(x!=y))
    return d[-1]/max(1,len(a))
if __name__=='__main__':
    om=asr.omni(); res={}
    for f in sorted(glob.glob('bench/*.npz')):
        lang,v=os.path.basename(f)[:-4].split('_',1); z=np.load(f); c=[]; heard={}
        for i in z.files:
            h=asr.hear(om,z[i],audio.SR); heard[i]=h
            c.append(cer(norm(lines.BY[i][lang],lang),norm(h,lang)))
        res[lang+'_'+v]=[float(np.mean(c)),heard]; print(lang,v,f'CER {np.mean(c):.2f}',' | '.join(heard.values()),flush=True)
    json.dump(res,open('bench/omni.json','w'),ensure_ascii=False,indent=1)
