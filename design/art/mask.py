# Opens tide-ring.blend and renders where open water shows, so only water ripples.
#   blender -b tide-ring.blend -P mask.py -- <out.npy> <width> <height>
import bpy, sys, numpy as np, os
out, w, h = sys.argv[sys.argv.index('--')+1:]; S = bpy.context.scene
def flat(v):
    m = bpy.data.materials.new('f'); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (v, v, v, 1); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0]); return m
on, off = flat(1), flat(0)
for ob in S.objects:
    if ob.type in ('MESH', 'CURVE'):
        keep = ob.name in ('sea', 'shore', 'figure'); ob.hide_render = not keep
        if keep: ob.data.materials.clear(); ob.data.materials.append(on if ob.name == 'sea' else off)
c = S.camera.data; c.sensor_width = 36; c.shift_y = (.72-.5)*.5625
c.sensor_width = 36*.5625*3.4; c.shift_y = (.72-1.2)/3.4
S.render.resolution_x, S.render.resolution_y = int(w), int(h); S.cycles.samples = 64; S.cycles.use_denoising = False; S.cycles.device = 'CPU'
S.render.filepath = out[:-4]+'.exr'; bpy.ops.render.render(write_still=True)
im = bpy.data.images.load(out[:-4]+'.exr'); im.colorspace_settings.name = 'Non-Color'; a = np.empty(int(w)*int(h)*4, np.float32); im.pixels.foreach_get(a)
np.save(out, a.reshape(int(h), int(w), 4)[::-1, :, 0]); print('MASK', a[0::4].mean())
