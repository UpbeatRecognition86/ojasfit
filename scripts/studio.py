"""The studio every photo and clip of a move stands in: one wall, one floor, one light.

Change the light here only, then run process_demos.py and motion/make.py again for ALL moves, so
that brightness never jumps from one move to the next. The top and bottom edge keep the colours
--studio-top and --studio-low of the page, and the sides are the gradient --studio in
src/styles/base.css, which `python3 scripts/studio.py` prints."""
import numpy as np, cv2

S = 960                                      # size of a photo (square)
FLOOR = 0.885 * S                            # where feet touch the floor
TOP, LOW = (27, 31, 66), (15, 14, 30)        # --studio-top, --studio-low
PEAK = (116, 124, 166)                       # the wall where the light is strongest
WALLS = {'wall_pushup': 'right', 'wall_sit': 'left'}   # moves that lean on a wall: on which side it stands

smooth = lambda x: np.clip(x, 0, 1) ** 3 * (np.clip(x, 0, 1) * (np.clip(x, 0, 1) * 6 - 15) + 10)


def base(y):
    """What is left at the four edges: the colours of the page."""
    return np.array(TOP, float) + (np.array(LOW, float) - TOP) * smooth((y - .35) / .65)[..., None]


def room():
    """The empty studio: a soft pool of light on the wall and the floor, gone before it reaches an edge."""
    y, x = (np.arange(S) + .5)[:, None] / S, np.abs((np.arange(S) + .5)[None, :] / S * 2 - 1)
    v = np.abs(y - .55) / np.where(y < .55, .59, .85)
    r = np.minimum((x ** 2.2 + v ** 2.2) ** (1 / 2.2), 1)
    light = np.cos(np.pi / 2 * r) ** 1.8 * smooth(y / .2) * smooth((1 - y) / .15)
    light *= 1 - .05 * smooth((y - .765) / .07)                                       # the floor takes a little less than the wall
    return base(y) + light[..., None] * (np.array(PEAK, float) - base(y))


ROOM = room().astype(np.float32)


def shadow(A):
    """How much of the light the body keeps from the floor (0..1), from its outline A: dark and narrow
    where it touches, wide and faint below parts that are in the air."""
    q = S / A.shape[0]
    n, F, b = A.shape[0], FLOOR / q, A > .5
    some = b.any(0)
    low = np.where(some, n - 1 - b[::-1].argmax(0), 0).astype(np.float32)
    c = np.where(some, np.clip((F - low) * q, 0, None), 0)
    y, out = (np.arange(n)[:, None] - F) * q, np.zeros(A.shape, np.float32)
    blur = lambda v, s: cv2.GaussianBlur(v[None].astype(np.float32), (0, 0), s / q)[0]
    for far, sx, sy, dy, dark in ((12, 5, 4.5, 1, .62), (34, 16, 9, 3, .38), (170, 46, 17, 6, .34)):
        d = np.exp(-c / far) * some
        up = blur(d * np.minimum(c, 40), sx) / np.maximum(blur(d, sx), 1e-4)          # a foot further back touches a little higher
        out = 1 - (1 - out) * (1 - dark * np.exp(-((y - dy + .8 * up[None]) / sy) ** 2 / 2) * blur(d, sx)[None])
    return out


def wall(eid, A):
    """The piece of wall for moves that lean on one: (colour, coverage), or None."""
    if eid not in WALLS: return None
    right, cols = WALLS[eid] == 'right', np.where((A > .5).any(0))[0]
    edge, wide, top = (cols.max() + 1 if right else cols.min()), round(.07 * S), round(.08 * S)
    x = np.arange(S)[None, :]
    at = (x - edge if right else edge - 1 - x)                                       # pixels in from the face of the wall
    on = ((at >= 0) & (at < wide) & (np.arange(S)[:, None] >= top) & (np.arange(S)[:, None] < round(FLOOR))).astype(np.float32)
    shade = .80 - .12 * np.clip(at / wide, 0, 1)
    F = ROOM * shade[..., None] + np.exp(-((at - 1) / 1.6) ** 2)[..., None] * np.array([26, 28, 34])
    return np.clip(F, 0, 255).astype(np.float32), on


def stage(A, panel=None, prop=None):
    """The studio behind a body with outline A; prop is a chair: (colour, coverage)."""
    n = A.shape[0]
    P = 1 - (1 - A) * (1 - (panel[1] if panel else 0)) * (1 - (prop[1] if prop else 0))
    img = ROOM * (1 - shadow(P)[..., None])
    for p in (panel, prop):
        if p: img = img * (1 - p[1][..., None]) + p[0] * p[1][..., None]
    return img


if __name__ == '__main__':
    at = [0, .35, .45, .55, .65, .75, .85, .95, 1]
    print('--studio: linear-gradient(to bottom, ' + ', '.join(f'rgb({",".join(str(round(c)) for c in base(np.array(p)))}) {round(p * 100)}%' for p in at) + ');')
