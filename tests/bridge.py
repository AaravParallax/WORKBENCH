# Shared by the native tests: compiles the harness and answers invoke() calls with it.
import pathlib, subprocess
ROOT = pathlib.Path(__file__).resolve().parent.parent
KEYS = {'ws_move': ['from', 'to'], 'ws_write': ['path', 'text', 'expected'], 'run_start': ['command'],
        'run_poll': ['proc'], 'run_stop': ['proc'], 'git_op': ['op', 'arg'],
        'service_start': ['name'], 'service_send': ['proc', 'data'], 'preview_set': ['html']}
INIT = "window.__TAURI_INTERNALS__={invoke:async(c,a)=>{const r=await rust(c,a||{});if('err' in r)throw r.err;return r.ok}}"

def bridge(tmp, project):
    exe = tmp / 'harness.exe'
    subprocess.run(['rustc', '--edition', '2021', str(ROOT / 'tests/native_harness.rs'), '-o', str(exe)], check=True)
    server = subprocess.Popen([str(exe), str(project)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    def invoke(cmd, a):
        if cmd == 'ws_open': return {'ok': [1, project.name]}
        fields = [cmd] + [str(a[k]) for k in KEYS.get(cmd, ['path']) if a.get(k) is not None]
        server.stdin.write('\t'.join(f.encode().hex() for f in fields) + '\n'); server.stdin.flush()
        tag, _, body = server.stdout.readline().rstrip('\n').partition(' ')
        out = bytes.fromhex(body).decode()
        if tag == 'err': return {'err': out}
        if cmd == 'ws_list': return {'ok': out.split('\0') if out else []}
        if cmd == 'ws_read': v, text = out.split('\0', 1); return {'ok': [text, v]}
        if cmd == 'service_start': proc, path = out.split('\0', 1); return {'ok': [int(proc), path]}
        if cmd == 'run_start': return {'ok': int(out)}
        if cmd == 'run_poll': code, text = out.split('\0', 1); return {'ok': [text, int(code) if code else None]}
        return {'ok': out}
    return invoke
