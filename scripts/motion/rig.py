"""Turns the start and end photo of an exercise into a moving loop.
Body joints -> joint angles are interpolated -> both cut-outs are bent to the same skeleton, limb by limb ->
FILM bridges the short middle stretch where the picture source changes from the start photo to the end photo."""
import json,os,sys,subprocess,numpy as np,cv2,numba as nb
from PIL import Image
from matte import pd,matte,stage,wall,ROOM,FLOOR,S,HERE,OUTDIR,D
P=json.load(open(HERE+'/pose.json'))
LM={'sh':(11,12),'el':(13,14),'wr':(15,16),'ix':(19,20),'pk':(17,18),'hp':(23,24),'kn':(25,26),'an':(27,28),'to':(31,32),'he':(29,30),'ea':(7,8)}
RAD=dict(clav=26,torso=58,neck=26,head=62,upper=25,fore=21,hand=20,thigh=40,shin=27,foot=24)

def joints(key,cfg,which):
    L=P[key.lstrip('~')]; J={}
    if key[0]=='~':
        sw={1:4,2:5,3:6,9:10}; sw.update({i:i+1 for i in range(7,33,2) if i>=7}); sw={**sw,**{b:a for a,b in sw.items()}}
        L=[[S-L[sw.get(i,i)][0]]+list(L[sw.get(i,i)][1:]) for i in range(33)]
    for n,(l,r) in LM.items():
        J[n+'L'],J[n+'R']=np.array(L[l][:2]),np.array(L[r][:2]); J[n+'M']=(J[n+'L']+J[n+'R'])/2
    J['no']=np.array(L[0][:2])
    for k,v in cfg.get('fix',{}).get(which,{}).items(): J[k]=np.array(v,float)
    for n in LM:                                   # recompute the middles after hand corrections
        if n+'M' not in cfg.get('fix',{}).get(which,{}): J[n+'M']=(J[n+'L']+J[n+'R'])/2
    for s in 'LRM':
        w=J['wr'+s]; d=(J['ix'+s]+J['pk'+s])/2-w; J['hn'+s]=w+d*1.9     # fingertip direction
        J['pe'+s]=J['hp'+s]
    J['nkM']=J['eaM']+np.array([0,cfg.get('nk',55.)])
    J['hd']=J['no'] if cfg.get('view','side')=='side' else J['eaM']+(J['eaL']-J['eaR'])/2
    for k,v in cfg.get('fix',{}).get(which,{}).items(): J[k]=np.array(v,float)
    return J
KIND={('hp','sh'):'torso',('sh','ea'):'neck',('ea','hd'):'head',('sh','el'):'upper',('el','wr'):'fore',('wr','hn'):'hand',('hp','nk'):'torso',('nk','ea'):'head',('nk','sh'):'clav',('hp','kn'):'thigh',('kn','an'):'shin',('an','to'):'foot'}
def kind(b): return KIND.get((b[0][:2],b[1][:2])) or KIND.get((b[1][:2],b[0][:2])) or 'torso'
def chain(*js): return list(zip(js[:-1],js[1:]))

def segdist(p,a,b):
    d=b-a; t=np.clip(((p-a)@d)/max(d@d,1e-6),0,1); return np.linalg.norm(p-(a+t[...,None]*d),axis=-1),t

disc=lambda k:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(k,k))
yy,xx=np.mgrid[0:S,0:S].astype(np.float32); PIX=np.stack([xx,yy],-1)

