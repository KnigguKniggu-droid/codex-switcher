"""Grade the 9:16 plate with the recipe of art/grade.py.  python grade_tall.py <dir with plate.npy ring.npy mask.npy> <outdir>
Positions stay in the units of the wide frame: v 0..1 is the wide frame, this plate runs from V0 to V0+1.4222 and is .8 wide."""
import sys, os, numpy as np
from scipy.ndimage import gaussian_filter, minimum_filter, zoom
from PIL import Image
src, out = sys.argv[1:3]; V0, CY, HZ = -.10, .415, .72
P = np.load(os.path.join(src, 'plate.npy')).astype(np.float32); G = np.load(os.path.join(src, 'ring.npy')).astype(np.float32)
H, W = P.shape[:2]; U = W/3.4; rng = np.random.default_rng(11)   # U: pixels in one wide-frame height
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); u = (xx+.5-W/2)/U; v = (yy+.5)/U+V0; r = np.hypot(u, v-CY)
def blur(a, s):
    k = max(1, int(s/5)); b = a[::k, ::k]
    b = np.stack([gaussian_filter(b[..., c], s/k, mode='constant') for c in range(3)], -1)
    return np.stack([zoom(b[..., c], (a.shape[0]/b.shape[0], a.shape[1]/b.shape[1]), order=1) for c in range(3)], -1)[:a.shape[0], :a.shape[1]]
def fbm(sx, sy, seed, oct=6):
    g = np.random.default_rng(seed); t = np.zeros((H, W), np.float32); amp = 1
    for o in range(oct):
        n = g.random((int(sy*2**o)+3, int(sx*2**o)+3)).astype(np.float32)
        t += (zoom(n, (H/(n.shape[0]-2), W/(n.shape[1]-2)), order=3 if o < 3 else 1)[:H, :W]-.5)*amp; amp *= .52
    return t
# The glow spills past the frame edge, so blur on a canvas of the wide frame's shape
cw, ch = int(U*3.8), int(U*2.0); ring = np.minimum(G[..., :3], 60); n = int(round(U)); ring = np.stack([zoom(ring[..., c], n/ring.shape[0], order=1) for c in range(3)], -1); n = ring.shape[0]
canvas = np.zeros((ch, cw, 3), np.float32); a = (ch-n)//2; b = (cw-n)//2; canvas[a:a+n, b:b+n] = ring
glow = blur(canvas, U*.04)*.16+blur(canvas, U*.12)*.10+blur(canvas, U*.28)*.055
top = int(round(ch/2-(CY-V0)*U)); left = (cw-W)//2; wide = np.zeros((H, W, 3), np.float32); part = glow[max(top, 0):top+H, left:left+W]; wide[max(-top, 0):max(-top, 0)+part.shape[0]] = part
cloud = np.clip(fbm(6.5, 9.0, 3)+.16, 0, 1)**1.7*np.exp(-((r-.34)/.34)**2)*np.clip((r-.20)/.2, 0, 1)
far = np.clip(fbm(5.0, 7.0, 21)+.10, 0, 1)**1.8*np.clip((.10-v)/.2, 0, 1)      # faint cloud in the open sky above the ring
low = np.exp(-np.clip(HZ-v, 0, 1)/.085)
sky = np.array([.0028, .0065, .020])*(1-.45*v[..., None])+np.array([.030, .105, .36])*cloud[..., None]*.62+np.array([.040, .060, .23])*far[..., None]*.40+np.array([.012, .055, .19])*low[..., None]*.55
k = 4200; st = np.zeros((H, W), np.float32); st[rng.integers(0, int(U*(HZ-V0)), k), rng.integers(0, W, k)] = rng.pareto(1.7, k).clip(0, 14)*.10+.04
st = gaussian_filter(st, U/2160*.8)*5*(U/2160)**2*np.clip((r-.40)/.1, 0, 1); sky += st[..., None]*np.array([.75, .88, 1.0])
void = np.clip((r-.17)/.13, 0, 1)**1.5; sky *= (.12+.88*void)[..., None]
al = P[..., 3:4].clip(0, 1); plate = P[..., :3]+sky*(1-al)+wide*((1-al)+.45*al)*(.10+.90*void)[..., None]
def tone(c, e):
    c = np.maximum(c*e, 0); m = c.max(-1, keepdims=True)+1e-6; s = 1-np.exp(-m*1.15); w = np.clip((m-1.6)/9, 0, .90); return c/m*s*(1-w)+s*w
enc = lambda c: np.where(c <= .0031308, c*12.92, 1.055*np.power(np.maximum(c, 1e-8), 1/2.4)-.055)
vig = 1-.42*np.clip(np.hypot(u/1.25, (v-.6)/2.4)-.45, 0, 1)[..., None]
img = (enc(tone(plate*vig, 1.25))*255+rng.triangular(-1, 0, 1, plate.shape)+.5).clip(0, 255).astype(np.uint8)
Image.fromarray(img).save(os.path.join(out, 'plate-deep.png'), optimize=True)
q = np.load(os.path.join(src, 'mask.npy')); Image.fromarray((gaussian_filter(minimum_filter(q, 5), .9).clip(0, 1)*255+.5).astype(np.uint8)).convert('RGB').save(os.path.join(out, 'mask-deep.png'))
print(img.shape, q.shape, img.mean())
