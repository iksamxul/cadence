# Turns Cadence's captures into the site's images and videos, sharp at every
# pixel density.
#
#   python tools/encode.py [names,comma-separated]
#
# Images: each capture (a PNG master, taken hidden at device scale 2 or 3) is
# cropped and downscaled with Lanczos, a sharp filter, to the widths in
# tools/assets.json, never above the master's own width. Each width is written
# as AVIF (4:4:4, so coloured text keeps its edges) and WebP. One fallback is
# written as JPEG, or PNG when the capture has transparency.
#
# Video: a folder of frames, stepped on the app's own clock at 60 fps, is
# encoded with ffmpeg at each listed height. AV1 goes in WebM and H.264 High in
# MP4, both 60 fps.
#
# The sizes and bytes written go to src/images.json for the HTML build. Files in
# docs/img that no entry names any more are removed.
#
# Needs Pillow with AVIF (12 or later) and ffmpeg built with libsvtav1 and
# libx264. These are tools on the machine that encodes; the site itself loads
# nothing but its own files.

import json
import os
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CAPTURES = Path(os.environ.get('CAPTURES', ROOT.parent.parent / 'Klick' / 'lab' / 'site' / 'shots'))
OUT = ROOT / 'docs' / 'img'
MANIFEST = ROOT / 'src' / 'images.json'
FFMPEG = os.environ.get('FFMPEG', 'ffmpeg')

jobs = json.loads((ROOT / 'tools' / 'assets.json').read_text(encoding='utf-8'))
only = [a for a in sys.argv[1:] if not a.startswith('-')]
only = set(only[0].split(',')) if only else set()
want = lambda name: not only or name in only

old = json.loads(MANIFEST.read_text(encoding='utf-8')) if MANIFEST.exists() else {}
manifest = {}
OUT.mkdir(parents=True, exist_ok=True)


def save(img, name, w, fmt, alpha, since=0.0):
    h = round(img.height * w / img.width)
    ext = {'avif': 'avif', 'webp': 'webp', 'png': 'png'}.get(fmt, 'jpg')
    done = OUT / f'{name}-{w}.{ext}'
    # A file newer than its master is kept as it is: a rerun only encodes what changed.
    if since and done.exists() and done.stat().st_mtime > since and not os.environ.get('FRESH'):
        return {'w': w, 'h': h, 'file': f'img/{done.name}', 'bytes': done.stat().st_size}
    small = img if w == img.width else img.resize((w, h), Image.LANCZOS)
    if fmt == 'avif':
        f = OUT / f'{name}-{w}.avif'
        small.save(f, 'AVIF', quality=int(os.environ.get('AVIF_Q', 82)), subsampling='4:4:4', speed=4)
    elif fmt == 'webp':
        f = OUT / f'{name}-{w}.webp'
        small.save(f, 'WEBP', quality=int(os.environ.get('WEBP_Q', 90)), method=6)
    elif fmt == 'png':
        f = OUT / f'{name}-{w}.png'
        small.save(f, 'PNG', optimize=True)
    else:
        f = OUT / f'{name}-{w}.jpg'
        small.convert('RGB').save(f, 'JPEG', quality=90, optimize=True, progressive=True, subsampling=0)
    return {'w': w, 'h': h, 'file': f'img/{f.name}', 'bytes': f.stat().st_size}


for job in jobs['images']:
    name = job['name']
    if not want(name):
        if name in old:
            manifest[name] = old[name]
        continue
    src = CAPTURES / job['src']
    img = Image.open(src)
    img.load()
    alpha = img.mode in ('RGBA', 'LA') and img.getchannel('A').getextrema()[0] < 255
    img = img.convert('RGBA' if alpha else 'RGB')
    scale = job.get('scale', 1)
    if job.get('crop'):
        x, y, w, h = (round(v * scale) for v in job['crop'])
        img = img.crop((x, y, x + w, y + h))
    widths = sorted({min(w, img.width) for w in job['widths']})
    since = src.stat().st_mtime
    avif = [save(img, name, w, 'avif', alpha, since) for w in widths]
    webp = [save(img, name, w, 'webp', alpha, since) for w in widths]
    fb_w = job.get('fallback', min(widths, key=lambda w: abs(w - 1440)))
    fallback = save(img, name, min(fb_w, img.width), 'png' if alpha else 'jpg', alpha, since)
    manifest[name] = {'w': img.width, 'h': img.height, 'src': job['src'], 'crop': job.get('crop'), 'scale': scale,
                      'avif': avif, 'webp': webp, 'fallback': fallback, 'files': webp}
    print(f"image {name} {img.width}x{img.height}: " + ', '.join(f"{a['w']}w {a['bytes'] // 1024}/{b['bytes'] // 1024} KiB" for a, b in zip(avif, webp)) + f" (avif/webp); fallback {fallback['file']}")

for job in jobs.get('videos', []):
    name = job['name']
    if not want(name):
        if name in old:
            manifest[name] = old[name]
        continue
    frames = CAPTURES / job['frames']
    fps = job.get('fps', 60)
    n = len(list(frames.glob('f*.png')))
    hold = job.get('hold', 0) / fps
    first = Image.open(frames / 'f000.png')
    mw, mh = first.size
    variants = []
    for height in job['heights']:
        h = min(height, mh) // 2 * 2
        w = round(mw * h / mh) // 2 * 2
        for codec in ('av1', 'h264'):
            ext = 'webm' if codec == 'av1' else 'mp4'
            f = OUT / f'{name}-{h}.{ext}'
            vf = f'tpad=stop_mode=clone:stop_duration={hold:.3f},scale={w}:{h}:flags=lanczos,format=yuv420p'
            if codec == 'av1':
                enc = ['-c:v', 'libsvtav1', '-crf', str(job.get('crf_av1', 24)), '-preset', '5', '-svtav1-params', 'tune=0']
            else:
                enc = ['-c:v', 'libx264', '-profile:v', 'high', '-level:v', '5.2' if h > 1600 else '5.1', '-crf', str(job.get('crf_h264', 16)), '-preset', 'slow', '-tune', 'animation', '-movflags', '+faststart']
            cmd = [FFMPEG, '-y', '-loglevel', 'error', '-framerate', str(fps), '-i', str(frames / 'f%03d.png'), '-vf', vf, '-r', str(fps), *enc, '-an', str(f)]
            subprocess.run(cmd, check=True)
            secs = n / fps + hold
            size = f.stat().st_size
            variants.append({'codec': codec, 'w': w, 'h': h, 'file': f'img/{f.name}', 'bytes': size, 'fps': fps,
                             'kbps': round(size * 8 / secs / 1000)})
            print(f'video {name} {codec} {w}x{h}@{fps} {n} frames {secs:.2f} s {size // 1024} KiB {round(size * 8 / secs / 1000)} kb/s')
    manifest[name] = {'w': mw, 'h': mh, 'fps': fps, 'frames': n, 'variants': variants}

if 'og' in old:
    manifest['og'] = old['og']
MANIFEST.write_text(json.dumps(manifest, indent=1) + '\n', encoding='utf-8', newline='\n')

keep = set()
for entry in manifest.values():
    for key in ('avif', 'webp', 'files', 'variants'):
        for f in entry.get(key, []) or []:
            keep.add(Path(f['file']).name)
    if entry.get('fallback'):
        keep.add(Path(entry['fallback']['file']).name)
gone = [f for f in OUT.iterdir() if f.is_file() and f.name not in keep]
for f in gone:
    f.unlink()
print(f'{len(keep)} files in docs/img; removed {len(gone)} no entry names')