def build(key,cfg,which):
    """cut the photo into layers: colour, alpha, bone weights"""
    F,A=matte(key); J=joints(key,cfg,which); A=A.copy()
    for poly in cfg.get('erase',{}).get(which,[]):
        e=np.zeros((S,S),np.uint8); cv2.fillPoly(e,[np.array(poly,np.int32)],1); A[e>0]=0
    prop=cfg.get('static',{}).get(which)
    lab=F.astype(np.float32); skin=(lab[...,0]-lab[...,2])>np.maximum(9,0.16*lab[...,0]); skin=cv2.medianBlur(skin.astype(np.uint8),5)>0
    if prop is not None:
        e=np.zeros((S,S),np.uint8)
        for q_ in prop: cv2.fillPoly(e,[np.array(q_,np.int32)],1)
        A[(e>0)&~(cv2.dilate(skin.astype(np.uint8),np.ones((3,3)))>0)]=0
        for q_ in cfg['static'].get('bare'+which,[]):     # only bare skin here, right beside the chair: its dark edge must not travel with the leg
            z=np.zeros((S,S),np.uint8); cv2.fillPoly(z,[np.array(q_,np.int32)],1)
            sk=cv2.morphologyEx(skin.astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(15,15)))
            core=cv2.erode(sk,np.ones((5,5)))>0; edge=np.clip(cv2.GaussianBlur(cv2.erode(sk,np.ones((3,3))).astype(np.float32),(0,0),1.5)*1.6-.3,0,1)
            F=np.where(((z>0)&~core)[...,None],pd.near(F,core),F).astype(np.float32); A=np.where(z>0,np.minimum(A,edge),A).astype(np.float32)
    layers=cfg['layers']; rad={**RAD,**cfg.get('rad',{})}
    dist={}
    for l in layers:
        for b in l['bones']:
            d,t=segdist(PIX,J[b[0]],J[b[1]]); dist[(l['name'],b)]=(d/l.get('rad',{}).get(kind(b),rad[kind(b)]),t)
    own=np.full((S,S),-1,np.int32); vis=A>0.02
    gone=lambda l: which in l.get('clone',{}) and not cfg.get('swapB')
    arms=[i for i,l in enumerate(layers) if l.get('limb')=='arm' and not gone(l)]; legs=[i for i,l in enumerate(layers) if l.get('limb')=='leg' and not gone(l)]
    body=[i for i,l in enumerate(layers) if not l.get('limb')]
    bodyd=np.min([dist[(layers[i]['name'],b)][0] for i in body+legs for b in layers[i]['bones']],0)
    headd=np.min([dist[(layers[i]['name'],b)][0] for i in body for b in layers[i]['bones'] if kind(b) in('neck','head')]+[np.full((S,S),9.)],0)
    share={}; aroot={}
    best=np.full((S,S),1e9)
    for i in arms:
        l=layers[i]; J0,J1=(J[q] for q in l['bones'][0]); u=((PIX-J0)@(J1-J0))/max((J1-J0)@(J1-J0),1)
        for b in l['bones']:
            n,t=dist[(l['name'],b)]; k=kind(b)
            ok=skin&(n<(l.get('reach'+which) or l.get('reach',1.4)))
            if k=='upper': ok=(ok&(n<headd*.8)&(u>.12))|((~skin)&(n<(l.get('cloth'+which) or l.get('cloth',1.0)))&(t<l.get('sleeve',.62))&(u>l.get('u0',-.6)))
            else: ok|=(n<1.25)&(bodyd>1.0)
            if k=='upper': ok|=(~skin)&(n<1.7)&(u>.1)&(bodyd>(l.get('out'+which) or l.get('out',.92)))&(headd>.8)
            if i<min(body): ok&=skin|(bodyd>l.get('behind',.8))
            ok&=vis&(n<best); best[ok]=n[ok]; own[ok]=i
            if k=='upper': zone=(n<1.8)&(t<l.get('sleeve',.62)); root=(~skin)&(u<l.get('root',.18))&(n<1.6)
        nears=cv2.dilate((skin&(own==i)).astype(np.uint8),np.ones((5,5)))>0
        own[(own==i)&~skin&~zone&~nears]=-1; aroot[i]=root&(own==i)
        # the thin dark rim beside a bare arm belongs to nobody: hide it
    armskin=np.isin(own,[i for i in arms if i>max(body)])&skin; rim=(cv2.dilate(armskin.astype(np.uint8),np.ones((7,7)))>0)&(own<0)
    lgb=np.full((S,S),1e9); lgo=np.full((S,S),-1)
    for i in legs:
        l=layers[i]; J0,J1=(J[q] for q in l['bones'][0]); u=((PIX-J0)@(J1-J0))/max((J1-J0)@(J1-J0),1)
        for b in l['bones']:
            n,t=dist[(l['name'],b)]; k=kind(b); ok=(n<l.get('reach',1.35)) if k=='thigh' else (n<1.7)
            ok=ok&vis&(own<0)&(n<lgb); 
            if k!='thigh': ok&=(u>.5)
            elif i>max(body): ok&=(u>l.get('cut',-.06))&(n<l.get('taper',.7)+1.3*np.maximum(u,0))
            elif 'taper' in l: ok&=(n<l['taper']+1.3*np.maximum(u,0))
            lgb[ok]=n[ok]; lgo[ok]=i
        share[i]=(lgo==i)&(u<l.get('cut',0.0))&(i<max(body))      # root disc: visible in both layers
    own=np.where((own<0)&(lgo>=0),lgo,own)
    for i in share: own[share[i]&(lgo==i)]=body[0]
    lim=own.copy(); lim[np.isin(lim,body)]=-1
    rest=vis&(own<0); near=np.full((S,S),1e9)
    for i in body+legs:
        for b in layers[i]['bones']:
            n,t=dist[(layers[i]['name'],b)]; m=rest&(n<near); near[m]=n[m]; own[m]=i
    for nm,poly in cfg.get('claim',{}).get(which,{}).items():     # hand-drawn limb where the automatic cut fails
        ii=[l['name'] for l in layers].index(nm); e=np.zeros((S,S),np.uint8); cv2.fillPoly(e,[np.array(poly,np.int32)],1)
        own[own==ii]=body[0]; own[(e>0)&vis]=ii
    for nm,poly in cfg.get('add',{}).get(which,{}).items():       # a part of a limb that the automatic cut gave to the body
        e=np.zeros((S,S),np.uint8); cv2.fillPoly(e,[np.array(poly,np.int32)],1); own[(e>0)&vis]=[l['name'] for l in layers].index(nm)
    for nm,yv in cfg.get('limbcloth',{}).get(which,{}).items():   # cloth above this line is shirt, not leg
        ii=[l['name'] for l in layers].index(nm); own[(own==ii)&(yy<yv)&~(cv2.dilate(skin.astype(np.uint8),np.ones((5,5)))>0)]=body[0]
    own[~vis]=-1
    hd1=np.min([dist[(layers[i]['name'],b)][0] for i in body for b in layers[i]['bones'] if kind(b)=='head']+[np.full((S,S),9.)],0)<.95
    out=[]
    for i,l in enumerate(layers):
        m=own==i
        if i in share: m|=share[i]&(lgo==i)
        if i in body:
            for r_ in aroot.values(): m|=r_
        if gone(l): m=np.zeros_like(m)
        if i in body and which in cfg.get('noskin',''): m&=~(skin&(headd>1.0))
        for pt in cfg.get('limbcut',{}).get(which,{}).get(l['name'],[]):
            e=np.zeros((S,S),np.uint8); cv2.fillPoly(e,[np.array(pt,np.int32)],1); m=m&(e==0)
        if i in body and cfg.get('bodycut',{}).get(which):
            e=np.zeros((S,S),np.uint8); cv2.fillPoly(e,[np.array(cfg['bodycut'][which],np.int32)],1); m&=e==0
        # thin dark slivers left over from a removed limb
        op=cv2.morphologyEx(m.astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))>0
        near_op=cv2.dilate(op.astype(np.uint8),np.ones((3,3)))>0
        if l.get('limb')!='arm':
            m&=near_op|(skin&(cv2.dilate(armskin.astype(np.uint8),np.ones((13,13)))==0))|hd1
            nc,cl_,st,_=cv2.connectedComponentsWithStats(m.astype(np.uint8))
            for c_ in range(1,nc):
                if st[c_,4]<.03*m.sum(): m[cl_==c_]=False
        if l.get('limb')=='arm' and m.any():
            nc,cl_,st,_=cv2.connectedComponentsWithStats(m.astype(np.uint8))
            for c_ in range(1,nc):
                if st[c_,4]<.05*m.sum(): m[cl_==c_]=False
        F2=F.copy()
        extra=np.zeros((S,S),bool)
        if l.get('limb')!='arm' and m.any():
            m=m&~rim; arm=((lim>i)|rim)&vis&~m
            # the body continues underneath a limb that crosses it
            hull=np.zeros((S,S),bool)
            for b in l['bones']:
                n,t=dist[(l['name'],b)]; hull|=(n<(cfg.get('fill'+which) or cfg.get('fill',.8 if kind(b)=='torso' else .95)))
            if cfg.get('hull',{}).get(which):
                h=np.zeros((S,S),np.uint8); cv2.fillPoly(h,[np.array(cfg['hull'][which],np.int32)],1); hull|=h>0
            cl=cv2.morphologyEx((m|(rim&False)).astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(l.get('close',61),)*2))>0
            extra=arm&((hull&(not l.get('limb')))|cl)
            if l.get('fillroot') and (l['fillroot'] is True or which in l['fillroot']):
                n,t=dist[(l['name'],l['bones'][0])]; extra|=arm&(n<.92)
            pt=cfg.get('patch',{}).get(which,{}).get(l['name'])       # cloth that the photo shows only as part of a limb
            if pt:
                h=np.zeros((S,S),np.uint8); cv2.fillPoly(h,[np.array(pt,np.int32)],1); extra|=(h>0)&(A>.5)&~m
            for pt in cfg.get('nofill',{}).get(which,[]):
                h=np.zeros((S,S),np.uint8); cv2.fillPoly(h,[np.array(pt,np.int32)],1); extra&=h==0
            if extra.any():
                src=cfg.get('fillsrc','cloth'); good=m&(~cv2.dilate(skin.astype(np.uint8),np.ones((9,9))).astype(bool))&(A>.98)
                idx=cv2.distanceTransformWithLabels((~good).astype(np.uint8),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)[1]
                ly,lx=np.where(good); lut=np.zeros((idx.max()+1,2),int); lut[idx[ly,lx]]=np.stack([ly,lx],1)
                nr=F[lut[idx][...,0],lut[idx][...,1]]; bl=cv2.GaussianBlur(nr,(0,0),7); md=cfg.get('med',.55); bl=(1-md)*bl+md*np.median(F[good],0) if good.sum()>50 else bl
                hole=cv2.dilate((extra).astype(np.uint8),np.ones((5,5)))>0
                hole&=~good; F2[hole&(m|extra)]=bl[hole&(m|extra)]
                hz=np.min([dist[(l['name'],b)][0] for b in l['bones'] if kind(b) in('head','neck')]+[np.full((S,S),9.)],0)<.95
                hz=hz|rim|(which in cfg.get('fillany',''))
                if hz.any() and which in cfg.get('headfill','AB'):
                    g2=m&(A>.98)&(cv2.dilate(armskin.astype(np.uint8),np.ones((9,9)))==0)
                    idx=cv2.distanceTransformWithLabels((~g2).astype(np.uint8),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)[1]
                    ly,lx=np.where(g2); lut=np.zeros((idx.max()+1,2),int); lut[idx[ly,lx]]=np.stack([ly,lx],1)
                    nb_=cv2.GaussianBlur(F[lut[idx][...,0],lut[idx][...,1]],(0,0),3); zz=hz&hole&(m|extra); F2[zz]=nb_[zz]
            if cfg.get('lit') and l['name']=='body' and extra.any():
                # The shirt is lit from the front. What an arm covered, and the shade beside it, takes the light of
                # the rows where the whole width of the shirt is seen: from the back (0) to the chest (1).
                y0,y1,rows=cfg['lit']; al=m|extra; xs=[(np.where(al[y])[0][[0,-1]] if al[y].any() else (0,1)) for y in range(S)]; q=np.linspace(0,1,41)
                pr=cv2.GaussianBlur(np.median([np.stack([np.interp(q,np.linspace(0,1,int(xs[y][1]-xs[y][0])+1),F[y,xs[y][0]:xs[y][1]+1,c]) for c in range(3)],-1) for y in range(*rows)],0).astype(np.float32),(1,9),0,sigmaY=2)
                lit=np.stack([np.stack([np.interp((np.arange(S)-xs[y][0])/max(1,xs[y][1]-xs[y][0]),q,pr[:,c]) for c in range(3)],-1) for y in range(S)]).astype(np.float32)
                w=cv2.GaussianBlur((cv2.dilate((extra|armskin).astype(np.uint8),disc(61))>0).astype(np.float32),(0,0),9)*np.clip((yy-y0)/20,0,1)*np.clip((y1-yy)/20,0,1); F2=F2*(1-w[...,None])+lit*w[...,None]
        a=np.where(m|extra,A,0).astype(np.float32)
        if extra.any(): a=np.where(extra,1,a)
        # keep outer edges, soften cuts through the inside of the body
        inner=cv2.GaussianBlur((m|extra).astype(np.float32),(0,0),1.2); inner=np.clip((inner-.15)/.7,0,1)
        big=cv2.dilate((m|extra).astype(np.uint8),np.ones((3,3)))
        a=np.minimum(np.where(big>0,np.maximum(A,a),0),inner) if l.get('limb') or True else a
        # overlap at the joint so that no gap opens: limb root disc already in capsule
        # colours bleed out of the layer
        solid=(a>.9)&(m|extra)
        if l.get('limb')=='arm':
            ck=np.where(cv2.dilate((skin&m).astype(np.uint8),np.ones((9,9)))>0,skin,True); solid&=ck; F2=np.where((m&~ck)[...,None],-1,F2)
        if solid.any():
            idx=cv2.distanceTransformWithLabels((~solid).astype(np.uint8),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)[1]
            ly,lx=np.where(solid); lut=np.zeros((idx.max()+1,2),int); lut[idx[ly,lx]]=np.stack([ly,lx],1)
            nr=F2[lut[idx][...,0],lut[idx][...,1]]; F2=np.where(((m|extra)&(F2[...,0]>=0))[...,None],F2,nr)
        # bone weights: nearest bone, then diffused inside the layer
        n=np.stack([dist[(l['name'],b)][0]+(4*(~skin&(A>.5)) if kind(b) in('shin','foot') and which in l.get('noshin','AB') else 0) for b in l['bones']],-1)
        if any(kind(b)=='foot' for b in l['bones']):
            f_=[k for k,b in enumerate(l['bones']) if kind(b)=='foot'][0]; n[...,f_]-=4*(~skin&(A>.5)&(dist[(l['name'],l['bones'][f_])][0]<1.3))
        lb=n.argmin(-1)
        a[a<0.02]=0; mk=cv2.dilate((a>0.02).astype(np.uint8),np.ones((19,19))).astype(np.float32)
        W=np.stack([(lb==k)*mk for k in range(len(l['bones']))],-1).astype(np.float32)
        for sg in l.get('soft',cfg.get('soft',(14,11,8))):
            ds=[cv2.GaussianBlur(W[...,k],(0,0),sg) for k in range(W.shape[2])]; W=np.stack(ds,-1)*mk[...,None]; W/=W.sum(-1,keepdims=True)+1e-6
        legk=[k for k,b in enumerate(l['bones']) if kind(b)=='shin']
        if legk and which in l.get('noshin','AB'):
            cz=cv2.GaussianBlur((~skin&(A>.5)).astype(np.float32),(0,0),3); ft=[k for k,b in enumerate(l['bones']) if kind(b)=='foot'][0]
            cz*=1-np.clip(W[...,ft]*3,0,1); W[...,legk[0]]*=1-.9*np.clip(cz*1.2-.1,0,1); W/=W.sum(-1,keepdims=True)+1e-6
        out.append(dict(F=F2,A=a,W=W,mk=mk))
    return dict(layers=out,J=J,cover=A)

