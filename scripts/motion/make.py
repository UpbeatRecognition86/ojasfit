"""python make.py <id> [...]   -> clips/<id>.mp4, clips/<id>.webm, sheets/<id>.png"""
import sys,os,subprocess,time
from rig import *; from moves import MOVES,T; from matte import pd
import torch
FPS,OUT=30,720; BIAS=(0,0,1)   # evens out 8-bit colour rounding, so the clip's background equals the still's
torch.set_num_threads(int(os.environ.get('TH','4'))); _net=None
def film(a,b,w,near=None):
    """the picture between a and b. near: where the body is; outside it the studio stays exactly as it was"""
    global _net
    if _net is None: _net=torch.jit.load(pd.MODELS+'/film.pt',map_location='cpu').eval().float()
    BG=BGs; S=OUT; d=(np.abs(a-BG).max(2)>14)|(np.abs(b-BG).max(2)>14); ys,xs=np.where(d)
    x0,x1,y0,y1=max(xs.min()-24,0),min(xs.max()+24,S),max(ys.min()-24,0),min(ys.max()+24,S)
    h,wd=y1-y0,x1-x0; H,W=-(-h//64)*64,-(-wd//64)*64
    f=lambda q:torch.from_numpy(np.pad(q[y0:y1,x0:x1],((0,H-h),(0,W-wd),(0,0)),'edge')/255.).float().permute(2,0,1)[None]
    with torch.no_grad(): r=_net(f(a),f(b),torch.full((1,1),float(w)))[0].permute(1,2,0).numpy()*255
    o=a*(1-w)+b*w; k=1. if near is None else near[y0:y1,x0:x1,None]; o[y0:y1,x0:x1]=np.clip(r[:h,:wd],0,255)*k+o[y0:y1,x0:x1]*(1-k); return o
def around(*covs):
    m=np.max(covs,0); m=cv2.resize(m,(OUT,OUT),interpolation=cv2.INTER_AREA); return np.clip(cv2.GaussianBlur(cv2.dilate((m>.02).astype(np.float32),np.ones((25,25))),(0,0),5)*1.2,0,1)
sm=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1))
def photo(key,dx=0):
    a=np.asarray(Image.open(f'{D}{key}.webp').convert('RGB')).astype(np.float32); return a
BGs=np.asarray(Image.fromarray(ROOM.astype(np.uint8)).resize((OUT,OUT),Image.LANCZOS)).astype(np.float32)
def path(m,n):
    """n+1 pictures from start to end"""
    win=m.cfg['win']; win=win if isinstance(win,dict) else {'*':win}; fr=[]
    for i in range(n+1):
        x=i/n; t=float(.35*x+.65*sm(x)) if n<16 else float(sm(x)*.8+.2*x)   # ease in and out
        if i in(0,n): t=float(i==n)
        t*=m.cfg.get('tmax',1.)
        J=m.skel(t); W={k:float(np.clip((t-a)/(b-a),0,1)) for k,(a,b) in win.items()}
        lo={k:'B' if w>=1 else 'A' for k,w in W.items()}; hi={k:'A' if w<=0 else 'B' for k,w in W.items()}
        for l in m.cfg['layers']:
            if 'tex' in l:
                cur=l['tex'][0][2]; lo[l['name']]=hi[l['name']]=cur
                for a,b,x in l['tex'][1:]:
                    if t>=b: lo[l['name']]=hi[l['name']]=x
                    elif t>a: hi[l['name']]=x; W[l['name']+str(a)]=(t-a)/(b-a)
        f=small(m.side(t,lo,J)); c0=m.cov
        mid=[w for w in W.values() if 0<w<1]
        if mid: g=small(m.side(t,hi,J)); f=f*(1-mid[0])+g*mid[0] if m.cfg.get('mix') and mid[0]==W.get('*') else closed(film(f,g,mid[0],around(c0,m.cov)),f,g,mid[0],c0,m.cov); m.cov=np.maximum(c0,m.cov)
        if t<.03 and not m.cfg.get('offA'): k=1-t/.03; f=f*(1-k)+small(photo(m.cfg.get('src',(m.name+'-0',))[0]))*k
        fr.append(f); m.covs=getattr(m,'covs',[])+[m.cov]
    return fr
def closed(f,a,b,w,ca,cb):
    """The blend of a and b must not let light shine through the body."""
    ca,cb=(cv2.resize(c,(OUT,OUT),interpolation=cv2.INTER_AREA) for c in (ca,cb)); one=np.maximum(ca,cb)>.9
    k=((np.minimum(ca,cb)>.9)&(f[...,2]>np.maximum(a[...,2],b[...,2])+9)).astype(np.uint8)
    n,l,st,_=cv2.connectedComponentsWithStats((one&(f[...,2]-f[...,0]>15)&(f[...,2]>60)).astype(np.uint8)); rim=cv2.dilate((~one).astype(np.uint8),np.ones((13,13)))>0
    k|=np.isin(l,np.setdiff1d(np.arange(1,n),np.unique(l[rim]))).astype(np.uint8)          # a hole with body all round it
    k=cv2.GaussianBlur(cv2.dilate(k,np.ones((11,11))).astype(np.float32)*one,(0,0),1.5)[...,None]
    wa,wb=(ca**12*(1-w)+1e-4)[...,None],(cb**12*w+1e-4)[...,None]
    return f*(1-k)+(a*wa+b*wb)/(wa+wb)*k
