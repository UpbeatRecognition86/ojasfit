"""python qa.py [<id> ...]  -> sheets/qa_<id>.jpg: the finished mp4 at 10 frames a second. Fails if the light is not the same in every frame."""
import sys,glob,os,subprocess,numpy as np,cv2
from PIL import Image
from matte import OUTDIR,ROOM
N=720; R=cv2.resize(ROOM,(N,N),interpolation=cv2.INTER_AREA); LOWER=560          # below this the shadow moves
# patch: the largest change of a 16 px square between two frames. Up to 4 of 255 is compression beside a moving limb.
def frames(f): return np.frombuffer(subprocess.run(['ffmpeg','-loglevel','error','-i',f,'-vf','scale=in_color_matrix=bt709:in_range=tv,format=rgb24','-f','rawvideo','-'],capture_output=True,check=True).stdout,np.uint8).reshape(-1,N,N,3)
def check(n):
    f=frames(f'{OUTDIR}/clips/{n}.mp4'); top=f[:,:LOWER].astype(np.int16); want=R[:LOWER]
    free=np.ones((LOWER,N),bool)
    for q in top: free&=np.abs(q-want).max(2)<14                                # wall that no part of the body ever covers
    free=cv2.erode(free.astype(np.uint8),np.ones((15,15)))>0
    m=np.array([q[free].mean() for q in top]); err=float(np.mean([(q[free]-want[free]).mean() for q in top]))
    worst=float(max(np.abs(cv2.boxFilter((a.astype(np.float32)-b).mean(2),-1,(16,16)))[free].max() for a,b in zip(top[1:],top[:-1])))
    r=dict(frames=len(f),free=round(float(free.mean()),2),step=round(float(np.abs(np.diff(m)).max()),3),range=round(float(np.ptp(m)),3),patch=round(worst,2),off=round(err,2))
    s=f[::3]; z=360; c=8; W=np.zeros((-(-len(s)//c)*z,c*z,3),np.uint8)
    for i,q in enumerate(s): W[i//c*z:i//c*z+z,i%c*z:i%c*z+z]=cv2.resize(q,(z,z),interpolation=cv2.INTER_AREA)
    Image.fromarray(W).save(f'{OUTDIR}/sheets/qa_{n}.jpg',quality=88); return r
if __name__=='__main__':
    ids=sys.argv[1:] or sorted(os.path.basename(f)[:-4] for f in glob.glob(f'{OUTDIR}/clips/*.mp4')); bad=[]
    for n in ids:
        r=check(n); ok=r['free']>.3 and r['range']<.6 and r['patch']<4.5 and abs(r['off'])<1.8; bad+=[] if ok else [n]; print('ok ' if ok else 'BAD',n,r,flush=True)
    print(len(ids),'clips,',len(bad),'bad',*bad); sys.exit(bool(bad))