def ang(v): return np.arctan2(v[1],v[0])
def interp(cfg,JA,JB,t):
    """skeleton at time t (0..1): bone angles and lengths blended, walking out from the planted joint"""
    J={}; 
    lag=cfg.get('lag',{})
    for a in cfg['anchor']:
        ua=lag[a](t) if a in lag else t; J[a]=JA[a]*(1-ua)+JB[a]*ua
    for (p,c) in cfg['tree']:
        k=kind((p,c)) if (p[:2],c[:2]) in KIND or (c[:2],p[:2]) in KIND else None
        va,vb=JA[c]-JA[p],JB[c]-JB[p]; ta,tb=ang(va),ang(vb); d=(tb-ta+np.pi)%(2*np.pi)-np.pi
        want=cfg.get('dir',{}).get(c)
        if want and np.sign(d)!=want: d+=2*np.pi*want
        u=lag[c](t) if c in lag else t
        L=np.hypot(*va)*(1-u)+np.hypot(*vb)*u; th=ta+d*u
        if c in cfg.get('bump',{}): am,t1=cfg['bump'][c]; th+=np.radians(am)*np.sin(np.pi*min(t/t1,1))**2
        J[c]=J[p]+L*np.array([np.cos(th),np.sin(th)])
        if c in cfg.get('linear',()): J[c]=J[p]+va*(1-u)+vb*u
    if 'ground' in cfg:                                 # jumps: feet touch the floor at both ends, small hop between
        g=cfg['ground']; low=max(J[q][1] for q in g); want=max(JA[q][1] for q in g)*(1-t)+max(JB[q][1] for q in g)*t-cfg.get('hop',0)*4*t*(1-t)
        J={k:v+np.array([0,want-low]) for k,v in J.items()}
    for (root,mid,end,*o) in cfg.get('ik',[]):          # planted (or stepping) hand or foot: solve the middle joint
        o=o[0] if o else {}; u=t
        if o: u=np.clip(t/o['t1'],0,1); u=u*u*(3-2*u)
        J[end]=JA[end]*(1-u)+JB[end]*u-np.array([0,o.get('lift',0)*np.sin(np.pi*u)])
        if o.get('straight'):          # leg seen from the front: it shortens instead of bowing outwards
            f=np.hypot(*(JA[mid]-JA[root]))/(np.hypot(*(JA[mid]-JA[root]))+np.hypot(*(JA[end]-JA[mid]))); J[mid]=J[root]+(J[end]-J[root])*f; continue
        l1=np.hypot(*(JA[mid]-JA[root]))*(1-t)+np.hypot(*(JB[mid]-JB[root]))*t
        l2=np.hypot(*(JA[end]-JA[mid]))*(1-t)+np.hypot(*(JB[end]-JB[mid]))*t
        v=J[end]-J[root]; d=np.hypot(*v); dd=np.clip(d,abs(l1-l2)+1,l1+l2-.01)
        sgn=lambda X:np.cross(np.append(X[end]-X[root],0),np.append(X[mid]-X[root],0))[2]
        s=np.sign(sgn(JB) if abs(sgn(JB))>abs(sgn(JA)) else sgn(JA))
        ca=np.clip((l1*l1+dd*dd-l2*l2)/(2*l1*dd),-1,1); th=ang(v)+s*np.arccos(ca)
        k=max(d/(l1+l2),1); J[mid]=J[root]+l1*k*np.array([np.cos(th),np.sin(th)])
    for (p,c) in cfg.get('tail',[]):                      # hands and feet hanging off a solved joint
        va,vb=JA[c]-JA[p],JB[c]-JB[p]; ta,tb=ang(va),ang(vb); d=(tb-ta+np.pi)%(2*np.pi)-np.pi
        L=np.hypot(*va)*(1-t)+np.hypot(*vb)*t; th=ta+d*t; J[c]=J[p]+L*np.array([np.cos(th),np.sin(th)])
    return J