def small(f): return np.asarray(Image.fromarray(np.clip(f+.5,0,255).astype(np.uint8)).resize((OUT,OUT),Image.LANCZOS)).astype(np.float32)
def encode(name,seq):
    raw=np.clip(np.stack(seq).astype(np.int16)+np.array(BIAS,np.int16),0,255).astype(np.uint8).tobytes()
    base=['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{OUT}x{OUT}','-r',str(FPS),'-i','-','-vf','scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-an']
    for crf in range(22,34,2):          # keep every loop under 145 KB
        subprocess.run(base+['-c:v','libx264','-profile:v','baseline','-level','3.1','-preset','veryslow','-crf',str(crf),'-tune','animation','-movflags','+faststart',f'{OUTDIR}/clips/{name}.mp4'],input=raw,check=True)
        if os.path.getsize(f'{OUTDIR}/clips/{name}.mp4')<145*1024: break
    return [round(os.path.getsize(f'{OUTDIR}/clips/{name}.{e}')/1024) for e in('mp4',)]
def sheet(name,fr,k=10):
    ix=np.linspace(0,len(fr)-1,k+2).round().astype(int)[1:-1]; b=(np.abs(np.stack(fr[::4]).astype(int)-fr[0]).max((0,3))>25)
    ims=[fr[i] for i in ix]; W=np.concatenate([np.concatenate(ims[:k//2],1),np.concatenate(ims[k//2:],1)])
    Image.fromarray(((W/255.)**.75*255).astype(np.uint8)).save(f'{OUTDIR}/sheets/{name}.png')
if __name__=='__main__':
    for n in sys.argv[1:]:
        t0=time.time(); m=Move(n,MOVES[n]); d,h0,h1=T.get(n) or MOVES[n]['time']; u8=lambda q:np.clip(q+.5,0,255).astype(np.uint8)
        fr=[u8(f) for f in path(m,round(d*FPS))]
        np.save(f'{OUTDIR}/work/fr_{n}.npy',np.stack(fr))
        if MOVES[n].get('then'):        # a second phase that starts where the first ends (other leg)
            c2=dict(MOVES[MOVES[n]['then']]); c2['offA']=float(m.dx[0]); m2=Move(MOVES[n]['then'],c2); f2=[u8(f) for f in path(m2,round(d*FPS))]
            seq=[fr[0]]*max(1,round(h0*FPS))+fr[1:-1]+[fr[-1]]+f2[1:-1]+[f2[-1]]*max(1,round(h1*FPS))+f2[-2:0:-1]+[fr[-1]]+fr[-2:0:-1]; fr=fr+f2
        elif MOVES[n].get('airhop'):    # feet leave the floor from the tall pose
            px,k=MOVES[n]['airhop']; J=m.skel(0.); air=[]
            for i in range(1,k):
                h=px*4*(i/k)*(1-i/k)
                air.append(u8(small(m.side(0.,'A',{q:v-np.array([0,h]) for q,v in J.items()}))))
            seq=[fr[0]]+air+[fr[0]]+fr[1:-1]+[fr[-1]]+fr[-2:0:-1]; fr=air+fr
        elif MOVES[n].get('mirror'):      # second half shows the other side
            a,b=fr[0].astype(np.float32),fr[0][:,::-1].astype(np.float32); nr=around(m.covs[0],m.covs[0][:,::-1]); br=[u8(film(a,b,w,nr)) for w in (.2,.4,.6,.8)]
            rep=lambda f:f[1:-1]+[f[-1]]*max(1,round(h1*FPS))+f[-2:0:-1]
            seq=[fr[0]]*max(1,round(h0*FPS/2))+rep(fr)+[fr[0]]*max(1,round(h0*FPS/2))+br+[fr[0][:,::-1]]*max(1,round(h0*FPS/2))+[f[:,::-1] for f in rep(fr)]+[fr[0][:,::-1]]*max(1,round(h0*FPS/2))+br[::-1]
        else: seq=[fr[0]]*round(h0*FPS)+fr[1:-1]+[fr[-1]]*max(1,round(h1*FPS))+fr[-2:0:-1]
        np.save(f'{OUTDIR}/work/fr_{n}.npy',np.stack(fr)); print(n,len(seq),'frames',encode(n,seq),'KB',round(time.time()-t0),'s',flush=True)
        import crops; crops.crop(n,12)[0].save(f'{OUTDIR}/sheets/{n}.png')
