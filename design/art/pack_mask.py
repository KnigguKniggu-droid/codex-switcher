# deep-mask.webp: red = open water, green = how near (depth.py). Usage: pack_mask.py mask-deep.png depth.npy out.webp
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter, maximum_filter
near = np.load(sys.argv[2]); h, w = near.shape; U = w / 3.4
v, u = (np.mgrid[0:h, 0:w] + .5) / U; u -= 1.7; v -= .10
# The figure is thin and stands before bright water, where a hard step in depth would tear. The water around it goes along.
figure = (np.abs(near - (3 / 30) ** .5) < .02) & (u > -.06) & (u < .13) & (v > .70) & (v < .875)
soft = gaussian_filter(binary_dilation(figure, iterations=26).astype(float), 11)
soft = np.where(v > .715, soft, soft * np.clip((v - .66) / .055, 0, 1))
near = maximum_filter(near, 3)  # soft edges in the picture go with the nearer thing
near = near * (1 - soft) + (3 / 30) ** .5 * soft
sea = np.asarray(Image.open(sys.argv[1]).convert("L").resize((w, h), Image.BICUBIC))
out = np.stack([sea, (near.clip(0, 1) * 255 + .5).astype(np.uint8), np.zeros_like(sea)], -1)
Image.fromarray(out).save(sys.argv[3], lossless=True, method=6)
print("figure pixels", figure.sum())
