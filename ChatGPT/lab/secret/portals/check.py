"""Exercise the generated preview. Requires Playwright for Python and Chromium."""
import os
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

PREVIEWS = Path(__file__).resolve().parents[3] / "previews"
DOCUMENT = PREVIEWS / "Team-portals.html"


def run(browser):
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: errors.append(request.url) if request.url.startswith("http") else None)
    page.set_default_timeout(4000)
    page.set_content(DOCUMENT.read_text())
    page.locator("h1").wait_for()
    page.evaluate("document.fonts.ready")

    def show(route):
        page.evaluate("route => { location.hash = route; }", route)
        page.wait_for_function(
            """route => document.querySelector('.rail a[aria-current]').hash === '#' + route.split('/')[0]
              && (!document.querySelector('.tabs') ||
                document.querySelector('.tabs a[aria-current]').hash === '#' + route.split('/').slice(0,2).join('/'))""",
            arg=route,
        )
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), route
        assert page.locator("main h1").count() == 1
        assert "undefined" not in page.locator("main").inner_text()

    def capture(name):
        page.mouse.move(0, 0)
        page.screenshot(path=PREVIEWS / (name + ".png"), full_page=True, animations="disabled")

    portals = page.locator(".rail a").evaluate_all("items=>items.map(a=>a.hash.slice(1))")
    assert len(portals) == 13
    for width in [320, 390, 768, 1280, 1440]:
        page.set_viewport_size({"width": width, "height": 900})
        for portal in portals:
            show(portal)
            if width == 390 and portal == "pe":
                capture("Portal-mobile")
            if width == 1440 and portal in ["pe", "directory", "operations", "private-credit"]:
                capture("Portal-" + portal)
            routes = page.locator(".tabs a").evaluate_all("items=>items.map(a=>a.hash.slice(1))")
            for route in routes[1:]:
                show(route)
        print("Passed all portals and tabs at", width, "px")

    show("pe")
    page.get_by_text("Show table", exact=True).click()
    assert page.locator(".split table tbody tr").count() == 3
    page.get_by_text("Show chart", exact=True).click()
    page.get_by_text("Finance handoff", exact=True).click()
    page.get_by_text("Effect on the CFO book").wait_for()
    assert "$65.8M" in page.locator("main").inner_text()
    page.get_by_text("Open CFO book").click()
    page.get_by_role("heading", name="CFO book", exact=True).wait_for()
    assert "$37.0M" in page.locator(".figures").inner_text()
    page.select_option("#scenario", "approved")
    assert "$65.8M" in page.locator(".figures").inner_text()
    assert page.locator("main section").last.locator("tbody tr").count() == 4
    capture("Portal-CFO")
    show("cfo/positions")
    assert page.locator("main tbody tr").count() == 9
    page.get_by_text("Juniper Field Services", exact=True).click()
    page.get_by_text("Trace this mark").wait_for()
    page.get_by_text("Dataverse sample · PE-102", exact=True).click()
    page.get_by_role("heading", name="Dataverse sample", exact=True).wait_for()
    assert page.locator("tbody").first.locator("tr").count() == 1
    page.select_option("#scenario", "returned")
    show("cfo/positions")
    assert page.locator("main tbody tr").count() == 6
    assert "$37.0M" in page.locator(".figures").inner_text()
    show("operations")
    assert page.locator("main tbody tr").count() == 4
    page.get_by_text("LB-1042", exact=True).click()
    page.get_by_text("All trade breaks").wait_for()
    assert "Quantity mismatch" in page.locator("main").inner_text()
    page.set_viewport_size({"width": 390, "height": 850})
    page.get_by_label("Open navigation").click()
    page.locator('.rail a[href="#private-credit"]').click()
    page.get_by_text("Review finding", exact=True).click()
    page.get_by_role("heading", name="Evidence").wait_for()
    assert "4.20x" in page.locator("main").inner_text()
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        executable = os.getenv("PW_CHROMIUM_PATH") or shutil.which("chromium")
        with pw.chromium.launch(executable_path=executable) as chromium:
            run(chromium)