@nb.njit(cache=True)
def raster(vx,vy,ux,uy,ok,mx,my,step,H,W):
    n,m=vx.shape
    for i in range(n-1):
        for j in range(m-1):
            if not(ok[i,j] and ok[i+1,j] and ok[i,j+1] and ok[i+1,j+1]): continue
            for q in range(2):
                if q==0: a=(i,j);b=(i,j+1);c=(i+1,j)
                else: a=(i+1,j+1);b=(i+1,j);c=(i,j+1)
                x0,y0,x1,y1,x2,y2=vx[a],vy[a],vx[b],vy[b],vx[c],vy[c]
                det=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
                if abs(det)<1e-3: continue
                lo=max(int(np.floor(min(x0,x1,x2))),0);hi=min(int(np.ceil(max(x0,x1,x2))),W-1)
                l2=max(int(np.floor(min(y0,y1,y2))),0);h2=min(int(np.ceil(max(y0,y1,y2))),H-1)
                for y in range(l2,h2+1):
                    for x in range(lo,hi+1):
                        w1=((x-x0)*(y2-y0)-(x2-x0)*(y-y0))/det; w2=((x1-x0)*(y-y0)-(x-x0)*(y1-y0))/det
                        if w1<-.001 or w2<-.001 or w1+w2>1.001: continue
                        mx[y,x]=ux[a]+(ux[b]-ux[a])*w1+(ux[c]-ux[a])*w2
                        my[y,x]=uy[a]+(uy[b]-uy[a])*w1+(uy[c]-uy[a])*w2
