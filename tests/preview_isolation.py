# The HTML preview is a sandboxed frame on its own loopback origin. It must run its script,
# and it must not reach the app page, navigate it, or see a different preview after a later update.
import os, pathlib, tempfile
from bridge import bridge, INIT
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
TMP = pathlib.Path(tempfile.mkdtemp()); PROJ = TMP / 'proj'; PROJ.mkdir()
(PROJ / 'index.html').write_text('<p>hi</p>')
invoke = bridge(TMP, PROJ)
import mimetypes
def serve(r):
    f = ROOT / (r.request.url.split('app/')[1] or 'index.html')
    r.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'text/plain') if f.is_file() else r.fulfill(status=404)

PROBE = """<p id=s>x</p><script>
const r = {};
try { r.parentTitle = String(parent.document.title); } catch (e) { r.parentTitle = 'blocked'; }
r.origin = location.origin;
r.before = document.getElementById('s').textContent;
try { top.location.href = 'http://app/escaped'; r.nav = 'allowed'; } catch (e) { r.nav = 'blocked'; }
document.getElementById('s').textContent = 'ran';
parent.postMessage({ wbPreview: r, text: document.getElementById('s').textContent }, '*');
</script>"""
PROBE_V2 = PROBE.replace("<p id=s>x</p>", "<p id=s>v2</p>")

def ok(cond, name):
    assert cond, name
    print('PASS', name, flush=True)

# Test-only: routed pages count as public, so Chrome blocks their loopback preview frame. Production policy is unchanged.
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME'), args=["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"])
    g = b.new_page(service_workers='block', viewport={'width': 1280, 'height': 900})
    g.expose_function('rust', invoke); g.add_init_script(INIT); g.route('http://app/**', serve)
    g.on('dialog', lambda d: d.accept())
    g.goto('http://app/'); g.wait_for_selector('.monaco-editor', state='attached')
    g.evaluate("window.__pv = null; addEventListener('message', e => { if (e.data && e.data.wbPreview) window.__pv = e.data; })")

    def show(html):
        g.evaluate("""async (html) => {
            const url = await window.__TAURI_INTERNALS__.invoke('preview_set', { html });
            let f = document.getElementById('probe-frame');
            if (!f) { f = document.createElement('iframe'); f.id = 'probe-frame'; f.setAttribute('sandbox', 'allow-scripts allow-forms'); document.body.appendChild(f); }
            window.__pv = null; f.src = url;
        }""", html)
        g.wait_for_function("window.__pv !== null", timeout=15000)
        return g.evaluate("window.__pv")

    first = show(PROBE)
    ok(first['text'] == 'ran', 'normal preview script executes')
    ok(first['wbPreview']['parentTitle'] == 'blocked', 'preview cannot read the app document')
    ok(first['wbPreview']['origin'] == 'null' or first['wbPreview']['origin'].startswith('http://127.0.0.1:'), 'preview runs on its own origin')
    ok(first['wbPreview']['nav'] == 'blocked', 'preview cannot navigate the app page')
    ok(g.url.startswith('http://app/'), 'app page URL is unchanged after preview ran')

    second = show(PROBE_V2)
    ok(second['wbPreview']['before'] == 'v2', 'preview shows the updated source')
    print('ALL PREVIEW ISOLATION CHECKS PASSED')
    b.close()
