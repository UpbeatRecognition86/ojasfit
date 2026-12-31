"""python breathe.py <id> [...]  -> a hold with quiet breathing: chest swells, head and shoulders ride with it, contact points stay still"""
import sys; from make import *; from rig import matte,stage,wall,OUTDIR
# blobs: centre x,y, width along x, y (960 px frame), movement at the top of the breath
H={
 'breathing':[(480,520,95,85,'swell',.028),(480,400,120,110,'move',0,-3.6)],
 'plank':[(500,690,150,60,'move',0,-3.0),(760,690,90,70,'move',0,-1.8)],
 'hollow_hold':[(420,790,130,60,'move',0,-3.0),(120,640,150,110,'move',.4,-3.2),(800,690,170,90,'move',0,-3.0)],
 'wall_sit':[(500,560,60,75,'move',3.6,0),(490,400,80,70,'move',.6,-2.4)],
 'child_pose':[(350,690,190,85,'move',0,-4.2)],
 'cobra':[(640,650,80,85,'move',3.4,-1.0),(700,470,95,80,'move',.8,-2.6)],
 'downdog':[(480,640,110,100,'move',1.6,-3.0)],
 'forward_fold':[(470,560,110,110,'move',.6,-3.4),(560,720,60,70,'move',0,-2.0)],
 'overhead_stretch':[(500,470,55,75,'move',3.0,-.8),(500,280,90,140,'move',0,-3.8)],
}
def run(n,sec=4.0):
    F,A=matte(n+'-0'); I=np.dstack([F*A[...,None],A]).astype(np.float32); W=wall(n,A); dx=np.zeros((S,S),np.float32); dy=dx.copy()
    for cx,cy,wx,wy,k,*v in H[n]:
        g=np.exp(-(((xx-cx)/wx)**2+((yy-cy)/wy)**2)/2)
        if k=='swell': dx+=g*(xx-cx)*v[0]; dy+=g*(yy-cy)*v[0]
        else: dx+=g*v[0]; dy+=g*v[1]
    N=round(sec*FPS); fr=[]; back=stage(A,W)          # the body moves by three pixels: the shadow can stay
    for i in range(N):
        p=i/N; a=(1-np.cos(2*np.pi*(p/.45)*.5))/2 if p<.45 else (1+np.cos(np.pi*(p-.45)/.55))/2   # a little quicker in than out
        J=cv2.remap(I,(xx-dx*a).astype(np.float32),(yy-dy*a).astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE) if i else I
        k=np.clip(J[...,3:],0,1); fr.append(np.clip(small(back*(1-k)+np.clip(J[...,:3],0,255))+.5,0,255).astype(np.uint8))
    print(n,N,'frames',encode(n,fr),'KB',flush=True); np.save(f'{OUTDIR}/work/fr_{n}.npy',np.stack(fr[:N//2]))
    a,b=fr[0].astype(int),fr[round(N*.45)].astype(int); W=np.concatenate([a,b,np.clip(np.abs(b-a)*4,0,255)],1)
    Image.fromarray(((W/255.)**.75*255).astype(np.uint8)).save(f'{OUTDIR}/sheets/{n}.png')
if __name__=='__main__':
    for n in sys.argv[1:] or H: run(n)