ST=5
gy,gx=np.mgrid[0:S+1:ST,0:S+1:ST]; 
def warp(layer,bones,J0,J1,cfg,sgn_ref=None):
    g=np.stack([gx,gy],-1).astype(np.float64); iy,ix=np.minimum(gy,S-1),np.minimum(gx,S-1)
    W=layer['W'][iy,ix].astype(np.float64); ok=layer['mk'][iy,ix]>0
    W=W/(W.sum(-1,keepdims=True)+1e-9)
    js=[]; 
    for b in bones:
        for q in b:
            if q not in js: js.append(q)
    jp=np.stack([J0[q] for q in js]); nj=((g[:,:,None]-jp)**2).sum(-1).argmin(-1); c=jp[nj]
    pos=np.zeros_like(g); th=np.zeros(g.shape[:2]); 
    rel=g-c; sc=np.zeros(g.shape[:2]); ax=np.zeros_like(g)
    ref=None; ths=[]
    for b in bones:
        v0,v1=J0[b[1]]-J0[b[0]],J1[b[1]]-J1[b[0]]; d=(ang(v1)-ang(v0)+np.pi)%(2*np.pi)-np.pi
        if ref is not None: d=ref+((d-ref+np.pi)%(2*np.pi)-np.pi)
        ref=d if ref is None else ref; ths.append(d)
    out=np.zeros_like(g)
    for k,b in enumerate(bones):
        v0,v1=J0[b[1]]-J0[b[0]],J1[b[1]]-J1[b[0]]; L0,L1=np.hypot(*v0),np.hypot(*v1); e=v0/L0; s=np.clip(L1/L0,.6,1.6)
        if kind(b) in('head','neck'): s=1
        r=c-J0[b[0]]; al=r@e; r2=r+(al*(s-1))[...,None]*e
        R=np.array([[np.cos(ths[k]),-np.sin(ths[k])],[np.sin(ths[k]),np.cos(ths[k])]])
        w=W[...,k]
        pos+=w[...,None]*(J1[b[0]]+r2@R.T); th+=w*ths[k]
        ar=rel@e; ax+=w[...,None]*((ar*(s-1))[...,None]*e)
    rel=rel+ax; co,si=np.cos(th),np.sin(th)
    out[...,0]=pos[...,0]+co*rel[...,0]-si*rel[...,1]; out[...,1]=pos[...,1]+si*rel[...,0]+co*rel[...,1]
    mx=np.full((S,S),-1.,np.float32); my=mx.copy()
    raster(out[...,0],out[...,1],g[...,0],g[...,1],ok,mx,my,ST,S,S)
    pre=np.dstack([layer['F']*layer['A'][...,None],layer['A']*255]).astype(np.float32)
    r=cv2.remap(pre,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=0)
    r[mx<0]=0
    return np.clip(r,0,255)

