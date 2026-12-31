"""Settings per exercise. R/L are the man's own sides; `near` is the side facing the camera."""
def chain(*js): return list(zip(js[:-1],js[1:]))
def arm(s,**k): return dict(name='arm'+s,limb='arm',bones=chain('sh'+s,'el'+s,'wr'+s,'hn'+s),**k)
def leg(s,**k): return dict(name='leg'+s,limb='leg',bones=chain('hp'+s,'kn'+s,'an'+s,'to'+s),**k)
def trunk(s): return [('hp'+s,'sh'+s),('sh'+s,'eaM'),('eaM','hd')]
def body(s,legs=True): return dict(name='body',bones=trunk(s)+(chain('hp'+s,'kn'+s,'an'+s,'to'+s) if legs else []))
def up(s,arms=True):          # walk the skeleton from hip upwards
    return [('hp'+s,'sh'+s),('sh'+s,'eaM'),('eaM','hd')]+(chain('sh'+s,'el'+s,'wr'+s,'hn'+s) if arms else [])
def stand(s='R',**k):         # feet planted, both legs together
    return dict(anchor=['an'+s],pin={'an'+s:'to'+s},tree=[('an'+s,'to'+s),('an'+s,'kn'+s),('kn'+s,'hp'+s)]+up(s),layers=[body(s),arm(s)],**k)
def press(s='R',base='to',**k):   # toes or knees and hands planted
    leg_={'to':[('to'+s,'an'+s),('an'+s,'kn'+s),('kn'+s,'hp'+s)],'kn':[('kn'+s,'hp'+s),('kn'+s,'an'+s),('an'+s,'to'+s)]}[base]
    pin={('to'+s):'an'+s} if base=='to' else {('kn'+s):'kn'+s}
    d=dict(anchor=[base+s],pin={**pin,'wr'+s:'hn'+s},tree=leg_+up(s,False),ik=[('sh'+s,'el'+s,'wr'+s)],tail=[('wr'+s,'hn'+s)],layers=[body(s),arm(s)]); d.update(k); return d
FRONT=[('hpM','hpL'),('hpM','hpR'),('hpM','nkM'),('nkM','shL'),('nkM','shR'),('nkM','eaM')]
FLIMBS=chain('hpL','knL','anL','toL')+chain('hpR','knR','anR','toR')+chain('shL','elL','wrL','hnL')+chain('shR','elR','wrR','hnR')
FBODY=dict(name='body',bones=[('hpM','nkM'),('nkM','eaM'),('nkM','shL'),('nkM','shR')])
OUTW={'elL':-1,'elR':1,'wrL':-1,'wrR':1,'hnL':-1,'hnR':1}
M={}
# ---- squats and lunges
M['squat']=stand(win={'armR':(.12,.3),'*':(.62,.72)},time=(1.15,.35,.35),hull={'A':[(430,425),(522,425),(519,590),(430,590)]}); M['squat']['layers'][1]['clothB']=1.5
M['tempo_squat']=stand(win=(.45,.6),time=(1.5,.3,.7)); M['tempo_squat']['layers'][1].update(reach=2.3)
M['hindu_squat']=stand(win={'armR':(.4,.55),'*':(.6,.7)},time=(1.0,.3,.25),dir={'elR':-1,'wrR':-1,'hnR':-1}); M['hindu_squat'].update(anchor=['toR'],pin={'toR':'anR'}); M['hindu_squat']['tree'][0:2]=[('toR','anR'),('anR','knR')]
LUNGE=dict(align=False,anchor=['toL'],tree=[('toL','anL'),('anL','knL'),('knL','hpL'),('hpL','hpR')]+up('R'),tail=[('anR','toR')])
M['lunge']=dict(LUNGE,ik=[('hpR','knR','anR',dict(t1=.62,lift=34))],win=(.36,.46),time=(1.35,.35,.35),layers=[leg('L',clone=dict(A='legR'),dim=dict(A=.88)),body('R',0),leg('R'),arm('R')])
M['split_squat']=dict(LUNGE,align=True,plant='anR',pin={'toL':'anL','anR':'toR'},ik=[('hpR','knR','anR')],win=(.45,.6),time=(1.2,.3,.4),layers=[leg('L'),body('R',0),leg('R'),arm('R')])
M['calf_raise']=dict(anchor=['toR'],pin={'toR':'anR'},tree=[('toR','anR'),('anR','knR'),('knR','hpR')]+up('R'),layers=[body('R'),arm('R')],win=(.4,.7),time=(.7,.25,.5))
M['jump_squat']=stand(win={'armR':(.4,.55),'*':(.35,.45)},time=(.5,.3,.02)); M['jump_squat'].update(pin={},plant='toR')
# ---- floor, hips
M['glute_bridge']=dict(anchor=['shR'],pin={'anR':'toR'},tree=[('shR','eaM'),('eaM','hd'),('shR','hpR'),('shR','elR'),('elR','wrR'),('wrR','hnR')],ik=[('hpR','knR','anR')],tail=[('anR','toR')],
   layers=[body('R'),{**arm('R'),'from':'A'}],erase={'B':[[(470,765),(580,765),(580,850),(470,850)]]},win=(.1,.22),time=(1.1,.4,.7))
