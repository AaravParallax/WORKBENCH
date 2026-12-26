# Browser UI -> native.js -> real workspace.rs -> real disk (only the Tauri IPC layer is replaced), plus theme checks.
# Run: python tests/native_themes.py   (needs rustc, playwright, a Chromium; set CHROME to use a specific one)
import json, mimetypes, os, pathlib, tempfile
from bridge import bridge, INIT
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
TMP = pathlib.Path(tempfile.mkdtemp()); PROJ = TMP / 'proj'; (PROJ / 'src').mkdir(parents=True)
(PROJ / 'src/app.js').write_bytes(b'// greet\r\nconst n = 1;\r\n'); (TMP / 'secret').write_text('s')
SHOTS = pathlib.Path(os.environ.get('SHOTS', TMP / 'shots')); SHOTS.mkdir(parents=True, exist_ok=True)

invoke = bridge(TMP, PROJ)

def serve(r):
    f = ROOT / (r.request.url.split('app/')[1] or 'index.html')
    r.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'text/plain') if f.is_file() else r.fulfill(status=404)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME'))
    g = b.new_page(service_workers='block', viewport={'width': 1280, 'height': 800}); errs = []
    g.on('pageerror', lambda e: errs.append(str(e)))
    g.expose_function('rust', invoke)
    g.add_init_script(INIT)
    g.route('http://app/**', serve)
    wait = lambda: g.wait_for_timeout(500)
    def ok(cond, name):
        assert cond, (name, errs); print('PASS', name)
    def cmd(n): g.keyboard.press('Control+k'); g.fill('#command-search', n); g.keyboard.press('Enter'); wait()
    def type_end(t): g.click('.view-lines'); g.keyboard.press('Control+End'); g.keyboard.type(t); wait()
    def save(): g.keyboard.press('Control+s'); wait()
    g.goto('http://app/'); g.wait_for_selector('.monaco-editor', state='attached'); wait()
    g.keyboard.press('Alt+2'); g.keyboard.press('Control+b'); g.click('#sidebar-open-folder'); wait()
    g.click('.tree-file:has-text("src/app.js")'); wait(); type_end('x'); save()
    ok((PROJ / 'src/app.js').read_bytes() == b'// greet\r\nconst n = 1;\r\nx', 'native open and save keeps CRLF')
    (PROJ / 'src/app.js').write_text('external'); type_end('y'); g.once('dialog', lambda d: d.dismiss()); save()
    ok((PROJ / 'src/app.js').read_text() == 'external', 'external change is not overwritten when declined')
    g.once('dialog', lambda d: d.accept()); save()
    ok((PROJ / 'src/app.js').read_text().endswith('xy'), 'confirmed overwrite saves')
    g.once('dialog', lambda d: d.accept('lib/deep/new.js')); g.click('#project-new-file'); wait()
    ok((PROJ / 'lib/deep/new.js').exists(), 'new file creates folders on disk')
    g.once('dialog', lambda d: d.accept('lib/moved.js')); cmd('rename or move')
    ok((PROJ / 'lib/moved.js').exists() and not (PROJ / 'lib/deep/new.js').exists(), 'move on disk')
    type_end('after'); save(); ok((PROJ / 'lib/moved.js').read_text() == 'after', 'moved file saves to its new path')
    g.once('dialog', lambda d: d.accept('src/app.js')); cmd('rename or move')
    ok((PROJ / 'lib/moved.js').exists() and (PROJ / 'src/app.js').read_text().endswith('xy'), 'move never overwrites')
    g.once('dialog', lambda d: d.accept('../secret')); cmd('rename or move')
    ok((TMP / 'secret').read_text() == 's', 'traversal refused')
    g.once('dialog', lambda d: d.accept()); cmd('delete current project file')
    ok(not (PROJ / 'lib/moved.js').exists(), 'confirmed delete removes from disk')

    g.click('.tree-file:has-text("src/app.js")'); wait()
    colors = set()
    for t in g.evaluate('WBThemes.ids'):
        cmd('Theme: ' + t)
        ratios = g.evaluate("""()=>{const t=WBThemes.get();return [t.ink,t.muted,t.err,t.warn,...Object.values(t.syn)].map(c=>WBThemes.contrast(c,t.slab))}""")
        ok(min(ratios) >= 4.5, f'{t}: text, errors and syntax contrast >= 4.5 (min {min(ratios):.2f})')
        g.wait_for_timeout(300)
        colors.add(g.evaluate("getComputedStyle(document.querySelector('.monaco-editor-background')).backgroundColor"))
        g.screenshot(path=str(SHOTS / f'{t}-build.png'))
        g.keyboard.press('Alt+4'); wait(); g.screenshot(path=str(SHOTS / f'{t}-settings.png')); g.keyboard.press('Alt+2'); wait()
    ok(len(colors) == 5, 'editor background changes with all five themes')
    g.keyboard.press('Alt+4'); g.click('.theme-card[data-id=aurora]')
    g.fill('#theme-accent', '#ff00aa'); ok(g.evaluate("WBThemes.get().accent") == '#ff00aa', 'custom accent applies')
    g.fill('#theme-ink', '#0c2527'); ok('Text' in g.inner_text('.contrast'), 'low contrast is reported')
    g.reload(); g.wait_for_selector('.monaco-editor', state='attached'); wait()
    ok(g.evaluate("[document.body.dataset.theme, WBThemes.get().accent]") == ['aurora', '#ff00aa'], 'theme and accent persist')
    g.keyboard.press('Alt+4'); g.click('.theme-action:has-text("Reset")'); ok(g.evaluate("WBThemes.get().accent") == '#34e0b0', 'reset restores the theme')
    g.set_input_files('#theme-import', files=[{'name': 't.json', 'mimeType': 'application/json', 'buffer': json.dumps({'workbenchThemes': 1, 'custom': {'aurora': {'accent': 'url(x)', 'ink': '#ffffff'}}}).encode()}]); wait()
    ok(g.evaluate("[WBThemes.get().accent, WBThemes.get().ink]") == ['#34e0b0', '#ffffff'], 'import keeps only valid colors')
    errs = [e for e in errs if e != 'Canceled']; ok(not errs, 'no page errors')
    print('screenshots:', SHOTS)