def fabric(C):
    """clothes are a neutral near-black with a little blue; skin, even in shade, is not"""
    D=cv2.GaussianBlur(C,(0,0),1.2); lum=D@np.array([.3,.59,.11],np.float32)
    return cv2.medianBlur(((D[...,0]-D[...,2]>-.04*lum)|(lum>75)).astype(np.uint8),7)==0
def thick(m): return cv2.dilate(cv2.morphologyEx(m.astype(np.uint8),cv2.MORPH_OPEN,disc(11)),disc(9))>0
def tidy(img,cov,head,slit=23,firm=False,fringe=False,crease=0,hips=()):
    """On a light wall every flaw of the outline shows. Fills slits between pieces of clothing, takes away dark
    slivers that are left beside a limb, and calms the edge of the clothes. img is colour times coverage.
    crease: how wide the fold between shirt and thigh is that the shorts bridge, instead of standing up as a lump."""
    C=img/np.maximum(cov,.02)[...,None]; body=cov>.5
    if not body.any(): return img,cov
    cloth=body&fabric(C); skin=body&~cloth
    far=(xx-head[0])**2+(yy-head[1])**2>95**2                                   # hair, beard and eyes stay as they are
    share=cv2.GaussianBlur(cloth.astype(np.float32),(0,0),8)/np.maximum(cv2.GaussianBlur(body.astype(np.float32),(0,0),8),.02)
    fill=(cv2.morphologyEx(body.astype(np.uint8),cv2.MORPH_CLOSE,disc(slit))>0)&~body&(share>.72)&far
    if crease:
        at=np.zeros((S,S),bool)
        for h,k,sh in hips:                                 # between the thigh and the chest, never between the two legs
            u,v=k-h,sh-h; q=u[0]*v[1]-u[1]*v[0]; x,y=xx-h[0],yy-h[1]
            if u@v>-.96*np.hypot(*u)*np.hypot(*v): at|=(np.hypot(x,y)<150)&((x*v[1]-y*v[0])/q>0)&((y*u[0]-x*u[1])/q>0)
        fill|=(cv2.morphologyEx(cloth.astype(np.uint8),cv2.MORPH_CLOSE,disc(crease))>0)&~body&at
    op=thick(cloth|fill); by=cv2.dilate(op.astype(np.uint8),disc(9))>0; op|=firm    # firm: thick in its own layer, though an arm in front may leave only a strip of it
    n,l,_,_=cv2.connectedComponentsWithStats((cloth&~op&far).astype(np.uint8)); edge=cv2.dilate((~(body|fill)).astype(np.uint8),np.ones((3,3)))>0
    gone=np.isin(l,np.setdiff1d(np.unique(l[edge]),[0]))
    ink=body&far&fringe&(share<.5)&((C@np.array([.3,.59,.11],np.float32)<36)&(C[...,0]-C[...,2]<1+.08*C[...,0])); ink&=~thick(ink|fill)&~op   # specks of cloth beside bare skin
    n,l,st,_=cv2.connectedComponentsWithStats(ink.astype(np.uint8)); gone|=np.isin(l,[k for k in np.setdiff1d(np.unique(l[edge]),[0]) if st[k,4]<700])
    L=C@np.array([.3,.59,.11],np.float32); b=(body&(L>60)).astype(np.float32); ref=cv2.GaussianBlur(b*L,(0,0),9)/np.maximum(cv2.GaussianBlur(b,(0,0),9),.02)   # a ragged dark rim on a bare arm
    rim=body&far&fringe&~by&(share<.5)&(L<.5*ref)&(cv2.distanceTransform((body&~gone).astype(np.uint8),cv2.DIST_L2,5)<7); gone|=rim
    n,l,st,_=cv2.connectedComponentsWithStats((body&~gone).astype(np.uint8)); gone|=np.isin(l,[k for k in range(1,n) if st[k,4]<160])
    solid=(body|fill)&~gone; good=cloth&~gone&(cv2.erode(cloth.astype(np.uint8),disc(7))>0)
    if good.any(): C=np.where((fill|(~body&(share>.5)))[...,None],cv2.GaussianBlur(pd.near(C,good),(0,0),2),C)
    hem=(cv2.dilate(skin.astype(np.uint8),disc(7))>0)&(cv2.dilate(cloth.astype(np.uint8),disc(7))>0)&far&body   # one clean line where a sleeve ends
    C=np.where(hem[...,None],cv2.medianBlur(np.clip(C,0,255).astype(np.uint8),9).astype(np.float32),C)
    thin=cv2.dilate((solid&~cv2.erode((~solid).astype(np.uint8),np.ones((3,3))).astype(bool)).astype(np.uint8),disc(5))==0      # faint lines away from the body
    dust=~body&far&fringe&~by&(share<.5)&(L<.6*ref); a=np.where(fill,1,np.where(gone|thin|dust,0,cov)).astype(np.float32)
    calm=np.clip((cv2.GaussianBlur(solid.astype(np.float32),(0,0),4)-.5)*3.6+.5,0,1); soft=np.minimum(a,np.clip(cv2.GaussianBlur((~gone).astype(np.float32),(0,0),1.2)*2-1,0,1))
    w=np.where(fill,1,np.clip((share-.5)*4,0,1))*np.clip(cv2.GaussianBlur(far.astype(np.float32),(0,0),6)*2-1,0,1); a=w*calm+(1-w)*soft
    return C*a[...,None],a.astype(np.float32)