M['bird_dog']=dict(anchor=['knR'],pin={'wrR':'hnR'},plant='knR',tree=[('knR','anR'),('anR','toR'),('knR','hpR'),('hpR','hpL'),('hpR','shR'),('shR','eaM'),('eaM','hd'),('shR','shL')]+chain('hpL','knL','anL','toL')+chain('shL','elL','wrL','hnL'),
   ik=[('shR','elR','wrR')],tail=[('wrR','hnR')],layers=[{**leg('L'),'from':'B'},{**arm('L',u0=0),'from':'B'},body('R',0),leg('R'),arm('R')],win=(.05,.2),time=(1.1,.4,.7),dir={'elL':-1,'wrL':-1,'hnL':-1})
M['superman']=dict(anchor=['hpR'],plant='hpR',tree=[('hpR','knR'),('knR','anR'),('anR','toR')]+up('R'),layers=[body('R'),arm('R')],win=(.25,.75),time=(.9,.4,.8))
M['crunch']=dict(anchor=['hpL'],pin={'anL':'toL'},plant='hpL',tree=up('L',False),ik=[('hpL','knL','anL')],tail=[('anL','toL')],layers=[body('L')],win=(.35,.6),time=(.9,.3,.35))
M['leg_raise']=dict(anchor=['hpL'],plant='shL',tree=[('hpL','knL'),('knL','anL'),('anL','toL')]+up('L'),layers=[body('L'),{**arm('L'),'from':'A'}],win=(.4,.55),time=(1.3,.3,.3))
VUP=lambda s:dict(anchor=['hp'+s],plant='hp'+s,tree=[('hp'+s,'kn'+s),('kn'+s,'an'+s),('an'+s,'to'+s)]+up(s),layers=[body(s),arm(s)],win=(.4,.52),time=(1.0,.35,.35))
M['v_up']=VUP('R'); M['jackknife']=dict(VUP('R'),src=('jackknife-0','~jackknife-1'))
# ---- presses
M['pushup']=press(win=(.55,.68),time=(1.0,.3,.25))
M['knee_pushup']=press(base='kn',win=(.5,.63),time=(1.0,.3,.25))
M['incline_pushup']=press(win=(.55,.68),time=(1.0,.3,.25),static=dict(A=[[(618,628),(700,640),(790,660),(800,450),(850,450),(850,860),(618,860)]],B=[[(652,622),(740,634),(850,634),(856,400),(900,400),(925,860),(650,860)]]))
M['decline_pushup']=press(win=(.5,.63),time=(1.0,.3,.25),static=dict(A=[[(60,400),(140,400),(150,600),(330,620),(330,860),(60,860)]],B=[[(55,400),(140,400),(145,600),(330,622),(330,860),(55,860)]]))
M['wall_pushup']=press(win=(.45,.6),time=(1.0,.3,.25),rotB=-6,static=dict(A=[[(795,60),(880,60),(880,850),(795,850)]],B=[[(800,60),(885,60),(885,850),(800,850)]]))
M['pike_pushup']=press(win=(.45,.58),time=(1.0,.3,.25))
M['hindu_pushup']=press(win=(.45,.58),time=(1.2,.35,.35))
M['cat_cow']=dict(press(base='kn'),win=(.3,.7),time=(1.3,.35,.35))
# ---- cardio
M['mountain_climbers']=dict(anchor=['toL'],pin={'toL':'anL','wrR':'hnR'},tree=[('toL','anL'),('anL','knL'),('knL','hpL'),('hpL','hpR')]+up('R',False)+chain('hpR','knR','anR','toR'),ik=[('shR','elR','wrR')],tail=[('wrR','hnR')],
   layers=[leg('L',clone=dict(B='legR'),dim=dict(B=.9)),body('R',0),leg('R'),arm('R')],win=(.4,.55),time=(.33,.05,.05))
