"""Optional end-to-end smoke test of site/index.html in a headless browser (needs `playwright install chromium`).
Run: python tests/browser_smoke.py [outdir]"""
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = (ROOT / "site" / "index.html").as_uri()
OUT = sys.argv[1] if len(sys.argv) > 1 else None

with sync_playwright() as p:
    b = p.chromium.launch()
    for scheme, vp in (("light", {"width": 1200, "height": 900}), ("dark", {"width": 390, "height": 844})):
        ctx = b.new_context(viewport=vp, color_scheme=scheme, accept_downloads=True)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(URL)
        assert pg.locator("#chips .chip").count() >= 18
        pg.click("#exampleBtn")
        assert pg.locator("#items li").count() == 7
        assert "$" in pg.text_content("#totPlanned")
        # edit: add a doorman and override planned amount
        pg.locator("#chips .chip", has_text="doorman").click()
        assert pg.locator("#items li").count() == 8
        last = pg.locator("#items li").last
        last.locator("input[type=number]").last.fill("80")
        pg.wait_for_timeout(400)
        assert "Planned: $80" in last.text_content()
        # URL state round-trip in a fresh page
        url = pg.url
        assert "#s=" in url
        pg2 = ctx.new_page()
        pg2.goto(url)
        assert pg2.locator("#items li").count() == 8
        assert pg2.text_content("#totPlanned") == pg.text_content("#totPlanned")
        # USPS cap text
        assert "$20" in pg.locator("#items li").first.text_content()
        # CSV download
        with pg.expect_download() as dl:
            pg.click("#csvBtn")
        csv = pathlib.Path(dl.value.path()).read_text(encoding="utf-8-sig")
        assert csv.startswith("Recipient,") and "Total," in csv
        if OUT:
            os.makedirs(OUT, exist_ok=True)
            pg.screenshot(path=os.path.join(OUT, f"{scheme}.png"), full_page=False)
            pg.emulate_media(media="print")
            pg.screenshot(path=os.path.join(OUT, f"{scheme}-print.png"), full_page=True)
        assert not errors, errors
        ctx.close()
    b.close()
print("browser smoke OK")