def match(ka,kb,pa,pb,r=34,q=16):
    (Fa,Aa),(Fb,Ab)=matte(ka),matte(kb); ga=(Fa.mean(2)*Aa).astype(np.float32); gb=(Fb.mean(2)*Ab).astype(np.float32)
    ga,gb=(cv2.copyMakeBorder(g,60,60,60,60,cv2.BORDER_CONSTANT) for g in(ga,gb))
    (xa,ya),(xb,yb)=(np.round(p+60).astype(int) for p in(pa,pb))
    t=ga[ya-r:ya+r,xa-r:xa+r]; w=gb[yb-r-q:yb+r+q,xb-r-q:xb+r+q]; c=cv2.matchTemplate(w,t,cv2.TM_CCOEFF_NORMED)
    _,v,_,(x,y)=cv2.minMaxLoc(c); return np.array([x-q,y-q],float) if v>.6 else None
class Move:
    def __init__(s,name,cfg):
        s.cfg=cfg; s.name=name; ka,kb=cfg.get('src',(name+'-0',name+'-1'))
        s.A,s.B=build(ka,cfg,'A'),build(kb,cfg,'B')
        a=cfg['anchor'][0]; pa=cfg.get('plant',a); s.off=np.array([cfg.get('offA',0.),0.])
        dx=np.array([s.A['J'][pa][0]+s.off[0]-s.B['J'][pa][0]+cfg.get('dx',0),0.]) if cfg.get('align',True) else np.zeros(2)
        s.dx=dx
        for j,j2 in cfg.get('pin',{}).items():              # match the planted hand or foot in both photos by its picture
            d=match(ka,kb,s.A['J'][j],s.B['J'][j]); print(name,'pin',j,'offset',d)
            if d is not None:
                for q in (j,j2): s.B['J'][q]=s.B['J'][q]+d
        if cfg.get('align',True) and pa in cfg.get('pin',{}): dx=np.array([s.A['J'][pa][0]+s.off[0]-s.B['J'][pa][0],0.]); s.dx=dx
        s.JB={k:v+dx for k,v in s.B['J'].items()}
        if cfg.get('postB'): cfg['postB'](s.A['J'],s.JB)
        if cfg.get('rotB'):
            r=np.radians(cfg['rotB']); o=s.JB[a]; M=np.array([[np.cos(r),-np.sin(r)],[np.sin(r),np.cos(r)]]); s.JB={k:o+M@(v-o) for k,v in s.JB.items()}
        if cfg.get('swapB'):
            sw=lambda k:k[:-1]+{'L':'R','R':'L'}.get(k[-1],k[-1]); s.JB={k:s.JB[sw(k)] if sw(k) in s.JB else v for k,v in s.JB.items()}
        for k,v in cfg.get('setB',{}).items(): s.JB[k]=np.array(v,float)
        for j,j2 in cfg.get('pin',{}).items():
            v=s.JB[j2]-s.JB[j]; s.JB[j]=s.A['J'][j]+s.off; s.JB[j2]=s.JB[j]+v
    def back(s,A):
        """the studio, with the wall or chair that belongs to the move, behind a body with outline A"""
        st=s.cfg.get('static')
        if st and not hasattr(s,'things'):
            F,W=matte(s.cfg.get('src',(s.name+'-0',))[0]); s.things=[wall(s.name,W),None]
            if s.things[0] is None:                          # the chair, with the part behind the body painted in
                e=np.zeros((S,S),np.uint8)
                for q_ in st.get('show') or st['A']: cv2.fillPoly(e,[np.array(q_,np.int32)],1)
                own=cv2.dilate((s.A['cover']>.02).astype(np.uint8),np.ones((7,7))); al=np.where(e>0,W,0)
                al8=cv2.inpaint((al*255).astype(np.uint8),own&cv2.dilate(e,np.ones((9,9))),5,cv2.INPAINT_TELEA); f8=cv2.inpaint(F.astype(np.uint8),own&cv2.dilate(e,np.ones((9,9))),5,cv2.INPAINT_TELEA)
                al=np.where(e>0,al8/255.,0).astype(np.float32); s.things[1]=(f8.astype(np.float32),al)
        return stage(A,*(s.things if st else (None,None)))
    def skel(s,t): return interp(s.cfg,{k:v+s.off for k,v in s.A['J'].items()},s.JB,t)
    def side(s,t,which,J=None):
        """which: 'A', 'B', or a dict layer name -> photo"""
        J=J or s.skel(t); img,cov=np.zeros((S,S,3),np.float32),np.zeros((S,S),np.float32); raw=s.cfg.get('raw'); firm=np.zeros((S,S),bool); fringe=firm.copy()
        for i,l in enumerate(s.cfg['layers']):
            use=l.get('from') or (which if isinstance(which,str) else which.get(l['name']) or which['*']); tx=None
            if isinstance(use,tuple): use,tx=use
            q=s.A if use=='A' else s.B
            j=i; bn=l['bones']; J0=q['J']
            if tx or l.get('clone',{}).get(use):
                j=[x['name'] for x in s.cfg['layers']].index(tx or l['clone'][use]); o=s.cfg['layers'][j]['bones']; J0=dict(J0)
                for (a,b),(c,d) in zip(bn,o): J0[a],J0[b]=q['J'][c],q['J'][d]
            r=warp(q['layers'][j],bn,J0,J,s.cfg)
            dim=l.get('dim',{}).get(tx or use,1)
            k=r[...,3]/255; img=img*(1-k[...,None])+r[...,:3]*dim; cov=cov*(1-k)+k
            if s.cfg.get('fringe') and l.get('limb')=='arm': fringe|=cv2.dilate((k>.3).astype(np.uint8),disc(11))>0      # the photo of this arm has a dark rim
            if not raw: firm|=thick((k>.5)&fabric(r[...,:3]/np.maximum(k,.02)[...,None]))
        if not raw: img,cov=tidy(img,cov,np.mean([J[q] for q in ('eaM','hd') if q in J],0),s.cfg.get('slit',23),firm,fringe,s.cfg.get('crease',0),[(J['hp'+q],J['kn'+q],J['sh'+q] if 'sh'+q in J else J['shM']) for q in 'LR' if 'hp'+q in J and 'kn'+q in J])
        s.cov=cov; return np.clip(s.back(cov)*(1-cov[...,None])+img,0,255)
