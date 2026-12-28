"""store/banner.svg and banner.png from store/icon.svg, like the banners of the other apps.  python store/draw.py"""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright
R = Path(__file__).resolve().parent; K = 1.5
icon = re.sub(r"^<svg[^>]*>|</svg>\s*$", "", (R / "icon.svg").read_text(encoding="utf-8").strip())
s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 876 492" width="876" height="492"><rect width="876" height="492" fill="#DCE8F2"/><ellipse cx="438" cy="436" rx="118" ry="10" fill="#0B3040" fill-opacity="0.14"/><g transform="translate({438 - 128 * K} {390 - 224 * K}) scale({K})">{icon}</g></svg>'
(R / "banner.svg").write_text(s, encoding="utf-8")
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); g = b.new_page(viewport={"width": 876, "height": 492}); g.set_content("<style>*{margin:0}svg{display:block}</style>" + s); g.screenshot(path=str(R / "banner.png")); b.close()
