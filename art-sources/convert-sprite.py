#!/usr/bin/env python3
"""把抠好的透明 PNG 转成项目资产规格：900x1400、透明底、底部贴齐画布下沿的 webp。

用法：python3 art-sources/convert-sprite.py <输入.png> <输出.webp>
先按透明区域裁掉多余边，再等比缩放到 900x1400 以内并贴底居中；体积超过 300KB 时逐级降质量。
"""
import sys
from PIL import Image

W, H = 900, 1400
LIMIT = 300_000

src, dst = sys.argv[1], sys.argv[2]
import os
os.makedirs(os.path.dirname(dst), exist_ok=True)
im = Image.open(src).convert("RGBA")
box = im.getbbox()
if box:
    im = im.crop(box)
scale = min(W / im.width, H / im.height)
size = (max(1, round(im.width * scale)), max(1, round(im.height * scale)))
im = im.resize(size, Image.LANCZOS)
canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
canvas.alpha_composite(im, ((W - size[0]) // 2, H - size[1]))
for quality in (90, 86, 82, 78, 74, 70):
    canvas.save(dst, "WEBP", quality=quality, method=6)
    import os
    if os.path.getsize(dst) <= LIMIT:
        break
print(dst, canvas.size, "figure", size, "quality", quality, "bytes", os.path.getsize(dst))