JACK=dict(view='front',anchor=['hpM'],tree=FRONT+FLIMBS,dir=OUTW,rad=dict(torso=66),ground=['toL','toR'],layers=[leg('L'),leg('R'),FBODY,arm('L',clothA=1.02,clothB=1.4),arm('R',clothA=1.02,clothB=1.4)])
M['jumping_jacks']=dict(JACK,hop=26,win=(.5,.66),time=(.42,.07,.07))
M['arm_circles']=dict(JACK,dir={},win=(.45,.65),time=(.8,.1,.1),ground=['toL','toR'])
SWAP=dict(leg=lambda a:0)
low=lambda t:float(min(1,max(0,t/.52))**2*(3-2*min(1,max(0,t/.52)))); late=lambda t:low(t-.48) if t>.48 else 0.
def step(rise,fall,**k):      # one photo, other side made by swapping the limbs
    r,f=rise,fall             # r: side that is up in the photo
    lag={**{j+r:low for j in('kn','an','to')},**{j+f:late for j in('kn','an','to')}}
    d=dict(swapB=True,align=False,anchor=['hpM'],tree=[('hpM','hpL'),('hpM','hpR'),('hpM','shM'),('shM','eaM'),('eaM','hd'),('shM','shL'),('shM','shR')]+FLIMBS,lag=lag,
      layers=[leg('L',clone=dict(B='legR'),dim=dict(B=.85),fillroot=True),arm('L',clone=dict(B='armR'),dim=dict(B=.85)),dict(name='body',bones=[('hpM','shM'),('shM','eaM'),('eaM','hd')]),leg('R',clone=dict(B='legL'),dim=dict(B=1.1),fillroot=True),arm('R',clone=dict(B='armL'),dim=dict(B=1.12))]); d.update(k); return d
M['march']=step('L','R',src=('march-0','march-0'),win=(.44,.56),time=(.75,.06,.06))
M['high_knees']=step('R','L',src=('high_knees-0','high_knees-0'),win=(.42,.58),time=(.36,.03,.03))
KD=dict(name='body',bones=[('hpM','nkM'),('nkM','eaM')]+chain('nkM','shL','elL','wrL')+chain('nkM','shR','elR','wrR'))
M['knee_drive']=dict(view='front',anchor=['anR'],pin={'anR':'toR'},tree=[('anR','toR'),('anR','knR'),('knR','hpR'),('hpR','hpM'),('hpM','hpL'),('hpM','nkM'),('nkM','shL'),('nkM','shR'),('nkM','eaM')]+chain('shL','elL','wrL')+chain('shR','elR','wrR')+chain('hpL','knL','anL','toL'),linear=('knL',),
   layers=[leg('R'),KD,leg('L')],win=(.4,.55),time=(.6,.15,.12),mirror=True)
