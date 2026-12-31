"""tight contact sheet from saved frames: crops.py id [k] [t0 t1]"""
import sys,numpy as np
from PIL import Image
from matte import OUTDIR
def crop(n,k=10,a=0,b=1):
    f=np.load(f'{OUTDIR}/work/fr_{n}.npy',mmap_mode='r'); N=len(f); d=(np.abs(np.stack(f[::3]).astype(int)-f[0,5,5].astype(int)).max(0).max(-1))
    s=np.stack(f[::3]).astype(int); e=np.concatenate([s.max(0)-s.min(0),((s[0,...,0:1]-s[0,...,2:3])>-8)*99],-1).max(-1)>28
    ys,xs=np.where(e[:660]); y0,y1,x0,x1=max(ys.min()-15,0),min(max(ys.max(),640)+25,720),max(xs.min()-15,0),min(xs.max()+15,720)
    ix=np.linspace(a*(N-1),b*(N-1),k).round().astype(int); ims=[f[i,y0:y1,x0:x1] for i in ix]
    cols=k//2 if (x1-x0)*k/2<2600 else max(1,2600//(x1-x0)); rows=[ims[i:i+cols] for i in range(0,k,cols)]
    while len(rows[-1])<cols: rows[-1].append(ims[0]*0)
    W=np.concatenate([np.concatenate(r,1) for r in rows]); return Image.fromarray(((W/255.)**.75*255).astype(np.uint8)),ix
if __name__=='__main__':
    n=sys.argv[1]; k=int(sys.argv[2]) if len(sys.argv)>2 else 10; r=[float(x) for x in sys.argv[3:5]] or [0,1]
    im,ix=crop(n,k,*r); im.save(f'{OUTDIR}/sheets/{n}.png' if len(sys.argv)<5 else f'{OUTDIR}/work/z_{n}.png'); print(n,im.size,ix)
