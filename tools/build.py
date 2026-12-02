#!/usr/bin/env python3
"""Build Wiggle Room from the files in src/.

    python3 tools/build.py          builds website/index.html and wiggle-room-storybook.html
    python3 tools/build.py --site   builds website/index.html only (no npm install needed)

website/index.html loads three.js, GSAP, Lenis and the fonts from public CDNs and its pictures
from website/assets/. wiggle-room-storybook.html carries everything inside it and works offline;
building it needs `npm install` once (for esbuild and the libraries).
"""
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC, SITE, FONTS, NM = ROOT / 'src', ROOT / 'website', ROOT / 'fonts', ROOT / 'node_modules'
SINGLE = ROOT / 'wiggle-room-storybook.html'
THREE, GSAP, LENIS = '0.180.0', '3.13.0', '1.3.11'  # keep in step with package.json
FONT_LINKS = """<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&family=DM+Sans:wght@400..700&display=swap">"""

HEAD = """<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wiggle Room: low-stakes, zero-judgment movement classes</title>
<meta name="description" content="Low-stakes, zero-judgment movement classes led by your favorite creators. Join the waitlist.">
<meta name="theme-color" content="#2b58d1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%232b58d1'/%3E%3Cpath d='M32 51s-17-10.4-17-23.1a9.8 9.8 0 0 1 17-6.1 9.8 9.8 0 0 1 17 6.1C49 40.6 32 51 32 51z' fill='%23f6a7c6'/%3E%3C/svg%3E">"""

MIME = {'.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4'}
ASSET_REF = re.compile(r'\b(src|srcset)="(assets/[^"]+)"')


def read(p):
    return Path(p).read_text(encoding='utf-8')


def b64(p):
    return base64.b64encode(Path(p).read_bytes()).decode()


def data_uri(rel):
    p = SITE / rel
    return f"data:{MIME[p.suffix.lower()]};base64,{b64(p)}"


def page_images(body, source, embed):
    missing = sorted({path for _, path in ASSET_REF.findall(body) if not (SITE / path).is_file()})
    if missing:
        sys.exit(f'Images referenced in {source} are missing from website/: {missing}')
    if embed:
        return ASSET_REF.sub(lambda match: f'{match[1]}="{data_uri(match[2])}"', body)
    return body


def logo_path():
    svg = read(SRC / 'logo.svg')
    return re.sub(r'\s+', ' ', re.search(r' d="([^"]+)"', svg).group(1)).replace(', ', ',')


def sources():
    body = read(SRC / 'body.html').replace('__LOGO_PATH__', logo_path())
    js = read(SRC / 'app.js').replace('__WORDS__', read(SRC / 'words.json'))
    css = read(SRC / 'style.css')
    return body, css, js


def waitlist_script():
    return f'<script type="module">\n{read(SRC / "firebase.js")}\n{read(SRC / "waitlist.js")}\n</script>'


def build_site(body, css, js, embed_images):
    body = page_images(body, 'src/body.html', embed_images)
    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
{HEAD}
{FONT_LINKS}
<style>
{css}
</style>
<script type="importmap">{{"imports":{{"three":"https://cdn.jsdelivr.net/npm/three@{THREE}/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@{THREE}/examples/jsm/"}}}}</script>
<script src="https://cdn.jsdelivr.net/npm/gsap@{GSAP}/dist/gsap.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@{GSAP}/dist/ScrollTrigger.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/lenis@{LENIS}/dist/lenis.min.js"></script>
</head>
<body>
{body}
<script type="module">
{js}
</script>
{waitlist_script()}
</body>
</html>
"""
    out = SITE / 'index.html'
    out.write_text(page, encoding='utf-8')
    print(f'wrote {out.relative_to(ROOT)} ({len(page) // 1024} KB)')


def build_single(body, css, js):
    esbuild = NM / '.bin' / ('esbuild.cmd' if os.name == 'nt' else 'esbuild')
    if not esbuild.exists():
        sys.exit('The single-file build needs the libraries: run "npm install" first (or use --site).')
    # bundle three.js and the app into one script (the temp folder sits inside the project so node_modules resolves)
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        entry, bundle = Path(tmp) / 'entry.js', Path(tmp) / 'bundle.js'
        entry.write_text(js, encoding='utf-8')
        subprocess.run([str(esbuild), str(entry), '--bundle', '--format=iife', '--minify', '--target=es2020',
                        f'--outfile={bundle}', '--log-level=warning', '--legal-comments=none'], check=True)
        app = read(bundle)
    safe = lambda code: re.sub(r'</(script)', r'<\\/\1', code, flags=re.I)
    libs = ''.join(f"<script>{safe(read(NM / p))}</script>\n"
                   for p in ('gsap/dist/gsap.min.js', 'gsap/dist/ScrollTrigger.min.js', 'lenis/dist/lenis.min.js'))
    fonts = (f"@font-face{{font-family:'DM Serif Display';src:url(data:font/woff2;base64,{b64(FONTS / 'dm-serif-display-latin-400-normal.woff2')}) format('woff2');font-style:normal;font-weight:400;font-display:swap}}\n"
             f"@font-face{{font-family:'DM Serif Display';src:url(data:font/woff2;base64,{b64(FONTS / 'dm-serif-display-latin-400-italic.woff2')}) format('woff2');font-style:italic;font-weight:400;font-display:swap}}\n"
             f"@font-face{{font-family:'DM Sans';src:url(data:font/woff2;base64,{b64(FONTS / 'dm-sans-latin-wght-normal.woff2')}) format('woff2');font-weight:100 1000;font-display:swap}}")
    # pictures: img src -> filled in at startup from one embedded table; <source srcset> stills are inlined directly
    used = sorted(set(re.findall(r'\ssrc="(assets/[^"]+)"', body)))
    assets = {p: data_uri(p) for p in used}
    body = re.sub(r'(<(?:img|video)\b[^>]*?)\ssrc="(assets/[^"]+)"', r'\1 data-src="\2"', body)
    body = re.sub(r'\ssrcset="(assets/[^"]+)"', lambda m: f' srcset="{data_uri(m.group(1))}"', body)
    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
{HEAD}
<style>
{fonts}
{css}
</style>
</head>
<body>
{body}
<script id="wr-assets">window.__ASSETS={json.dumps(assets)};</script>
{libs}<script>{safe(app)}</script>
{waitlist_script()}
</body>
</html>
"""
    SINGLE.write_text(page, encoding='utf-8')
    print(f'wrote {SINGLE.name} ({len(page) / 1048576:.1f} MB, {len(used)} pictures embedded)')


if __name__ == '__main__':
    body, css, js = sources()
    embed_images = '--embed-images' in sys.argv
    build_site(body, css, js, embed_images)
    if '--site' not in sys.argv:
        build_single(body, css, js)
