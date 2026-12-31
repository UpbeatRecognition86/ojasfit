"""The person of an app frame as colour and coverage (from the photo itself, see ../process_demos.py), and where files go."""
import os,sys,numpy as np,cv2
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,os.path.dirname(HERE))
import process_demos as pd; from studio import stage,wall,S,FLOOR,ROOM
D=pd.OUT+'/'; OUTDIR=os.environ.get('MOTION_OUT') or os.path.join(pd.MODELS,'motion')
for d in ('work','clips','sheets'): os.makedirs(f'{OUTDIR}/{d}',exist_ok=True)
_seq=None
def matte(key):
    """'squat-0' -> colour, coverage; '~squat-0' is the mirror image"""
    global _seq
    if key[0]=='~': F,A=matte(key[1:]); return F[:,::-1].copy(),A[:,::-1].copy()
    c=f'{OUTDIR}/work/matte_{key}.npz'
    if os.path.exists(c): z=np.load(c); return z['F'].astype(np.float32),z['A'].astype(np.float32)
    if _seq is None: _seq=pd.sequences()
    eid,n=key.rsplit('-',1); src,fr,flip=_seq[eid][int(n)]; F,A=pd.person(eid,src,fr)
    if flip: F,A=F[:,::-1],A[:,::-1]
    F=np.where((A>.3)[...,None],F,pd.near(F,A>.3)).astype(np.float32)      # colour runs on past the edge
    np.savez_compressed(c,F=F.astype(np.float16),A=A.astype(np.float16)); return F,A.astype(np.float32).copy()
