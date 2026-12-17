"""python3 sheet.py <previewDir> -> previewDir/sheet.jpg (all preview stills in a grid, 4 across)."""
import sys, os
from PIL import Image
d = sys.argv[1]; files = [l for l in open(os.path.join(d, 'files.txt')).read().split('\n') if l]
ims = [Image.open(os.path.join(d, f)).convert('RGB') for f in files]
w = 480; h = round(ims[0].height * w / ims[0].width); cols = 4; rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h), (40, 40, 40))
for i, im in enumerate(ims): sheet.paste(im.resize((w, h)), ((i % cols) * w, (i // cols) * h))
sheet.save(os.path.join(d, 'sheet.jpg'), quality=85); print(os.path.join(d, 'sheet.jpg'))
