#!/usr/bin/env python3
"""Turns the exercise photos in demo-src/ into matching app frames in public/demo/.

For every photo it cuts the person out (BiRefNet, an open segmentation model that runs on this
computer), makes clothes and hair the same neutral near-black in all of them, scales both frames of
an exercise to the same body size, stands them on the same floor line, and puts them in the one lit
studio of studio.py with a shadow that follows the body. Alternating moves get mirrored frames so
the other side shows too.

Usage:  python3 scripts/process_demos.py [--models dir] [id ...]      (no id: all of them)
Needs:  pip install onnxruntime pillow numpy opencv-python-headless ; mediapipe only for new photos
Models: BiRefNet-general-epoch_244.onnx (about 930 MB, MIT licence) from github.com/danielgatis/rembg
  releases, downloaded into --models on first run; pose_landmarker_heavy.task from MediaPipe
The 960 px photos are also in the history of this repository: git show f826c19:public/demo/<id>-a.webp
Where each photo stands, and its colour gain, is kept in scripts/motion/place.json. A photo that is
not in there yet is measured (body size from limb lengths) and added.
Writes: public/demo/<id>-<n>.webp (frames), <id>-t.webp (square thumbnail) and src/data/demos.json
"""
import json, os, sys, urllib.request
import numpy as np, cv2
from PIL import Image, ImageOps
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import ROOM, S, FLOOR, stage, wall

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.environ.get('DEMO_SRC') or os.path.join(ROOT, 'demo-src')
OUT = os.path.join(ROOT, 'public', 'demo')
PLACE = os.path.join(ROOT, 'scripts', 'motion', 'place.json')
args = sys.argv[1:] if __name__ == '__main__' else []
MODELS = os.environ.get('DEMO_MODELS') or os.path.join(ROOT, '.models')
if '--models' in args: i = args.index('--models'); MODELS = args[i + 1]; del args[i:i + 2]
CUTS = os.path.join(MODELS, 'cuts')          # finished cut-outs, so a second run is quick
URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-epoch_244.onnx'
BODY = 0.80 * S         # standing body height, the same in every exercise
FILL = (0.86, 0.92)     # shrink an exercise only if a frame would pass 86% of the height or 92% of the width
CLOTH = 27.             # brightness of the clothes, the same in every photo

# Frames per exercise: (source exercise, source frame, mirrored). Default is a, then b if it exists.
# Mirrored frames show the other side for moves that alternate left and right.
SEQ = {
    'march':         [('march', 'a', 0), ('march', 'a', 1)],
    'high_knees':    [('high_knees', 'a', 0), ('high_knees', 'a', 1)],
    'side_bend':     [('side_bend', 'a', 0), ('side_bend', 'a', 1)],
    'knee_drive':    [('knee_drive', 'a', 0), ('knee_drive', 'b', 0), ('knee_drive', 'a', 0), ('knee_drive', 'b', 1)],
    'cossack_squat': [('cossack_squat', 'a', 0), ('cossack_squat', 'b', 0), ('cossack_squat', 'a', 0), ('cossack_squat', 'b', 1)],
    'torso_twist':   [('torso_twist', 'a', 0), ('torso_twist', 'b', 0), ('torso_twist', 'a', 0), ('torso_twist', 'b', 1)],
    # No step-jack photos yet: the jumping-jack pair is the closest match.
    'step_jacks':    [('jumping_jacks', 'a', 0), ('jumping_jacks', 'b', 0)],
}
# Chairs the model cuts out badly, drawn by hand on the 960 px photo: outlines, and the part of the photo that is chair, not man.
_LOW = [[(61, 395), (75, 393), (119, 630), (118, 680), (113, 720), (108, 765), (103, 838), (88, 840), (92, 770), (95, 720), (98, 680), (99, 630), (95, 590), (80, 500)],
        [(75, 394), (115, 401), (137, 518), (145, 565), (113, 565)], [(119, 620), (150, 610), (312, 609), (318, 616), (318, 640), (304, 658), (119, 658)],
        [(279, 630), (296, 628), (295, 845), (282, 843), (279, 780)], [(304, 640), (318, 616), (319, 680), (319, 806), (303, 806), (304, 740)],
        [(138, 657), (156, 657), (152, 700), (148, 745), (143, 780), (140, 806), (126, 808), (129, 780), (131, 740), (134, 690)],
        [(109, 767), (280, 770), (280, 784), (107, 782)], [(146, 744), (305, 741), (305, 755), (146, 758)]]
