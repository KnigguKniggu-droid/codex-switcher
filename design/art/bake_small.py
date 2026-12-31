"""Tray pictures and small rings in all three tones, with the same grade as Scene.tsx.  python bake_small.py <assets/scene>"""
import sys, numpy as np
from PIL import Image
d = sys.argv[1]
def grade(c, tone):
    if tone == 'ok': return c
    l = c.max(-1); l3 = l**3; l5 = l**5
    return c    # the place keeps its colors, only rings and bars change
load = lambda n: np.asarray(Image.open(f'{d}/{n}.webp').convert('RGB'), np.float32)/255
save = lambda a, n, q: Image.fromarray((a.clip(0, 1)*255+.5).astype(np.uint8)).save(f'{d}/{n}.webp', quality=q, method=6)
P = load('deep'); H, W = P.shape[:2]; S, CX, TOP = 208, 160, 30     # css px: frame height, ring center, frame top
yy, xx = np.mgrid[0:960, 0:640]/2.+.25; u = (xx-CX)/S; v = (yy-TOP)/S
px = ((.5+u/3.4)*W).clip(0, W-1).astype(int); py = ((v+.10)/2.60*H).clip(0, H-1).astype(int)
A = np.asarray(Image.fromarray((P*255).astype(np.uint8)).resize((W//3, H//3), Image.LANCZOS), np.float32)/255
t = A[(py//3).clip(0, H//3-1), (px//3).clip(0, W//3-1)]
from scipy.ndimage import gaussian_filter
t = np.stack([gaussian_filter(t[..., c], .5) for c in range(3)], -1)
r = np.hypot(u, v-.415); t *= 1-.55*(1-np.clip(abs(r-.31)/.3, 0, 1))[..., None]*(v < .7328)[..., None]   # quiet behind the meter
lim = t.max(-1, keepdims=True); k = np.clip((v-.80)/.15, 0, 1)[..., None]; t = t*(1-k)+t*(.16/(.16+lim))*k    # rows stand here
for tone in ('ok', 'low', 'out'): save(grade(t, tone), f'tray-{tone}', 82)
R = Image.open(f'{d}/ring-ok.webp'); a = np.asarray(R.convert('RGBA'), np.float32)/255
for tone in ('low', 'out'):
    l = (a[..., :3]@np.array([.3, .55, .15])).clip(0, 1)[..., None]; stops = ([.34, .08, .62], [.70, .36, 1], [.95, .82, 1]) if tone == 'low' else ([.52, .03, .30], [1, .27, .62], [1, .80, .92])
    lo, mid, hi = map(np.array, stops); k = np.clip(l/.45, 0, 1); m = np.clip((l-.45)/.5, 0, 1); hue = (lo*(1-k)+mid*k)*(1-m)+hi*m   # small: the hue must be plain
    g = np.concatenate([hue, a[..., 3:]], -1); Image.fromarray((g.clip(0, 1)*255+.5).astype(np.uint8)).save(f'{d}/ring-{tone}.webp', quality=84, method=6)
