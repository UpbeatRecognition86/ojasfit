The moving loops of public/video. Everything stands in the one lit studio of ../studio.py, like the photos.
Run from this folder, with the same DEMO_MODELS and DEMO_SRC as ../process_demos.py:
  MOTION_OUT=<folder> python make.py <id> ...       moves (settings in moves.py), about 3 GB of memory each
  MOTION_OUT=<folder> python breathe.py [<id> ...]  holds
  MOTION_OUT=<folder> python qa.py [<id> ...]       every frame at 10 a second, and how even wall and light stay
  node ../add-media.mjs clips <folder>/clips        into the app; manifest.json in it lists the approved ids
Order matters: run ../process_demos.py for ALL moves first. A loop starts on the photo itself, so an old photo
would show as a jump in the light. After a change of the light, make every photo and every loop again.
New photos: run ../process_demos.py <id>, delete work/matte_<id>-*.npz, run pose_all.py, then make.py.
Files: matte.py cut-out, rig.py limbs and bending, make.py timing/bridge/encoding, place.json where each photo stands.
Needs models film.pt (and pose_landmarker_heavy.task for pose_all.py), python packages torch==2.8.0 mediapipe
onnxruntime opencv-python-headless numba scipy pillow, and ffmpeg.
