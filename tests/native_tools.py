# Run and Source spaces driven in the browser against real processes and a real Git repository.
import json, mimetypes, os, pathlib, subprocess, tempfile
from bridge import bridge, INIT
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
TMP = pathlib.Path(tempfile.mkdtemp()); PROJ = TMP / 'proj'; PROJ.mkdir()
os.environ.update(GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t')
(PROJ / 'package.json').write_text(json.dumps({'scripts': {'hello': "node -e \"console.log('hello from node'); process.exit(2)\"",
    'serve': "node -e \"require('http').createServer((q,s)=>s.end('alive')).listen(47123,()=>console.log('listening'))\""}}))
SHOTS = pathlib.Path(os.environ.get('SHOTS', TMP / 'shots')); SHOTS.mkdir(parents=True, exist_ok=True)
invoke = bridge(TMP, PROJ)

def serve(r):
    f = ROOT / (r.request.url.split('app/')[1] or 'index.html')
    r.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'text/plain') if f.is_file() else r.fulfill(status=404)

def alive():
    return subprocess.run(['curl', '-s', '--noproxy', '*', '-m', '1', 'http://127.0.0.1:47123'], capture_output=True, text=True).stdout == 'alive'

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME'))
    g = b.new_page(service_workers='block', viewport={'width': 1280, 'height': 800}); errs = []
    g.on('pageerror', lambda e: errs.append(str(e))); g.expose_function('rust', invoke); g.add_init_script(INIT); g.route('http://app/**', serve)
    wait = lambda ms=700: g.wait_for_timeout(ms)
    def ok(cond, name):
        assert cond, (name, errs); print('PASS', name)
    g.goto('http://app/'); g.wait_for_selector('.monaco-editor', state='attached'); wait()
    g.keyboard.press('Alt+5'); ok('Open a folder' in g.inner_text('.run'), 'Run asks for a folder first')
    g.click('.run .act:has-text("Open folder")'); wait(); g.keyboard.press('Alt+5'); wait()
    ok(g.locator('.chip:has-text("npm run hello")').count() == 1, 'package.json scripts detected')
    g.click('.chip:has-text("npm run hello")'); g.press('#run-command', 'Enter'); g.wait_for_selector('.chip:has-text("exit 2")', timeout=20000)
    ok('hello from node' in g.inner_text('.run .output'), 'real output and exit code')
    g.fill('#run-command', 'npm run serve'); g.click('.run .act.primary'); g.wait_for_function("document.querySelector('.run .output').textContent.includes('listening')", timeout=20000)
    ok(alive(), 'dev server is really listening')
    g.screenshot(path=str(SHOTS / 'run.png'))
    g.click('.run .act:has-text("Stop")'); wait(1500)
    ok(not alive(), 'Stop ends the server and its child processes')

    g.keyboard.press('Alt+6'); wait()
    g.click('.source .act:has-text("Initialize")'); wait()
    ok((PROJ / '.git').is_dir() and 'package.json' in g.inner_text('.source'), 'init lists the new file')
    g.click('.change .act:has-text("Stage")'); wait(); g.fill('#commit-message', 'first commit'); g.click('.source .act.primary'); wait()
    ok('first commit' in g.inner_text('.history'), 'stage and commit')
    (PROJ / 'package.json').write_text('{}\n'); g.click('.source .act:has-text("Refresh")'); wait(); g.click('.change .path'); wait(1200)
    ok(g.locator('.diffview .monaco-diff-editor').count() == 1 and '{}' in g.inner_text('.diffview'), 'diff editor shows the change')
    g.click('.change .act:has-text("Stage")'); wait(); ok('Staged (1)' in g.inner_text('.source'), 'staged list updates')
    g.click('.change .act:has-text("Unstage")'); wait(); ok('Staged (0)' in g.inner_text('.source'), 'unstage')
    g.click('.change .path'); wait(); g.screenshot(path=str(SHOTS / 'source.png'))
    g.set_viewport_size({'width': 390, 'height': 740}); wait()
    ok(g.evaluate('document.documentElement.scrollWidth') <= 390, 'fits a phone width')
    ok(not [e for e in errs if e != 'Canceled'], 'no page errors')
