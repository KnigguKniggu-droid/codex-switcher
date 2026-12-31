# Blender 5.3, headless. Builds the Tide Ring scene and renders two layers.
#   blender -b --factory-startup --python-exit-code 1 -P scene.py -- <outdir> <height> <plateSpp> <ringSpp>
# plate: basalt shore, figure, sea. The ring lights and reflects but is hidden from the camera.
# ring:  the ring alone, square, centred on its own axis, so a shader can turn it.
import bpy, sys, math, random, os
from mathutils import Vector, noise, Matrix
out, H, SPP_P, SPP_R = sys.argv[sys.argv.index('--')+1:][:4]
H, SPP_P, SPP_R = int(H), int(SPP_P), int(SPP_R)
os.makedirs(out, exist_ok=True)
random.seed(7)
V0, HH, WU = -.10, 2.60, 3.40   # deep plate for Codex Switcher: from v = -.10 to 2.50, 3.4 frame heights wide
TALL = False  # 9:16 plate for a vertical monitor: .8 frame heights wide, from v = -.17 to 1.2522
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
LENS, SENSOR = 28.0, 36.0
UNIT = SENSOR/LENS*0.5625            # slope covered by one frame height
HORIZON, CY, RR = 0.72, 0.415, 0.302  # fractions of frame height, from the top
CAM_Z, D = 3.7, 400.0
RING_Z = CAM_Z + (HORIZON-CY)*UNIT*D
R = RR*UNIT*D

# ---------- materials
def mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    return m, nt, nt.nodes.new('ShaderNodeOutputMaterial')
def emission(name, col, power):
    m, nt, o = mat(name)
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); e.inputs[1].default_value = power
    nt.links.new(e.outputs[0], o.inputs[0]); return m
def principled(nt, base, rough, metal=0.0, ior=1.45):
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    for s, v in (('Base Color', (*base, 1)), ('Roughness', rough), ('Metallic', metal), ('IOR', ior)):
        p.inputs[s].default_value = v
    return p
def haze(nt, shader, o, reach, col, top):
    """Distance haze on the camera ray only, so the far shore sinks into the ring's light."""
    cam = nt.nodes.new('ShaderNodeCameraData'); lp = nt.nodes.new('ShaderNodeLightPath')
    a = nt.nodes.new('ShaderNodeMath'); a.operation = 'DIVIDE'; a.inputs[1].default_value = -reach
    b = nt.nodes.new('ShaderNodeMath'); b.operation = 'EXPONENT'
    c = nt.nodes.new('ShaderNodeMath'); c.operation = 'SUBTRACT'; c.inputs[0].default_value = 1
    d = nt.nodes.new('ShaderNodeMath'); d.operation = 'MULTIPLY'; d.inputs[1].default_value = top
    f = nt.nodes.new('ShaderNodeMath'); f.operation = 'MULTIPLY'
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); e.inputs[1].default_value = 1
    mx = nt.nodes.new('ShaderNodeMixShader')
    L = nt.links.new
    L(cam.outputs['View Distance'], a.inputs[0]); L(a.outputs[0], b.inputs[0]); L(b.outputs[0], c.inputs[1])
    L(c.outputs[0], d.inputs[0]); L(d.outputs[0], f.inputs[0]); L(lp.outputs['Is Camera Ray'], f.inputs[1])
    L(f.outputs[0], mx.inputs[0]); L(shader.outputs[0], mx.inputs[1]); L(e.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0])

def add(name, verts, faces, m, smooth=False):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    if smooth: me.polygons.foreach_set('use_smooth', [True]*len(me.polygons))
    ob = bpy.data.objects.new(name, me); ob.data.materials.append(m); S.collection.objects.link(ob); return ob

