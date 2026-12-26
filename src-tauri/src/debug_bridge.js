// Debug adapter for Node: JSON lines on stdin/stdout <-> the V8 inspector. Needs Node 22+ (global WebSocket).
const { spawn } = require("child_process"), path = require("path"), { pathToFileURL, fileURLToPath } = require("url");
const root = process.cwd();
const emit = o => process.stdout.write(JSON.stringify(o) + "\n");
let child, ws, seq = 0, breakpoints = [], frames = [];
const waiting = new Map(), scripts = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  if (!ws || ws.readyState !== 1) return reject(new Error("Not connected"));
  waiting.set(++seq, { resolve, reject }); ws.send(JSON.stringify({ id: seq, method, params }));
});
const inside = file => { const full = path.resolve(root, file); if (!full.startsWith(root + path.sep)) throw new Error("File is outside the project"); return full; };
const relative = url => url.startsWith("file:") ? path.relative(root, fileURLToPath(url)).split(path.sep).join("/") : url;
const show = v => v.type === "string" ? JSON.stringify(v.value) : v.description ?? String(v.value);

async function setBreakpoints(list) {
  for (const id of breakpoints) await send("Debugger.removeBreakpoint", { breakpointId: id });
  breakpoints = [];
  for (const b of list) {
    const r = await send("Debugger.setBreakpointByUrl", { url: pathToFileURL(inside(b.file)).href, lineNumber: b.line - 1, condition: b.condition || "" });
    breakpoints.push(r.breakpointId);
  }
}
function onPause(p) {
  if (p.reason === "Break on start") return send("Debugger.resume");
  const mine = p.callFrames.filter(f => !(f.url || scripts.get(f.location.scriptId) || "").startsWith("node:"));
  frames = mine.length ? mine : p.callFrames;
  emit({ event: "paused", reason: p.reason, frames: frames.map((f, i) => ({ id: i, name: f.functionName || "(top level)", file: relative(f.url || scripts.get(f.location.scriptId) || ""), line: f.location.lineNumber + 1,
    scopes: f.scopeChain.filter(s => s.type !== "global").map(s => ({ type: s.type, objectId: s.object.objectId })) })) });
}
function launch(msg) {
  if (typeof WebSocket !== "function") throw new Error("Debugging needs Node 22 or newer");
  child = spawn(process.execPath, ["--inspect-brk=127.0.0.1:0", inside(msg.file)], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", d => emit({ event: "output", text: String(d) }));
  let errors = "", connected = false;
  child.stderr.on("data", d => {
    const text = String(d);
    if (!connected) {
      errors += text;
      const url = errors.match(/ws:\/\/\S+/)?.[0];
      if (url) { connected = true; connect(url, msg); }
      return;
    }
    const clean = text.replace(/^(Debugger attached\.|Waiting for the debugger to disconnect\.\.\.|For help, see: .*)\r?\n/gm, "");
    if (clean) emit({ event: "output", text: clean });
  });
  child.on("close", code => { if (!connected) emit({ event: "output", text: errors }); emit({ event: "ended", code }); process.exit(0); });
}
function connect(url, msg) {
  ws = new WebSocket(url);
  ws.onmessage = e => {
    const m = JSON.parse(e.data), w = waiting.get(m.id);
    if (w) { waiting.delete(m.id); return m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result); }
    if (m.method === "Debugger.scriptParsed") scripts.set(m.params.scriptId, m.params.url);
    else if (m.method === "Debugger.paused") onPause(m.params);
    else if (m.method === "Debugger.resumed") emit({ event: "resumed" });
    else if (m.method === "Runtime.exceptionThrown") emit({ event: "output", text: (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text) + "\n" });
    else if (m.method === "Runtime.executionContextDestroyed") ws.close();
  };
  ws.onopen = async () => {
    try {
      await send("Runtime.enable"); await send("Debugger.enable"); await setBreakpoints(msg.breakpoints || []);
      await send("Runtime.runIfWaitingForDebugger");
    } catch (e) { emit({ event: "error", text: e.message }); child.kill(); }
  };
}
const commands = {
  launch, setBreakpoints: m => setBreakpoints(m.breakpoints),
  continue: () => send("Debugger.resume"), pause: () => send("Debugger.pause"),
  next: () => send("Debugger.stepOver"), stepIn: () => send("Debugger.stepInto"), stepOut: () => send("Debugger.stepOut"),
  async eval(m) {
    const frame = frames[m.frame || 0];
    const r = frame ? await send("Debugger.evaluateOnCallFrame", { callFrameId: frame.callFrameId, expression: m.expr, silent: true })
      : await send("Runtime.evaluate", { expression: m.expr });
    emit({ event: "value", req: m.req, text: r.exceptionDetails ? r.exceptionDetails.exception?.description?.split("\n")[0] || "Error" : show(r.result) });
  },
  async props(m) {
    const r = await send("Runtime.getProperties", { objectId: m.objectId, ownProperties: true });
    emit({ event: "props", req: m.req, items: r.result.slice(0, 200).filter(p => p.value).map(p => ({ name: p.name, value: show(p.value), objectId: p.value.objectId })) });
  }
};
require("readline").createInterface({ input: process.stdin }).on("line", async line => {
  try { const m = JSON.parse(line); await commands[m.cmd]?.(m); } catch (e) { emit({ event: "error", text: e.message }); }
}).on("close", () => { child?.kill(); process.exit(0); });
