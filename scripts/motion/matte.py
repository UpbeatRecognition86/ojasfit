"""Cut the person out of an app frame (known background), returning colour (bled past the edge) and alpha."""
import json,os,sys,importlib.util,numpy as np,cv2
from PIL import Image
REPO=os.environ.get('OJAS_REPO','/home/user/ojasfit-int'); D=REPO+'/public/demo/'
HERE=os.path.dirname(os.path.abspath(__file__))
s=importlib.util.spec_from_file_location('pd',REPO+'/scripts/process_demos.py');pd=importlib.util.module_from_spec(s);s.loader.exec_module(pd)
BG=np.asarray(pd.background()).astype(np.float32); FLOOR=pd.FLOOR; S=960
_h=None
LOOSE={'leg_raise-0'}
def shadow_mask(spans,strength=150):
    """spans: [(x0,x1,opacity)] contact spans; soft ellipse the same way the app frames have it"""
    m=np.zeros((S,S),np.float32)
    for x0,x1,o in spans:
        pad=(x1-x0)*0.12+10; t=np.zeros((S,S),np.uint8)
        cv2.ellipse(t,(int(round((x0+x1)/2*16)),int(round((FLOOR+1)*16))),(int(((x1-x0)/2+pad)*16),160),0,0,360,int(strength*o),-1,cv2.LINE_AA,4)
        m=np.maximum(m,cv2.GaussianBlur(t,(0,0),10).astype(np.float32)/255)
    return m
def plate(spans):
    m=shadow_mask(spans)[...,None]; return BG*(1-m)+np.array([4,5,12],np.float32)*m
def matte(key):
    global _h
    if key[0]=='~':
        F,A,(a,b)=matte(key[1:]); return F[:,::-1].copy(),A[:,::-1].copy(),(S-b,S-a)
    c=f'{HERE}/work/matte_{key}.npz'
    if os.path.exists(c): z=np.load(c); return z['F'].astype(np.float32),z['A'].astype(np.float32),tuple(z['span'])
    if _h is None:
        import onnxruntime as ort; _h=ort.InferenceSession(HERE+'/models/u2net_human_seg.onnx',providers=['CPUExecutionProvider'])
    im=Image.open(f'{D}{key}.webp').convert('RGB'); I=np.asarray(im).astype(np.float32)
    u=pd.predict(_h,pd.lifted(im),320,(0.229,0.224,0.225))
    ex=u>0.5; ys,xs=np.where(ex); bot=ys.max()+1; ph=bot-ys.min()
    # everything clearly different from the empty background is person
    d0=np.abs(I-BG).max(2)
    rows=ex[bot-max(6,ph//12):bot].any(0); low=np.where(rows)[0]
    # refine contact span with the skin/cloth near the floor
    B=plate([(low.min(),low.max(),1)])
    d=cv2.GaussianBlur(np.abs(I-B).max(2),(0,0),0.8)
    near=cv2.dilate(ex.astype(np.uint8),np.ones((25,25)))
    L=json.load(open(HERE+'/work/pose.json')).get(key)          # the network can miss dark cloth: also look around the pose
    if L and key in LOOSE:
        for i,j,r in [(11,23,62),(12,24,62),(23,25,42),(24,26,42),(25,27,30),(26,28,30)]:
            cv2.line(near,(int(L[i][0]),int(L[i][1])),(int(L[j][0]),int(L[j][1])),1,2*r)
    k=((d>9)|((key in LOOSE)&(d>5)&(near>0)&(cv2.GaussianBlur(np.abs(I-B).max(2),(0,0),4)>7)))&(near>0)
    k=k.astype(np.uint8)
    # near the floor the shadow is dark like cloth: trust the network + skin there
    skin=(I[...,0]-I[...,2]>4)
    fl=np.arange(S)[:,None]>FLOOR-28
    k=np.where(fl,((u>0.5)|(skin&(d>9))).astype(np.uint8)&(d>5).astype(np.uint8),k)
    k=cv2.morphologyEx(k.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((5,5)))
    # fill pinholes, drop crumbs
    n,l,st,_=cv2.connectedComponentsWithStats(1-k); 
    for i in range(1,n):
        if st[i,4]<700 : k[l==i]=1
    n,l,st,_=cv2.connectedComponentsWithStats(k)
    for i in range(1,n):
        if st[i,4]<400: k[l==i]=0
    inn=cv2.erode(k,np.ones((5,5))); out=cv2.dilate(k,np.ones((3,3)))
    w=cv2.GaussianBlur(inn.astype(np.float32),(0,0),3)+1e-4
    Fl=np.stack([cv2.GaussianBlur(I[...,c]*inn,(0,0),3)/w for c in range(3)],2)
    v=Fl-B; a=((I-B)*v).sum(2)/np.maximum((v*v).sum(2),60)
    A=np.where(inn>0,1,np.where(out>0,np.clip(a,0,1),0)); A=np.where((inn==0)&(w<2e-3),k,A)
    # bleed interior colour outwards
    F=I.copy(); un=inn==0
    idx=cv2.distanceTransformWithLabels((1-inn).astype(np.uint8),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)[1]
    ly,lx=np.where(inn>0); lut=np.zeros((idx.max()+1,2),int); lut[idx[ly,lx]]=np.stack([ly,lx],1)
    near=I[lut[idx][...,0],lut[idx][...,1]]
    F[un]=near[un]; F=np.where(un[...,None],cv2.GaussianBlur(F,(0,0),1.2),F)
    np.savez_compressed(c,F=F.astype(np.uint8),A=A.astype(np.float16),span=np.array([low.min(),low.max()]))
    return F,A.astype(np.float32),(low.min(),low.max())
if __name__=='__main__':
    for k in sys.argv[1:]:
        F,A,sp=matte(k); g=np.array([0,170,0]); o=(F*0.004)**0.6*255*A[...,None]+g*(1-A[...,None])
        Image.fromarray(np.clip(o,0,255).astype(np.uint8)).save(f'{HERE}/work/m_{k}.png')
