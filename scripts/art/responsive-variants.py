#!/usr/bin/env python3
"""生成响应式图片变体（-640 / -960）。

用法：python3 scripts/art/responsive-variants.py
依赖：Pillow（pip install Pillow）。变体文件名为 <base>-<width>.webp，
页面通过 src/lib/asset.ts 的 assetSrcSet() 自动引用。
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'public' / 'images'

# 每个目录生成哪些宽度：竖版人物立绘需要更小的档位，横版场景与活动海报用 960 即可
PLAN = {
    'characters': [640, 960],
    'scenes': [960],
    'events': [960],
    'history': [960],
}


def main() -> None:
    for folder, widths in PLAN.items():
        directory = PUBLIC / folder
        if not directory.is_dir():
            continue
        for src in sorted(directory.glob('*.webp')):
            with Image.open(src) as image:
                width, height = image.size
                for target in widths:
                    if width <= target:
                        continue
                    ratio = height / width
                    resized = image.convert('RGB').resize((target, round(target * ratio)), Image.LANCZOS)
                    out = src.with_name(src.stem + '-' + str(target) + '.webp')
                    resized.save(out, 'WEBP', quality=80, method=6)
                    print('generated ' + str(out.relative_to(ROOT)))


if __name__ == '__main__':
    main()