CHAIR = {
    'decline_pushup-a': (_LOW, [(40, 370), (330, 370), (330, 870), (40, 870)]),
    'decline_pushup-b': (_LOW, [(40, 370), (330, 370), (330, 870), (40, 870)]),
    'chair_sit_stand-b': ([[(268, 448), (283, 446), (313, 618), (314, 660), (311, 690), (308, 740), (303, 800), (298, 860), (295, 886), (280, 886), (283, 810), (287, 740), (291, 680), (291, 620), (286, 570), (278, 500)],
        [(283, 450), (301, 450), (307, 500), (317, 560), (325, 600), (326, 650), (313, 660), (313, 618)], [(313, 650), (436, 648), (441, 658), (441, 690), (311, 691)],
        [(415, 660), (441, 658), (443, 800), (444, 888), (426, 888), (422, 800), (417, 720)], [(311, 691), (322, 691), (318, 760), (312, 840), (309, 868), (297, 869), (303, 800)]],
        [(250, 430), (425, 430), (425, 640), (446, 650), (446, 900), (250, 900)]),
}
AIR = {('jump_squat', 'b'): 0.07, ('burpee', 'b'): 0.07}           # airborne frames sit above the floor


def photo_file(src, fr):
    for e in ('png', 'jpg', 'jpeg', 'webp'):
        f = os.path.join(SRC, f'{src}-{fr}.{e}')
        if os.path.exists(f): return f


def load(src, fr):
    im = Image.open(photo_file(src, fr)).convert('RGB')
    return im if max(im.size) == S else im.resize((round(im.width * S / max(im.size)), round(im.height * S / max(im.size))), Image.LANCZOS)


# ---------- cut-out ----------
_net = None
def outline(src, fr):
    """Rough outline (0..1) of the person, and of the chair if there is one."""
    global _net
    f = os.path.join(CUTS, f'{src}-{fr}.png')
    if os.path.exists(f): return np.asarray(Image.open(f)).astype(np.float32) / 255
    if _net is None:
        import onnxruntime as ort
        path = os.path.join(MODELS, os.path.basename(URL))
        os.makedirs(CUTS, exist_ok=True)
        if not os.path.exists(path): print('downloading', os.path.basename(URL)); urllib.request.urlretrieve(URL, path)
        o = ort.SessionOptions(); o.enable_cpu_mem_arena = o.enable_mem_pattern = False
        _net = ort.InferenceSession(path, o, providers=['CPUExecutionProvider'])
    im = load(src, fr)
    a = (np.asarray(im).astype(np.float32) / 255) ** 0.55            # the photos are dark; the model sees the body better on a bright copy
    lit = ImageOps.autocontrast(Image.fromarray((a * 255).astype(np.uint8)), cutoff=1).resize((1024, 1024), Image.LANCZOS)
    x = ((np.asarray(lit) / 255. - (.485, .456, .406)) / (.229, .224, .225)).transpose(2, 0, 1)[None].astype(np.float32)
    y = _net.run(None, {_net.get_inputs()[0].name: x})[-1][0, 0]
    if y.min() < -.01 or y.max() > 1.01: y = 1 / (1 + np.exp(-np.clip(y, -50, 50)))
    m = Image.fromarray((y * 255).astype(np.uint8)).resize(im.size, Image.LANCZOS)
    m.save(f); print('cut out', src, fr, flush=True)
    return np.asarray(m).astype(np.float32) / 255