M['cossack_squat']=dict(view='front',anchor=['anR'],pin={'anR':'toR'},tree=[('anR','toR'),('anR','knR'),('knR','hpR'),('hpR','hpM'),('hpM','hpL'),('hpM','nkM'),('nkM','shL'),('nkM','shR'),('nkM','eaM')]+chain('shL','elL','wrL')+chain('shR','elR','wrR'),ik=[('hpL','knL','anL')],tail=[('anL','toL')],
   layers=[leg('L'),leg('R'),KD],win=(.45,.6),time=(1.1,.2,.3),mirror=True)
M['side_bend']=dict(view='front',anchor=['hpM'],plant='hpM',pin={'anL':'toL','anR':'toR'},tree=FRONT+chain('shL','elL','wrL','hnL')+chain('shR','elR','wrR','hnR'),ik=[('hpL','knL','anL'),('hpR','knR','anR')],tail=[('anL','toL'),('anR','toR')],rad=dict(torso=66),
   layers=[leg('L'),leg('R'),FBODY,arm('L'),arm('R')],win=(.42,.58),time=(1.5,.4,.4),dir={'elL':1,'elR':1,'wrL':1,'wrR':1,'hnL':1,'hnR':1})
M['skipping']=dict(anchor=['toR'],plant='toR',tree=[('toR','anR'),('anR','knR'),('knR','hpR')]+up('R'),ground=['toR'],hop=0,layers=[body('R'),arm('R')],win=(.35,.65),time=(.23,.0,.0))
M['shadow_boxing']=dict(anchor=['toR'],plant='toL',pin={'toR':'anR'},tree=[('toR','anR'),('anR','knR'),('knR','hpR'),('hpR','hpL')]+up('R')+[('shR','shL')]+chain('shL','elL','wrL','hnL'),ik=[('hpL','knL','anL')],tail=[('anL','toL')],
   layers=[leg('L'),{**arm('L'),'from':'A'},body('R',0),leg('R'),arm('R')],win=(.4,.55),time=(.4,.12,.12),dir={})
MOVES=M; T={}
# ---- tuned after looking
M['squat'].update(fillB=.5,win={'armR':(.12,.3),'*':(.68,.78)})
for l in M['tempo_squat']['layers']: l['from']='A'
M['split_squat'].update(win=(.04,.16)); M['leg_raise'].update(win=(.02,.12))
for l in M['wall_pushup']['layers']: l['from']='A'
M['decline_pushup'].update(win=(.3,.42)); M['decline_pushup']['layers'][1]['reach']=2.1
M['cat_cow'].update(rad=dict(head=46),win=(.1,.5))
M['mountain_climbers'].update(win=(.48,.6)); M['knee_drive'].update(win=(.62,.75)); M['arm_circles'].update(win=(.5,.66))
M['lunge']['layers'][2]['taper']=M['split_squat']['layers'][2]['taper']=.62
for l in M['jackknife']['layers']: l['from']='A'
M['v_up'].update(win=(.82,.94))
M['jump_squat'].update(win=(.26,.38),lag={'anR':lambda t:max(0,(t-.45)/.55)**1.0},time=(.42,.3,.0))
M['cossack_squat'].update(anchor=['anL'],pin={'anL':'toL','anR':'toR'},plant='anR',tree=[('anL','toL'),('anL','knL'),('knL','hpL'),('hpL','hpM'),('hpM','hpR'),('hpM','nkM'),('nkM','shL'),('nkM','shR'),('nkM','eaM')]+chain('shL','elL','wrL')+chain('shR','elR','wrR'),ik=[('hpR','knR','anR')],tail=[('anR','toR')],win=(.78,.92))
M['hindu_squat'].update(win={'armR':(.82,.94),'*':(.82,.94)}); M['hindu_pushup'].update(win=(.3,.45)); M['pike_pushup'].update(win=(.4,.55))
M['superman'].update(win=(.0,.3))
def sched(name,up,**k):
    s,o=up,'R' if up=='L' else 'L'
    far=lambda own,other,sw:[(0,0,('A',own)),(*sw,('A',other))]
    ly=M[name]['layers']
    for l in ly:
        n=l['name']
        if n=='body': l['from']='A'; continue
        q=n[:3]; oth=q+('R' if n[3]=='L' else 'L'); l.pop('clone',None)
        l['dim']={oth:1.12 if n[3]=='R' else .84}
        l['tex']=far(n,oth,(.4,.58) if q=='arm' else ((.16,.28) if n[3]==up else (.72,.84)))
    M[name].update(win={},**k)
