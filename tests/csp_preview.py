"""CSP isolation for the HTML preview (Chromium stand-in; WebView2 is checked by the Windows build).

Checks: the app's policy keeps blocking inline scripts, the preview's own policy allows them,
and the app's frame-src admits only the loopback preview origin.
"""
import json, pathlib, re
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
app_csp = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text())["app"]["security"]["csp"]
preview_src = (ROOT / "src-tauri/src/preview.rs").read_text()
preview_csp = re.search(r'pub const POLICY: &str = "(.*?)";', preview_src).group(1)
script_src = lambda policy: next(d for d in policy.split(";") if d.strip().startswith("script-src"))

def runs(policy):
    html = '<script>parent.postMessage(1,"*")</script>'
    page = browser.new_page()
    page.add_init_script("addEventListener('message', () => window.ran = true)")
    page.route("http://wb.test/", lambda r: r.fulfill(body=html, content_type="text/html", headers={"Content-Security-Policy": policy}))
    page.goto("http://wb.test/"); page.wait_for_timeout(500)
    ran = bool(page.evaluate("window.ran"))
    page.close()
    return ran

assert "unsafe-inline" not in script_src(app_csp), "app script-src must not allow inline scripts"
assert "http://127.0.0.1:*" in app_csp and "unsafe-inline" not in next(d for d in app_csp.split(";") if "frame-src" in d), "app frame-src must admit only the loopback preview"
with sync_playwright() as p:
    browser = p.chromium.launch()
    assert not runs(app_csp), "app inline script must be blocked"
    assert runs(preview_csp), "preview document must run its own inline script"
    print("PASS app policy blocks inline scripts; preview policy runs them")