# ---------- the ring
ring = []
strands = [('core', (0.70, 0.90, 1.0), 6.5, 0.15, 0.0045, 95), ('ice', (0.16, 0.58, 1.0), 3.0, 0.13, 0.018, 300),
           ('blue', (0.030, 0.20, 1.0), 4.2, 0.12, 0.046, 640), ('violet', (0.20, 0.05, 1.0), 2.4, 0.11, 0.085, 300),
           ('ember', (1.0, 0.22, 0.035), 6.0, 0.10, 0.070, 110)]
for name, col, power, w, spread, count in strands:
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = w; cu.bevel_resolution = 1; cu.resolution_u = 1
    for _ in range(count):
        a0 = random.uniform(0, math.tau); span = random.uniform(0.12, 1.7) * (1.6 if name == 'core' else 1)
        r0 = R*(1+random.gauss(0.0 if name != 'violet' else 0.03, spread)); drift = random.gauss(0, 0.030)*R
        y0 = random.gauss(0, 5); phase = random.uniform(0, 9); n = max(24, int(span*150))
        sp = cu.splines.new('POLY'); sp.points.add(n-1); k = random.uniform(0.35, 1.5)
        for i, p in enumerate(sp.points):
            t = i/(n-1); a = a0+span*t
            r = r0+drift*t+R*0.007*noise.noise(Vector((a*5, phase, 0)))+R*0.0025*noise.noise(Vector((a*23, phase, 3)))
            p.co = (r*math.cos(a), y0+3*noise.noise(Vector((a*2, phase, 7))), r*math.sin(a), 1)
            p.radius = k*(math.sin(math.pi*t)**0.7+0.03)
    ob = bpy.data.objects.new(name, cu); cu.materials.append(emission(name, col, power)); S.collection.objects.link(ob); ring.append(ob)
