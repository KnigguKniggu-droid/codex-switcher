import bpy, sys, os, numpy as np
d = sys.argv[sys.argv.index('--')+1]
for n in ('plate', 'ring'):
    im = bpy.data.images.load(os.path.join(d, n+'.exr')); im.colorspace_settings.name = 'Non-Color'
    w, h = im.size; a = np.empty(w*h*4, np.float32); im.pixels.foreach_get(a)
    np.save(os.path.join(d, n+'.npy'), a.reshape(h, w, 4)[::-1].astype(np.float16)); print(n, w, h)