def near(I, ok):
    """Every pixel takes the value of the nearest pixel that is ok."""
    idx = cv2.distanceTransformWithLabels((~ok).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)[1]
    ly, lx = np.where(ok)
    at = np.zeros((idx.max() + 1, 2), int); at[idx[ly, lx]] = np.stack([ly, lx], 1)
    return I[at[idx][..., 0], at[idx][..., 1]]


def with_chair(src, fr, I, M):
    if f'{src}-{fr}' not in CHAIR: return M
    polys, zone = CHAIR[f'{src}-{fr}']
    big, z = np.zeros((S * 4, S * 4), np.uint8), np.zeros((S, S), np.uint8)
    for p in polys: cv2.fillPoly(big, [np.array(p, np.int32) * 4 + 2], 255)
    cv2.fillPoly(z, [np.array(zone, np.int32)], 1)
    skin = cv2.morphologyEx((I[..., 0] - I[..., 2] > 12).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5)))
    man = np.where((z > 0) & (cv2.dilate(skin, np.ones((7, 7))) == 0), 0, M)
    return np.maximum(man, cv2.resize(big, (S, S), interpolation=cv2.INTER_AREA).astype(np.float32) / 255)


disc = lambda k: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))


def cut(src, fr):
    """The person: colour that runs on past the edge (so nothing of the old wall is left in it), and coverage."""
    I, M = np.asarray(load(src, fr)).astype(np.float32), outline(src, fr).copy()
    M = with_chair(src, fr, I, M)
    solid = (M > .5).astype(np.uint8)
    n, l, st, _ = cv2.connectedComponentsWithStats(1 - solid)
    for i in range(1, n):
        if st[i, 4] < 60: solid[l == i] = 1; M[l == i] = 1
    n, l, st, _ = cv2.connectedComponentsWithStats(solid)
    for i in range(1, n):
        if st[i, 4] < 500: M[cv2.dilate((l == i).astype(np.uint8), np.ones((9, 9))) > 0] = 0; solid[l == i] = 0
    calm = np.clip((cv2.GaussianBlur(M, (0, 0), 2.2) - .5) * 2.6 + .5, 0, 1)          # clothes and hair: a calm outline
    inn, out = cv2.erode(solid, disc(7)) > 0, cv2.dilate(solid, disc(9)) == 0
    F = np.where(inn[..., None], I, cv2.GaussianBlur(near(I, inn), (0, 0), 1.5))
    v = F - cv2.GaussianBlur(near(I, out), (0, 0), 4)
    vv = (v * v).sum(2)
    own = np.clip((np.clip(((I - F + v) * v).sum(2) / np.maximum(vv, 60), 0, 1) - .06) / .86, 0, 1)
    w = cv2.GaussianBlur(np.clip((np.sqrt(vv) - 45) / 45, 0, 1), (0, 0), 2)          # bare skin on the dark wall: its colour says exactly where it ends
    A = np.where(inn, 1, np.where(out, 0, calm * (1 - w) + own * w))
    return F, A.astype(np.float32)


def grade(F, A, gain):
    """Skin gets its colour gain and nothing else. Clothes and hair become the same neutral near-black."""
    P = F * np.array(gain, np.float32)
    lum = P @ np.array([.3, .59, .11], np.float32)
    bare = (P[..., 0] - P[..., 2] > 4) | (lum > 100)
    c = cv2.morphologyEx(((~bare) & (A > .5)).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3)))
    c = cv2.morphologyEx(c, cv2.MORPH_OPEN, disc(7))
    n, l, st, _ = cv2.connectedComponentsWithStats(c)
    for i in range(1, n):
        if st[i, 4] < 1500: c[l == i] = 0                                             # eyes, brows and beard stay as they are
    k = np.clip((CLOTH / max(float(np.median(lum[c > 0])), 1)) ** .8, .6, 1.6)
    c = np.where(A > .5, c, near(c, A > .5))
    w = cv2.GaussianBlur((c * (~bare)).astype(np.float32), (0, 0), 1.3)[..., None]
    return P * (1 - w) + lum[..., None] * k * np.array([.97, .985, 1.12], np.float32) * w


