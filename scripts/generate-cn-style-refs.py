#!/usr/bin/env python3
"""Generate a Chinese mobile screen and a Chinese web page for each cn-* style.

Each style's DESIGN.md is the art direction. The prompt names the exact
palette, the typography, the brand-invented copy, and the look to avoid, so
every style reads as a different product. Output goes to
public/community/brand-references/<slug>-cn-mobile.png and
<slug>-cn-web.avif (the API returns PNG; it is converted to AVIF at crf 16).

Usage: python3 scripts/generate-cn-style-refs.py [--only slug1,slug2]
"""

import base64
import json
import os
import subprocess
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESIGN_DIR = ROOT / "public/community/design-md"
OUT = ROOT / "public/community/brand-references"
LOG = Path("/tmp/cn-style-refs.log")
KEY = Path.home().joinpath(".config/voo/openai.key").read_text().strip()
MODEL = os.environ.get("GPT_IMAGE_MODEL", "gpt-image-2.5-flare")
QUALITY = os.environ.get("GPT_IMAGE_QUALITY", "medium")
WORKERS = int(os.environ.get("GPT_IMAGE_WORKERS", "4"))
ATTEMPTS = 3

# Same spec-to-prompt rule the editor uses: name the spec's own tokens, and
# state what must not appear, so the model cannot drift toward a generic look.
SHARED_RULES = """
Write every piece of interface copy in Simplified Chinese, short and natural,
the way a Chinese app or campaign page actually reads. Spell Chinese correctly.
Keep every Chinese text at least 11pt equivalent. Use vector shapes, never
copied photos, logos, mascots or IP characters from any real brand.
No watermark, no device frame, no hands, no people's faces.
"""


def read_frontmatter(md):
    match = re.match(r"^---\n(.*?)\n---", md, re.S)
    return match.group(1) if match else ""


def read_section(md, title):
    match = re.search(rf"^## {re.escape(title)}\n(.*?)(?=^## |\Z)", md, re.S | re.M)
    return match.group(1).strip() if match else ""


def parse_colors(frontmatter):
    colors = []
    inside = False
    for line in frontmatter.splitlines():
        if line.startswith("colors:"):
            inside = True
            continue
        if inside and line and not line.startswith(" "):
            break
        if inside:
            m = re.match(r'\s+([\w-]+):\s*"(#[0-9A-Fa-f]{6})"', line)
            if m:
                colors.append(f"{m.group(1)} {m.group(2)}")
    return colors


def read_content(md):
    """Fixed copy from the frontmatter `content:` block, so a style never drifts."""
    fm = read_frontmatter(md)
    match = re.search(r"^content:\n((?:  .*\n?)*)", fm, re.M)
    if not match:
        return "none"
    pairs = []
    for line in match.group(1).splitlines():
        m = re.match(r'\s+([\w-]+):\s*"(.*)"', line)
        if m:
            pairs.append(f"{m.group(1)}={m.group(2)}")
    return "; ".join(pairs) or "none"


def build_prompts(slug, md):
    fm = read_frontmatter(md)
    desc = re.search(r'description:\s*"?([^\n"]+)"?', fm)
    summary = desc.group(1).strip() if desc else slug
    palette = ", ".join(parse_colors(fm))
    fonts = read_section(md, "配色 token")
    mood = read_section(md, "赞点")
    highlight = read_section(md, "亮点")
    avoid = read_section(md, "禁忌")
    content = read_content(md)
    base = f"""Style: {summary}.
Fixed content, use exactly this and nothing else: {content}
Palette, use only these exact values: {palette}.
Signature details to show: {mood}
Extra details: {highlight}
Do not do any of this: {avoid}
{SHARED_RULES}"""
    mobile = (
        "One 16:9 picture of exactly three iPhones side by side on a clean neutral backdrop, "
        "small even gaps, no shadows under the phones. Each phone shows a different Chinese app screen in this style: "
        "a home or activity page with a big headline, a product or detail page, and a campaign or reward screen. "
        + base
    )
    web = (
        "One 16:9 desktop screenshot of a Chinese campaign or brand website in this style. "
        "Full-bleed page, no browser chrome. Top navigation with Chinese links, a bold hero banner with a short "
        "Chinese headline, a row of feature cards, and a footer. "
        + base
    )
    return mobile, web


def fetch(prompt, target):
    if target.exists() and target.stat().st_size > 10_000:
        return "skip", target.name, 0
    payload = json.dumps(
        {
            "model": MODEL,
            "prompt": prompt,
            "n": 1,
            "size": "1536x864",
            "quality": QUALITY,
            "output_format": "png",
        }
    ).encode()
    last = ""
    for attempt in range(ATTEMPTS):
        try:
            request = urllib.request.Request(
                "https://api.openai.com/v1/images/generations",
                data=payload,
                headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
            )
            with urllib.request.urlopen(request, timeout=300) as response:
                data = json.load(response)
            raw = base64.b64decode(data["data"][0]["b64_json"])
            if len(raw) < 10_000:
                raise ValueError("image too small: %d" % len(raw))
            tmp = target.with_suffix(".part")
            tmp.write_bytes(raw)
            tmp.replace(target)
            avif = target.with_suffix(".avif")
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(target),
                 "-c:v", "libaom-av1", "-crf", "16", "-still-picture", "1", "-cpu-used", "4", str(avif)],
                check=True,
            )
            target.unlink()
            return "ok", avif.name, avif.stat().st_size
        except Exception as error:  # noqa: BLE001
            last = "%s: %s" % (type(error).__name__, str(error)[:160])
            time.sleep(2 + attempt * 4)
    return "fail", target.name, last


def main():
    only = None
    if "--only" in sys.argv:
        only = set(sys.argv[sys.argv.index("--only") + 1].split(","))
    slugs = sorted(p.name for p in DESIGN_DIR.iterdir() if p.is_dir() and p.name.startswith("cn-"))
    if only:
        slugs = [s for s in slugs if s in only]
    jobs = []
    for slug in slugs:
        md = (DESIGN_DIR / slug / "DESIGN.md").read_text(encoding="utf-8")
        mobile, web = build_prompts(slug, md)
        jobs.append((mobile, OUT / f"{slug}-cn-mobile.png"))
        jobs.append((web, OUT / f"{slug}-cn-web.png"))
    OUT.mkdir(parents=True, exist_ok=True)
    counts = {"ok": 0, "skip": 0, "fail": 0}
    with LOG.open("a") as log, ThreadPoolExecutor(max_workers=WORKERS) as pool:
        log.write(f"=== run {time.strftime('%Y-%m-%d %H:%M:%S')}: {len(jobs)} jobs ===\n")
        futures = [pool.submit(fetch, prompt, target) for prompt, target in jobs]
        for future in as_completed(futures):
            status, name, detail = future.result()
            counts[status] += 1
            line = f"{status.upper()} {name} {detail}"
            print(line, flush=True)
            log.write(line + "\n")
            log.flush()
    print("summary", json.dumps(counts), flush=True)
    return 0 if counts["fail"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
