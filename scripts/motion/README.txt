Re-run (from this folder):
  OJAS_REPO=<repo> venv/bin/python make.py <id> ...      moves (settings in moves.py)
  venv/bin/python breathe.py [<id> ...]                   holds
  P=2 ./batch.sh <id> ...                                 several at once (about 3 GB each)
  venv/bin/python qa.py <id> ...                          contact sheets from the finished mp4 (brightened, not true colour)
  node web/color.cjs $PWD <id> ...                        colour check in Chrome against the stills
New photos: replace public/demo/<id>-0/-1.webp, delete work/matte_<id>-*.npz, run pose_all.py, then make.py.
Files: matte.py cut-out, rig.py limbs and bending, make.py timing/bridge/encoding. Needs models/ (pose.task, film.pt, u2net_human_seg.onnx),
python packages torch==2.8.0 mediapipe onnxruntime opencv-python-headless numba scipy pillow, and ffmpeg.