_place = None
def places():
    global _place
    if _place is None: _place = json.load(open(PLACE)) if os.path.exists(PLACE) else {}
    return _place


def person(eid, src, fr):
    """The person as they stand in the frame: colour and coverage, 960 x 960."""
    p = places()[f'{eid}/{src}-{fr}']
    F, A = cut(src, fr)
    pre = np.dstack([grade(F, A, p['gain']) * A[..., None], A])
    pre = cv2.GaussianBlur(pre, (0, 0), max(.56 * (1 / p['s'] - 1), .25))              # so that nothing breaks up when it gets smaller
    pre = cv2.warpAffine(pre, np.array([[p['s'], 0, p['x']], [0, p['s'], p['y']]]), (S, S), flags=cv2.INTER_CUBIC)
    a = np.clip(pre[..., 3], 0, 1)
    return np.where((a > .02)[..., None], np.clip(pre[..., :3] / np.maximum(a, .02)[..., None], 0, 255), 0).astype(np.float32), a


def picture(eid, F, A):
    """The person F, A in the lit studio."""
    return np.clip(F * A[..., None] + stage(A, wall(eid, A)) * (1 - A[..., None]), 0, 255)


def thumbnail(eid, F, A, flip):
    """The person larger, in the same light as in the photo, so that thumbnails in a list match each other."""
    ys, xs = np.where(A > .5)
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, max(ys.max() + 1, FLOOR + 10)
    side = min(S, max(x1 - x0, y1 - y0) * 1.16 + 24)
    bx, by = (min(max(c - side / 2, 0), S - side) for c in ((x0 + x1) / 2, (y0 + y1) / 2))
    crop = lambda v: np.asarray(Image.fromarray(v.astype(np.float32)).resize((S, S), Image.LANCZOS, (bx, by, bx + side, by + side)))
    a, behind = np.clip(crop(A), 0, 1), stage(A, wall(eid, A)) / ROOM                 # what the shadow and the wall panel do to the light
    back = ROOM * np.dstack([crop(behind[..., k]) for k in range(3)])
    im = np.dstack([crop(F[..., k] * A) for k in range(3)]) + back * (1 - a[..., None])
    im = Image.fromarray(np.clip(im + .5, 0, 255).astype(np.uint8))
    return (ImageOps.mirror(im) if flip else im).resize((256, 256), Image.LANCZOS)


# ---------- where a new photo stands ----------
POSE_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task'
# Limb lengths as a share of standing height (Drillis and Contini). Foreshortening only makes a
# limb look shorter, so the upper estimates are the reliable ones.
SEGMENTS = [((11, 23), 0.30), ((12, 24), 0.30), ((23, 25), 0.245), ((24, 26), 0.245), ((25, 27), 0.246),
            ((26, 28), 0.246), ((11, 13), 0.186), ((12, 14), 0.186), ((13, 15), 0.146), ((14, 16), 0.146)]
SKIN = (178, 124, 88)   # the usual colour of the skin in the finished photos


def body_height(im):
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    path = os.path.join(MODELS, 'pose_landmarker_heavy.task')
    if not os.path.exists(path): print('downloading pose model'); urllib.request.urlretrieve(POSE_URL, path)
    det = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
        base_options=mpt.BaseOptions(model_asset_path=path), running_mode=vision.RunningMode.IMAGE, min_pose_detection_confidence=0.2))
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(im).copy()))
    if not r.pose_landmarks: return None
    L, (w, h) = r.pose_landmarks[0], im.size
    est = [np.hypot((L[i].x - L[j].x) * w, (L[i].y - L[j].y) * h) / q for (i, j), q in SEGMENTS if min(L[i].visibility, L[j].visibility) >= 0.3]
    return float(np.percentile(est, 75)) if len(est) >= 3 else None