sched('march','L',hull={'A':[(425,240),(500,240),(516,300),(518,480),(425,480)]})
sched('high_knees','R',hull={'A':[(440,240),(520,240),(540,320),(545,420),(430,420)]})
for n in ('march','high_knees'):
    for l in M[n]['layers']:
        if l['name'][:3]=='leg': l['taper']=.5
M['cossack_squat'].update(win=(1.01,1.02)); M['hindu_squat'].update(win={'armR':(.7,.82),'*':(.7,.82)})
M['split_squat'].update(win=(.3,.42)); M['split_squat']['layers'][0]['fillroot']=True; M['split_squat']['layers'][2]['taper']=.75
M['march']['layers'][2]['close']=15; M['high_knees']['layers'][2]['close']=15
M['march'].update(hull={'A':[(425,240),(490,240),(503,300),(503,480),(425,480)]})
M['high_knees'].update(hull={'A':[(402,262),(436,228),(515,238),(530,320),(530,420),(405,420)]})
M['hindu_squat'].update(fillany='B'); M['pike_pushup'].update(fillany='AB')
for n in ('hindu_pushup','cat_cow','superman'): M[n]['layers'][1]['reach']=2.0
for n in ('v_up','jackknife'):
    for l in M[n]['layers']: l.pop('from',None)
    M[n].update(headfill='B',fillany='B',win={'armR':(.08,.2),'*':(.55,.66)}); M[n]['layers'][1]['reachB']=1.05
M['hindu_squat'].update(win={'armR':(.86,.95),'*':(.86,.95)})
import numpy as np
def _keep(src,dst,ks):
    for k in ks: dst[k]=src[k].copy()
# second half of the climber: the far leg drives in
M['mountain_climbers']['then']='mc_far'
def _far(A,B):
    r={k:B[k+'R'].copy() for k in('kn','an','to')}; l={k:B[k+'L'].copy() for k in('kn','an','to')}
    for k in r: B[k+'L'],B[k+'R']=r[k]+np.array([4,-6]),l[k]
M['mc_far']=dict(M['mountain_climbers'],src=('mountain_climbers-1','mountain_climbers-0'),postB=_far,anchor=['toR'],plant='toR',pin={'wrR':'hnR'},win={},
   tree=[('toR','anR'),('anR','knR'),('knR','hpR'),('hpR','hpL')]+up('R',False)+chain('hpL','knL','anL','toL'))
