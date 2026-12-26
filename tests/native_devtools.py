# Debugger (real Node inspector), Python language server (real Pyright) and advanced Git (real repo and remote).
import json, mimetypes, os, pathlib, subprocess, tempfile
from bridge import bridge, INIT
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
TMP = pathlib.Path(tempfile.mkdtemp()); PROJ = TMP / 'proj'; PROJ.mkdir()
os.environ.update(GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t')
(PROJ / 'app.js').write_text("""function add(a, b) {
  const sum = a + b;
  return sum;
}
let total = 0;
for (let i = 0; i < 5; i++) {
  total = add(total, i);
}
console.log('total', total);
""")
(PROJ / 'main.py').write_text("def greet(name: str) -> str:\n    return 'hi ' + name\n\nvalue: int = greet('a')\ngreet('b')\n")
def sh(*a, cwd=PROJ): return subprocess.run(['git', *a], cwd=cwd, check=True, capture_output=True, text=True).stdout
SHOTS = pathlib.Path(os.environ.get('SHOTS', TMP / 'shots')); SHOTS.mkdir(parents=True, exist_ok=True)
invoke = bridge(TMP, PROJ)
def serve(r):
    f = ROOT / (r.request.url.split('app/')[1] or 'index.html')
    r.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'text/plain') if f.is_file() else r.fulfill(status=404)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME'))
    g = b.new_page(service_workers='block', viewport={'width': 1280, 'height': 900}); errs = []
    g.on('pageerror', lambda e: errs.append(str(e))); g.on('dialog', lambda d: d.accept())
    g.expose_function('rust', invoke); g.add_init_script(INIT); g.route('http://app/**', serve)
    wait = lambda ms=800: g.wait_for_timeout(ms)
    def ok(cond, name):
        assert cond, (name, errs); print('PASS', name, flush=True)
    def cmd(n): g.keyboard.press('Control+k'); g.fill('#command-search', n); g.keyboard.press('Enter'); wait()
    def until(js): g.wait_for_function(js, timeout=30000)
    g.goto('http://app/'); g.wait_for_selector('.monaco-editor', state='attached'); wait()
    g.keyboard.press('Alt+2'); g.keyboard.press('Control+b'); g.click('#sidebar-open-folder'); wait()
    g.click('.tree-file:has-text("app.js")'); wait()

    # Breakpoint from the editor margin with F9, then a condition.
    g.locator('.view-line:has-text("return sum")').click(); g.keyboard.press('F9'); wait()
    ok(g.locator('.bp-glyph').count() == 1, 'F9 sets a breakpoint in the editor')
    g.keyboard.press('Alt+7'); wait()
    g.fill('input[aria-label="Condition for app.js line 3"]', 'b === 3'); g.keyboard.press('Tab'); wait()
    g.click('.debug .act.primary'); until("document.querySelector('.debug .note').textContent.startsWith('Paused')"); wait()
    ok('app.js:3' in g.inner_text('.debug .note'), 'conditional breakpoint pauses')
    text = g.inner_text('.debugger'); ok('b: 3' in text and 'sum: 6' in text, 'variables show real values')
    ok('add app.js:3' in ' '.join(text.split()) and '(top level)' in text, 'call stack')
    g.fill('#debug-watch', 'a * 10'); g.press('#debug-watch', 'Enter'); wait(); ok('a * 10 = 30' in g.inner_text('.debugger'), 'watch expression')
    g.fill('#debug-eval', 'sum + 1'); g.press('#debug-eval', 'Enter'); wait(); ok('> sum + 1\n7' in g.inner_text('.console'), 'debug console evaluates')
    g.screenshot(path=str(SHOTS / 'debug.png'))
    g.click('.debug .act:has-text("Step out")'); wait(1000); ok('app.js:7' in g.inner_text('.debug .note') or 'app.js:6' in g.inner_text('.debug .note'), 'step out')
    g.click('.debug .act:has-text("Step over")'); wait(1000); ok('Paused' in g.inner_text('.debug .note'), 'step over')
    g.click('.debug .change .act:has-text("Remove") >> nth=-1'); wait()
    g.click('.debug .act:has-text("Continue")'); until("document.querySelector('.debug .note').textContent.includes('exited')")
    ok('total 10' in g.inner_text('.console') and 'code 0' in g.inner_text('.debug .note'), 'continue runs to completion')
    g.click('.line:has-text("total = add") .num'); wait(); g.click('.debug .act.primary'); until("document.querySelector('.debug .note').textContent.startsWith('Paused')")
    g.click('.debug .act:has-text("Step into")'); wait(1000); ok('app.js:2' in g.inner_text('.debug .note'), 'step into')
    g.click('.debug .act:has-text("Stop")'); wait(1000); ok(g.locator('.debug .act.primary').is_enabled(), 'stop ends the session')

    # Python language server
    g.keyboard.press('Alt+2'); g.click('.tree-file:has-text("main.py")'); wait()
    cmd('start python language server')
    try: until("window.wbLsp === 'ready'")
    except Exception:
        print('LSP last notice:', g.evaluate("window.wbLspLast"), flush=True)
        print('LSP status:', g.evaluate("window.WBLsp ? WBLsp.status() : null"), flush=True)
        print('LSP server error:', g.evaluate("window.wbLspServerError"), flush=True)
        print('LSP server log:', g.evaluate("window.wbLspServerLog"), flush=True)
        raise
    until("monaco.editor.getModelMarkers({owner:'lsp-python'}).length > 0")
    ok(any('str' in m for m in g.evaluate("monaco.editor.getModelMarkers({owner:'lsp-python'}).map(m=>m.message)")), 'Pyright reports the type error')
    g.locator('.view-line:has-text("greet(\'b\')")').click(); g.keyboard.press('Home'); g.keyboard.press('ArrowRight')
    g.keyboard.press('F12'); wait(1500); ok(g.evaluate('wbEditor.getPosition().lineNumber') == 1, 'go to definition')
    g.keyboard.press('Control+k'); g.keyboard.press('Escape'); g.evaluate("wbEditor.focus(); wbEditor.setPosition({lineNumber:5,column:2})")
    g.evaluate("wbEditor.trigger('t','editor.action.showHover',{})"); until("[...document.querySelectorAll('.monaco-hover')].some(h=>h.textContent.includes('name: str'))"); ok(True, 'hover shows the signature')
    g.keyboard.press('Escape'); g.keyboard.press('F2'); wait(); g.keyboard.press('Control+a'); g.keyboard.type('welcome'); g.keyboard.press('Enter'); wait(1500)
    ok(g.evaluate('wbEditor.getValue()').count('welcome') == 3, 'rename symbol updates all uses')
    g.evaluate("wbEditor.focus(); wbEditor.setPosition({lineNumber:6,column:1})"); g.keyboard.press('Control+End'); g.keyboard.type('welco'); g.keyboard.press('Control+Space'); wait(2000)
    ok('welcome' in g.inner_text('.suggest-widget'), 'completion comes from the server'); g.keyboard.press('Escape'); g.screenshot(path=str(SHOTS / 'python.png'))
    cmd('stop python language server'); ok(g.evaluate("monaco.editor.getModelMarkers({owner:'lsp-python'}).length") == 0, 'stopping clears diagnostics')

    # Advanced Git, with a local bare repository as the remote
    (PROJ / 'f.txt').write_text('base\n'); sh('init', '-q', '-b', 'main'); sh('add', '.'); sh('commit', '-qm', 'base')
    sh('init', '-q', '--bare', str(TMP / 'remote.git'), cwd=TMP); sh('remote', 'add', 'origin', str(TMP / 'remote.git'))
    g.keyboard.press('Alt+6'); wait(1200)
    def act(label): g.click(f'.source .act:text-is("{label}")'); wait(1200)
    act('Push'); ok('base' in sh('log', '--oneline', 'main', cwd=TMP / 'remote.git'), 'push sets upstream and uploads')
    g.fill('#branch-name', 'feature'); act('Create branch'); ok(sh('branch', '--show-current').strip() == 'feature', 'create and switch branch')
    (PROJ / 'f.txt').write_text('feature\n'); sh('commit', '-qam', 'feature change')
    g.click('.branch:has-text("main") .act:text-is("Switch")'); wait(1200); ok(sh('branch', '--show-current').strip() == 'main', 'switch branch')
    (PROJ / 'f.txt').write_text('main\n'); sh('commit', '-qam', 'main change'); act('Refresh')
    g.click('.branch:has-text("feature") .act:text-is("Merge")'); wait(1500)
    ok('Merge conflicts (1)' in g.inner_text('.source'), 'merge conflict is detected'); g.screenshot(path=str(SHOTS / 'conflict.png'))
    act('Keep theirs'); ok((PROJ / 'f.txt').read_text() == 'feature\n', 'resolve with their version')
    g.fill('#commit-message', 'merge feature'); act('Commit'); ok('merge feature' in sh('log', '-1', '--format=%s'), 'commit the merge')
    g.click('.branch:has-text("feature") .act:text-is("Delete")'); wait(1200); ok('feature' not in sh('branch'), 'delete merged branch')
    (PROJ / 'f.txt').write_text('wip\n'); act('Refresh'); act('Stash'); ok((PROJ / 'f.txt').read_text() == 'feature\n', 'stash')
    g.click('.source .act:has-text("Pop stash")'); wait(1200); ok((PROJ / 'f.txt').read_text() == 'wip\n', 'pop stash')
    g.click('.change:has-text("f.txt") .act:text-is("Blame")'); wait(); ok('Not Committed' in g.inner_text('.diffview'), 'blame')
    g.click('.change:has-text("f.txt") .act:text-is("Restore")'); wait(1200); ok((PROJ / 'f.txt').read_text() == 'feature\n', 'restore discards after confirmation')
    g.fill('#commit-message', 'merge feature (amended)'); act('Amend'); ok('amended' in sh('log', '-1', '--format=%s'), 'amend')
    other = TMP / 'other'; sh('clone', '-q', str(TMP / 'remote.git'), str(other), cwd=TMP); sh('switch', '-q', 'main', cwd=other)
    (other / 'new.txt').write_text('n'); sh('add', '.', cwd=other); sh('commit', '-qm', 'remote work', cwd=other); sh('push', '-q', cwd=other)
    act('Fetch'); ok('remote work' in g.inner_text('.history'), 'fetch shows remote commits in the graph')
    act('Pull'); ok((PROJ / 'new.txt').exists(), 'pull merges them')

    for t in g.evaluate('WBThemes.ids'):
        cmd('Theme: ' + t); g.keyboard.press('Alt+7'); wait(400); g.screenshot(path=str(SHOTS / f'{t}-debug.png'))
        bg = g.evaluate("getComputedStyle(document.querySelector('.output.code')).backgroundColor")
        want = g.evaluate("(()=>{const h=WBThemes.get().slab;return `rgb(${[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)).join(', ')})`})()")
        ok(bg == want, f'{t} reaches the debugger')
    g.set_viewport_size({'width': 390, 'height': 740}); wait()
    ok(g.evaluate('document.documentElement.scrollWidth') <= 390, 'fits a phone width')
    ok(not [e for e in errs if 'Canceled' not in e], 'no page errors')