def measure(eid, frames):
    """Same body size in every frame and every exercise; feet on the floor; skin of the usual colour."""
    box, tall, area, gain = {}, {}, {}, {}
    for k in frames:
        F, A = cut(*k)
        ys, xs = np.where(A > .5)
        box[k], area[k] = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1), np.sqrt((A > .5).sum())
        tall[k] = body_height(load(*k))
        # A body stretched out (arms overhead) is at most ~1.3x its standing height.
        if tall[k]: tall[k] = max(tall[k], max(box[k][2] - box[k][0], box[k][3] - box[k][1]) / 1.32)
        sk = (A > .99) & (F[..., 0] - F[..., 2] > 25)
        gain[k] = [float(np.clip(t / max(m, 1), .7, 1.6)) for t, m in zip(SKIN, np.median(F[sk], 0))] if sk.sum() > 500 else [1, 1, 1]
    known = [k for k in frames if tall[k]]
    per = np.mean([tall[k] / area[k] for k in known]) if known else 1 / .42
    rel = {k: BODY / (tall[k] or area[k] * per) for k in frames}                      # no pose found: matched by area
    h = max((box[k][3] - box[k][1]) * rel[k] + AIR.get(k, 0) * S for k in frames)
    w = max((box[k][2] - box[k][0]) * rel[k] for k in frames)
    fit = min(1, FILL[0] * FLOOR / h, FILL[1] * S / w)
    for k in frames:
        s, (x0, _, x1, y1) = fit * rel[k], box[k]
        places()[f'{eid}/{k[0]}-{k[1]}'] = dict(s=round(s, 4), x=round(S / 2 - (x0 + x1) / 2 * s, 2), y=round(FLOOR - AIR.get(k, 0) * S - y1 * s, 2), gain=[round(g, 3) for g in gain[k]])
        print('measured', eid, k, flush=True)
    json.dump(dict(sorted(places().items())), open(PLACE, 'w'), indent=0)


def sequences():
    ids = {k.split('/')[0] for k in places()} | set(SEQ)
    if os.path.isdir(SRC): ids |= {os.path.splitext(f)[0].rsplit('-', 1)[0] for f in os.listdir(SRC) if f.lower().endswith(('.png', '.jpg', '.jpeg', '.webp'))}
    return {i: SEQ.get(i) or [(i, 'a', 0)] + ([(i, 'b', 0)] if f'{i}/{i}-b' in places() or photo_file(i, 'b') else []) for i in sorted(ids)}


def main():
    os.makedirs(OUT, exist_ok=True)
    seqs, book = sequences(), os.path.join(ROOT, 'src', 'data', 'demos.json')
    count = json.load(open(book)) if args and os.path.exists(book) else {}
    for eid in args or seqs:
        seq = seqs[eid]
        frames = sorted({(s, f) for s, f, _ in seq})
        if any(f'{eid}/{s}-{f}' not in places() for s, f in frames): measure(eid, frames)
        who = {k: person(eid, *k) for k in frames}
        done = {k: Image.fromarray((picture(eid, *who[k]) + .5).astype(np.uint8)) for k in frames}
        for n, (src, fr, flip) in enumerate(seq):
            out = ImageOps.mirror(done[(src, fr)]) if flip else done[(src, fr)]
            out.save(os.path.join(OUT, f'{eid}-{n}.webp'), 'WEBP', quality=80, method=6)
        src, fr, flip = seq[min(1, len(seq) - 1)]                                     # the end position
        thumbnail(eid, *who[(src, fr)], flip).save(os.path.join(OUT, f'{eid}-t.webp'), 'WEBP', quality=82, method=6)
        count[eid] = len(seq)
        print(eid, len(seq), 'frames', flush=True)
    with open(book, 'w') as fh: json.dump(dict(sorted(count.items())), fh, indent=0)
    print('done:', len(args or seqs), 'exercises')


if __name__ == '__main__':
    main()
