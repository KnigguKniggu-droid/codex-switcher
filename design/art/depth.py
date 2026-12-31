# Opens tide-ring.blend and renders how near everything is, as sqrt(3 / distance in metres). Sky and horizon are 0.
#   blender -b tide-ring.blend -P depth.py -- <out.npy> <width> <height>
import bpy, sys, numpy as np
out, w, h = sys.argv[sys.argv.index('--')+1:]; S = bpy.context.scene
m = bpy.data.materials.new('near'); m.use_nodes = True; nt = m.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
cam = nt.nodes.new('ShaderNodeCameraData'); L = nt.links.new
def op(kind, a, b=None):
    n = nt.nodes.new('ShaderNodeMath'); n.operation = kind
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: L(v, n.inputs[i])
    return n.outputs[0]
e = nt.nodes.new('ShaderNodeEmission'); L(op('MINIMUM', op('SQRT', op('DIVIDE', 3.0, cam.outputs['View Z Depth'])), 1.0), e.inputs[1])
o = nt.nodes.new('ShaderNodeOutputMaterial'); L(e.outputs[0], o.inputs[0])
for ob in S.objects:
    if ob.type in ('MESH', 'CURVE'):
        keep = ob.name in ('sea', 'shore', 'figure'); ob.hide_render = not keep
        if keep: ob.data.materials.clear(); ob.data.materials.append(m)
    elif ob.type == 'LIGHT': ob.hide_render = True
c = S.camera.data; c.sensor_width = 36*.5625*3.4; c.shift_y = (.72-1.2)/3.4
S.world.node_tree.nodes; [setattr(n.inputs[1], 'default_value', 0) for n in S.world.node_tree.nodes if n.type == 'BACKGROUND']
S.render.resolution_x, S.render.resolution_y = int(w), int(h); S.cycles.samples = 1; S.cycles.use_denoising = False; S.cycles.device = 'CPU'
S.cycles.pixel_filter_type = 'BOX'; S.cycles.filter_width = .01
S.render.filepath = out[:-4]+'.exr'; bpy.ops.render.render(write_still=True)
im = bpy.data.images.load(out[:-4]+'.exr'); im.colorspace_settings.name = 'Non-Color'; a = np.empty(int(w)*int(h)*4, np.float32); im.pixels.foreach_get(a)
a = a.reshape(int(h), int(w), 4)[::-1, :, 0]; np.save(out, a); print('DEPTH', a.min(), a.max(), a.mean())