M['mc_far'].pop('then'); 
M['mc_far']['layers']=[leg('L',tex=[(0,0,('A','legR')),(.4,.55,('B','legR'))],dim=dict(legR=.8)),{**body('R',0),'from':'A'},{**leg('R'),'from':'A'},{**arm('R'),'from':'A'}]
M['bird_dog'].update(claim={'B':{'armL':[(741,552),(960,552),(960,622),(700,602),(690,585),(715,578),(728,572),(735,562)]}},win=(.03,.14),lag={})
M['bird_dog']['layers'][1]=dict(arm('L'),tex=[(0,0,('B','armR')),(.86,.96,('B','armL'))],dim=dict(armR=.78))
M['chair_sit_stand']=stand(win=(.3,.42),time=(1.0,.35,.4),bump={'shR':(24,.95)},static=dict(A=[[(300,470),(358,470),(369,560),(372,649),(500,652),(506,870),(300,870)]],B=[[(290,430),(420,430),(420,620),(487,620),(489,870),(290,870)]]))
M['chair_sit_stand']['layers'][1]['reach']=2.1
def _step(A,B):      # right foot stays, left foot steps out, body moves half way
    w=(B['anL'][0]-B['anR'][0])*.92; s0=A['anR']-B['anR']; mv=np.array([A['anR'][0]+w/2-(B['anR'][0]+B['anL'][0])/2,0])
    for k in list(B): B[k]=B[k]+mv
    B['anR'],B['toR']=A['anR'].copy(),A['toR'].copy(); d=B['toL']-B['anL']; B['anL']=np.array([A['anR'][0]+w,A['anL'][1]]); B['toL']=B['anL']+d
M['step_jacks']=dict(JACK,align=False,src=('jumping_jacks-0','jumping_jacks-1'),postB=_step,win=(.5,.62),time=(.6,.08,.12),mirror=True,ik=[('hpL','knL','anL',dict(t1=.9,lift=16)),('hpR','knR','anR')],tail=[('anL','toL'),('anR','toR')],
   tree=FRONT+chain('shL','elL','wrL','hnL')+chain('shR','elR','wrR','hnR')); M['step_jacks'].pop('ground')
M['mc_far']['plant']='toL'; M['mc_far']['layers'][0]['clone']=dict(A='legR')
M['chair_sit_stand'].update(win=(.22,.34)); M['chair_sit_stand']['static']['B']=[[(290,430),(420,430),(420,620),(487,620),(489,735),(498,765),(498,870),(290,870)]]
M['chair_sit_stand']['static']['bareB']=[[(440,604),(510,604),(512,868),(440,868)]]
M['step_jacks'].update(anchor=['anR'],ik=[('hpL','knL','anL',dict(t1=.9,lift=12))],tail=[('anL','toL')],tree=[('anR','toR'),('anR','knR'),('knR','hpR'),('hpR','hpM'),('hpM','hpL'),('hpM','nkM'),('nkM','shL'),('nkM','shR'),('nkM','eaM')]+chain('shL','elL','wrL','hnL')+chain('shR','elR','wrR','hnR'))
M['step_jacks']['ik']=[('hpL','knL','anL',dict(t1=.9,lift=12,straight=1))]
M['mountain_climbers']['bump']={'anR':(32,1.),'toR':(25,1.)}; M['mc_far']['bump']={'anL':(32,1.),'toL':(25,1.)}
M['incline_pushup'].update(tmax=.8,win=(.52,.64)); M['wall_pushup']['tmax']=.8; M['tempo_squat']['tmax']=.86
M['leg_raise']['win']=(.3,.42)
for n,sp in (('decline_pushup',(103,800)),('incline_pushup',(138,823)),('chair_sit_stand',(326,640))): M[n]['span']=sp; M[n]['static']['chair']=1
M['knee_drive']['win']=(.88,.97)
M['march']['bodycut']={'A':[(395,322),(415,322),(415,378),(395,378)]}
M['skipping'].update(airhop=(30,8),time=(.2,.0,.0)); M['hindu_squat'].update(win={'armR':(.9,.93),'*':(.9,.93)})
M['march']['med']=0.; M['bird_dog']['layers'][4]['from']='B'; M['bird_dog']['layers'][3]['from']='B'
for n in ('jumping_jacks','step_jacks','arm_circles'): M[n]['fillA']=.95
for n in ('jumping_jacks','step_jacks'):
    for l in M[n]['layers']:
        if l['name'][:3]=='arm': l['outA']=9.
