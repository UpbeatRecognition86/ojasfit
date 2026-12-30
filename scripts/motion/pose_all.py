import glob,os,json,numpy as np,mediapipe as mp
from PIL import Image
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
D='/home/user/ojasfit-int/public/demo/'
m=json.load(open('/home/user/ojasfit-int/src/data/demos.json'))
det=vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='models/pose.task'),running_mode=vision.RunningMode.IMAGE,min_pose_detection_confidence=0.2))
out={}
for i in m:
  for n in range(min(2,m[i])):
    a=np.asarray(Image.open(f'{D}{i}-{n}.webp').convert('RGB')).astype(float)/255
    a=(np.clip(a**0.6,0,1)*255).astype(np.uint8)
    r=det.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=a.copy()))
    out[f'{i}-{n}']=[[round(l.x*960,1),round(l.y*960,1),round(l.visibility,2)] for l in r.pose_landmarks[0]] if r.pose_landmarks else None
    if not r.pose_landmarks: print('miss',i,n)
json.dump(out,open('work/pose.json','w'))