# discharges that leave the ring
cu = bpy.data.curves.new('bolt', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.20; cu.bevel_resolution = 1
def bolt(p, d, length, width, depth=0):
    pts = [p.copy()]; n = int(length/1.5)
    for i in range(n):
        d = (d+Vector((random.gauss(0, .24), 0, random.gauss(0, .24)))).normalized(); p = p+d*1.5; pts.append(p.copy())
        if depth < 2 and random.random() < 0.10: bolt(p, (d+Vector((random.gauss(0, .9), 0, random.gauss(0, .9)))).normalized(), length*0.42, width*0.55, depth+1)
    sp = cu.splines.new('POLY'); sp.points.add(len(pts)-1)
    for i, q in enumerate(pts): sp.points[i].co = (*q, 1); sp.points[i].radius = width*(1-i/len(pts))+0.08
for a in (0.35, 0.95, 1.9, 2.55, 3.35, 4.1, 5.0, 5.75):
    a += random.uniform(-.15, .15); n = Vector((math.cos(a), 0, math.sin(a))); t = Vector((-n.z, 0, n.x))
    bolt(n*R*random.uniform(.97, 1.03), (n*random.uniform(.15, .6)+t).normalized(), random.uniform(34, 70), .8)
ob = bpy.data.objects.new('bolt', cu); cu.materials.append(emission('bolt', (0.45, 0.80, 1.0), 11)); S.collection.objects.link(ob); ring.append(ob)
# broken glass caught in the orbit
m, nt, o = mat('glass'); p = principled(nt, (0.012, 0.020, 0.05), 0.16, 0.35, 1.6); nt.links.new(p.outputs[0], o.inputs[0])
verts, faces = [], []
for i in range(7200):
    a = random.uniform(0, math.tau); big = random.random() < 0.035
    r = R*(1+random.gauss(0.015, 0.085)); s = (random.uniform(1.5, 3.4) if big else random.paretovariate(2.2)*0.30); s = min(s, 3.6)
    c = Vector((r*math.cos(a), random.gauss(-4, 9), r*math.sin(a)))
    rot = Matrix.Rotation(a+random.gauss(0, .5), 3, 'Y') @ Matrix.Rotation(random.uniform(0, 6.3), 3, 'Z') @ Matrix.Rotation(random.uniform(0, 6.3), 3, 'X')
    b = len(verts); k = random.choice((4, 5)); th = random.uniform(.10, .28)
    poly = [(math.cos(j/k*math.tau+random.uniform(-.35, .35))*random.uniform(.5, 1.15), math.sin(j/k*math.tau)*random.uniform(.7, 1.9)) for j in range(k)]
    for sgn in (-1, 1):
        for x, z in poly: verts.append(tuple(c+rot @ Vector((x*s*(1 if sgn < 0 else .82), sgn*th*s, z*s*(1 if sgn < 0 else .82)))))
    faces.append(tuple(b+j for j in range(k))); faces.append(tuple(b+k+j for j in reversed(range(k))))
    for j in range(k): faces.append((b+j, b+k+j, b+k+(j+1) % k, b+(j+1) % k))
ring.append(add('shards', verts, faces, m))
for ob in ring: ob.location = (0, D, RING_Z)

# ---------- the shore: basalt columns, low in the middle so nothing crosses the ring
m, nt, o = mat('basalt'); p = principled(nt, (0.018, 0.021, 0.030), 0.34)
tc = nt.nodes.new('ShaderNodeTexCoord'); n1 = nt.nodes.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 2.4; n1.inputs['Detail'].default_value = 9
bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.42; bp.inputs['Distance'].default_value = 0.10
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = .35; mr.inputs['From Max'].default_value = .65; mr.inputs['To Min'].default_value = .10; mr.inputs['To Max'].default_value = .52
L = nt.links.new; L(tc.outputs['Object'], n1.inputs['Vector']); L(n1.outputs[0], bp.inputs['Height']); L(bp.outputs[0], p.inputs['Normal']); L(n1.outputs[0], mr.inputs[0]); L(mr.outputs[0], p.inputs['Roughness'])
haze(nt, p, o, 260, (0.010, 0.030, 0.095), 0.9)
verts, faces = [], []; rad = 1.0; dx, dy = rad*1.5, rad*math.sqrt(3)
def column(x, y, top, r=rad*0.97):
    b = len(verts); tw = random.uniform(-.06, .06); tilt = (random.gauss(0, .035), random.gauss(0, .035))
    ang = [j*math.pi/3+tw for j in range(6)]
    for z, rr in ((-3, r), (top-0.07, r), (top, r-0.075)):
        for a in ang: verts.append((x+rr*math.cos(a), y+rr*math.sin(a), z+(tilt[0]*math.cos(a)+tilt[1]*math.sin(a) if z > -3 else 0)))
    for lv in (0, 6):
        for j in range(6): faces.append((b+lv+j, b+lv+(j+1) % 6, b+lv+6+(j+1) % 6, b+lv+6+j))
    faces.append(tuple(b+12+j for j in range(6)))
FIG_Y = 30.0
for i in range(-130, 131):
    for j in range(0, 130):
        x = i*dx; y = 7+j*dy+(dy/2 if i % 2 else 0)
        edge = abs(x)/(y*SENSOR/LENS/2)/(.60 if TALL else 1)           # 0 centre, 1 frame edge
        if edge > 1.95: continue
        # The cliffs go on past the old edge. Their random numbers are kept apart, so the shore itself stays as it was.
        outer = edge > 1.35 or abs(i) > 86; kept = random.getstate() if outer else None
        if outer: random.seed(i*1009+j)
        f = min(1.32, max(0, (edge-0.40)/0.60)); big = noise.noise(Vector((x*.045, y*.030, 1.7))); small = noise.noise(Vector((x*.33, y*.33, 5)))
        top = -0.95+f**1.6*(6.2+6.5*big)*(0.55+min(1, y/55)*0.9)+1.0*small+random.gauss(0, .16)+(0.5*f)
        if edge < 0.56: top = min(top, 1.7)
        lane = abs(x-1.6*math.sin(y*.11))
        if 8 < y < FIG_Y+3 and lane < 1.2 and random.random() < .80: top = max(top, random.uniform(.10, .34))
        if math.hypot(x, y-FIG_Y) < 2.7: top = random.uniform(.10, .20)
        if y < 17: top = min(top, .45+.95*max(0, (y-9)/8)+.25*small)   # low near the camera, so the shore opens instead of walling the view
        if top >= -0.12:
            size = len(verts), len(faces); column(x, y, top)
            if top < .05 and y < 25: del verts[size[0]:], faces[size[1]:]   # barely awash: reads as a smudge on the water
        if outer: random.setstate(kept)
# the stones go on to the viewer's feet
for i in range(-9, 10):
    for j in range(-4, 0):
        x = i*dx; y = 7+j*dy+(dy/2 if i % 2 else 0)
        if y < 1.2: continue
        half = y*SENSOR/LENS/2*1.35; edge = abs(x)/half; lane = abs(x-1.6*math.sin(y*.11)-.9)
        top = random.uniform(.05, .30) if lane < 1.0 and random.random() < .7 else (random.uniform(.0, .5) if edge > .62 and random.random() < .75 else -1)
        if top < -0.12: continue
        column(x, y, top)
shore = add('shore', verts, faces, m)

# ---------- the figure: a hooded cloak pulled by the wind, turned to the ring
m, nt, o = mat('cloth'); p = principled(nt, (0.010, 0.011, 0.017), 0.62)
p.inputs['Sheen Weight'].default_value = .5; nt.links.new(p.outputs[0], o.inputs[0])
prof = [(0.00, .50), (.10, .47), (.45, .37), (.85, .29), (1.15, .255), (1.36, .27), (1.46, .215), (1.53, .125), (1.60, .135), (1.69, .158), (1.79, .140), (1.87, .075), (1.905, .012)]
verts, faces = [], []; N = 72
for k, (z, r) in enumerate(prof):
    for j in range(N):
        a = j/N*math.tau; low = max(0, 1-z/1.2)
        fold = 1+low*.13*math.sin(a*9+z*2.1)+low*.07*math.sin(a*17+1.3)
        wind = low**1.7*(.85*max(0, math.cos(a-.25))+.16)
        verts.append((r*fold*math.cos(a)+wind*.95, r*.80*fold*math.sin(a), z+low**2*.30*max(0, math.cos(a-.25))*math.sin(a*3+1)))
for k in range(len(prof)-1):
    for j in range(N): faces.append((k*N+j, k*N+(j+1) % N, (k+1)*N+(j+1) % N, (k+1)*N+j))
faces.append(tuple((len(prof)-1)*N+j for j in range(N)))
fig = add('figure', verts, faces, m, True); fig.location = (0, FIG_Y, .13); fig.scale = (1.55,)*3

# ---------- the sea
m, nt, o = mat('sea'); p = principled(nt, (0.0012, 0.0035, 0.010), 0.045, 0, 1.333); L = nt.links.new
geo = nt.nodes.new('ShaderNodeNewGeometry'); prev = None
for scale, stretch, dist, det in ((.035, 3.2, 1.5, 2), (.20, 2.6, .34, 4), (1.3, 1.8, .045, 5)):
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale/stretch, scale, scale)
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1; nz.inputs['Detail'].default_value = det
    b = nt.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value = 1; b.inputs['Distance'].default_value = dist
    L(geo.outputs['Position'], mp.inputs[0]); L(mp.outputs[0], nz.inputs['Vector']); L(nz.outputs[0], b.inputs['Height'])
    if prev: L(prev.outputs[0], b.inputs['Normal'])
    prev = b