for n in ('decline_pushup','incline_pushup','chair_sit_stand'): M[n]['static']['chair']=0
M['knee_drive'].update(win=(.66,.76),hull={'B':[(470,240),(546,262),(544,470),(470,470)]})
M['knee_drive'].pop('hull'); M['knee_drive']['win']=(.6,.7)
M['knee_drive']['layers']=[{**leg('R'),'from':'A'},{**KD,'from':'A'},leg('L')]
M['knee_drive']['limbcloth']={'B':{'legL':400}}
for n in ('jumping_jacks','step_jacks'): M[n]['hull']={'A':[(416,320),(546,320),(549,520),(413,520)]}
for n in ('jumping_jacks','step_jacks'): M[n]['med']=0.
M['arm_circles']['win']=(1.01,1.02)
M['arm_circles'].update(win=(.5,.62),noskin='B')
M['arm_circles']['fillB']=.3; M['arm_circles']['layers']=[dict(l,outA=9.,close=5) for l in M['arm_circles']['layers']]
for l in M['arm_circles']['layers']:
    l.pop('outA',None)
    if l['name'][:3]=='arm': l['clothA']=1.6
# On a lit wall the outline must be whole: what a hand or a chair covered in the photo, drawn in here.
for n in ('jumping_jacks','step_jacks'):
    M[n]['patch']={'A':{'legL':[(500,480),(556,480),(553,612),(500,612)],'legR':[(408,480),(460,480),(460,612),(410,612)]}}
M['jumping_jacks'].update(win=(.84,.96)); M['step_jacks'].update(win=(.84,.95))
M['incline_pushup']['static'].update(A=[[(612,622),(660,600),(775,600),(790,465),(860,465),(860,870),(612,870)]],B=[[(645,628),(660,612),(690,600),(810,596),(826,545),(831,500),(846,400),(900,400),(925,870),(645,870)]])
M['march']['patch']={'A':{'body':[(440,390),(512,390),(515,440),(515,530),(440,530)]}}
M['high_knees'].update(add={'A':{'legR':[(509,400),(560,400),(560,422),(509,422)]}},limbcut={'A':{'armL':[[(500,230),(545,230),(538,292),(500,310)]]}},patch={'A':{'body':[(410,380),(509,380),(511,415),(505,450),(495,490),(410,490)]}},hull={'A':[(424,262),(436,228),(515,238),(533,290),(526,340),(512,420),(410,420)]},bodycut={'A':[(380,215),(438,224),(422,262),(413,315),(380,315)]})
M['pike_pushup'].update(patch={'A':{'body':[(636,630),(662,634),(674,697),(636,697)]}},add={'A':{'armR':[(632,630),(654,630),(660,650),(661,672),(666,690),(674,702),(684,735),(690,770),(660,780),(630,700)]}},bodycut={'B':[(555,682),(583,680),(607,702),(590,740),(555,740)]},nofill={'A':[[(590,697),(720,697),(720,800),(590,800)]],'B':[[(560,740),(650,740),(690,812),(760,830),(760,860),(560,860)]]})
M['bird_dog']['slit']=61
for n in ('jump_squat','glute_bridge'): M[n]['fringe']=1
M['knee_pushup'].update(patch={'B':{'body':[(600,745),(660,745),(660,788),(634,793),(600,793)]}},fringe=1); M['pushup'].update(patch={'B':{'body':[(620,745),(665,745),(665,783),(648,785),(620,785)]}},fringe=1)
M['squat'].update(mix=1,win={**M['squat']['win'],'*':(.70,.76)})   # the hem moves too far for an estimated picture: a one-frame dissolve
# The shorts bend at the hip as one piece of cloth, without a lump on the thigh; the sleeve changes within two pictures.
for n in ('squat','jump_squat','march','high_knees'): M[n]['crease']=111
M['squat']['win']['armR']=(.21,.25)
M['march']['lit']=(262,480,(425,470))
