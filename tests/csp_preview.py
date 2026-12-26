"""Does a sandboxed srcdoc preview run scripts under the desktop CSP? (Chromium, not WebView2.)"""
import json, pathlib
from playwright.sync_api import sync_playwright
csp = json.loads(pathlib.Path("src-tauri/tauri.conf.json").read_text())["app"]["security"]["csp"]
def runs(policy):
    html = f"""<meta http-equiv="Content-Security-Policy" content="{policy}">
<iframe sandbox="allow-scripts" srcdoc="<script>parent.postMessage(1,'*')</script>"></iframe>"""
    page = browser.new_page()
    page.add_init_script("addEventListener('message', () => window.ran = true)")
    page.route("http://wb.test/", lambda r: r.fulfill(body=html, content_type="text/html"))
    page.goto("http://wb.test/"); page.wait_for_timeout(500)
    return bool(page.evaluate("window.ran"))
with sync_playwright() as p:
    browser = p.chromium.launch()
    assert runs(csp), "preview scripts blocked"
    assert not runs(csp.replace("script-src 'self'", "script-src 'self' 'nonce-x'")), "control failed"
    print("PASS preview scripts run; a Tauri-style nonce would block them")