L(prev.outputs[0], p.inputs['Normal']); haze(nt, p, o, 900, (0.010, 0.040, 0.15), 0.75)
sea = add('sea', [(-5000, -60, 0), (5000, -60, 0), (5000, 9000, 0), (-5000, 9000, 0)], [(0, 1, 2, 3)], m)

# ---------- light: the ring does the work. The panels carry its power with less noise.
def area(loc, rot, size, power, col):
    l = bpy.data.lights.new('l', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power; l.color = col
    ob = bpy.data.objects.new('l', l); ob.location = loc; ob.rotation_euler = rot; S.collection.objects.link(ob)
    ob.visible_camera = False; ob.visible_glossy = False; return ob
lights = [area((0, D*.55, RING_Z*.9), (math.radians(-100), 0, 0), 130, 3.0e6, (.22, .50, 1.0)),
          area((-46, 8, 24), (math.radians(38), math.radians(-42), 0), 12, 5.5e3, (.34, .22, 1.0)),
          area((40, 62, 22), (math.radians(-35), math.radians(38), 0), 14, 2.4e4, (1.0, .30, .08))]
sheen = area((0, 34, 30), (math.radians(-28), 0, 0), 26, float(os.environ.get('SHEEN', '2.0e4')), (.30, .42, 1.0)); sheen.visible_glossy = True   # wet light on the near water and stones
sheen2 = area((-22, 20, 16), (math.radians(-10), math.radians(-40), 0), 12, float(os.environ.get('SHEEN', '2.0e4'))*.22, (.52, .24, 1.0)); sheen2.visible_glossy = True
only = bpy.data.collections.new('stones'); only.objects.link(shore)
for l in (sheen, sheen2): l.light_linking.receiver_collection = only
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.006, .016, .050, 1); bg.inputs[1].default_value = .55

# ---------- camera and render
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co
co.location = (0, 0, CAM_Z); co.rotation_euler = (math.radians(90), 0, 0); cam.lens = LENS; cam.clip_end = 12000
S.render.engine = 'CYCLES'; C = S.cycles
prefs = bpy.context.preferences.addons['cycles'].preferences; dev = 'CPU'
for t in ('HIP', 'OPTIX', 'CUDA', 'ONEAPI'):
    try: prefs.compute_device_type = t
    except TypeError: continue
    prefs.get_devices(); g = [d for d in prefs.devices if d.type == t]
    if g:
        for d in prefs.devices: d.use = d.type == t and 'Graphics' not in d.name.replace('RX', '')
        if not any(d.use for d in g): g[0].use = True
        dev = t; break
C.device = 'GPU' if dev != 'CPU' else 'CPU'
print('DEVICE', dev, [d.name for d in prefs.devices if d.use])
C.use_denoising = True; C.use_adaptive_sampling = True; C.adaptive_threshold = .008; C.sample_clamp_indirect = 12; C.max_bounces = 7; C.caustics_reflective = False; C.caustics_refractive = False
S.view_settings.view_transform = 'Raw' if False else 'Standard'
S.render.film_transparent = True
S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_mode = 'RGBA'; S.render.image_settings.color_depth = '16'
def render(name, w_, h_, sensor, shift, spp):
    S.render.resolution_x, S.render.resolution_y = w_, h_; S.render.resolution_percentage = 100
    cam.sensor_fit = 'HORIZONTAL'; cam.sensor_width = sensor; cam.shift_y = shift; C.samples = spp
    S.render.filepath = os.path.join(out, name); bpy.ops.render.render(write_still=True); print('WROTE', name, flush=True)
for ob in ring: ob.visible_camera = False
render('plate.exr', int(round(H*WU/HH)), H, SENSOR*.5625*WU, (HORIZON-(V0+HH/2))/WU, SPP_P)
for ob in ring: ob.visible_camera = True
for ob in (sea, shore, fig): ob.hide_render = True
H = 1280 if H > 2000 else 480
render('ring.exr', H, H, SENSOR*.5625, HORIZON-CY, SPP_R)
for ob in (sea, shore, fig): ob.hide_render = False
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'tide-ring.blend'), compress=True)
