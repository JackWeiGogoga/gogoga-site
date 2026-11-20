#!/usr/bin/env node
// Drive the demo in headless Chrome with real input events (dev tool).
//
//   node scripts/cdp.mjs <url> <steps.json> [width] [height] [mobile]
//
// steps.json is an array of steps run in order:
//   {"eval": "js expression"}             -> prints the JSON result
//   {"move": [x, y]} / {"click": [x, y]} / {"dblclick": [x, y]}
//   {"clickAt": "js returning [x, y]"}    -> evaluates, then clicks there
//   {"tap": [x, y]} / {"tapAt": "js returning [x, y]"} -> touch tap (mobile)
//   {"key": "Enter"} / {"type": "text"}
//   {"wait": ms}
//   {"shot": "file.png"}
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [url, stepsFile, w = "1440", h = "860", mobile] = process.argv.slice(2);
const steps = JSON.parse(fs.readFileSync(stepsFile, "utf8"));
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "gg-cdp-"));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${w},${h}`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); }
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description };
  return r.result?.result?.value;
};

await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: 2, mobile: !!mobile });
if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
// UA=... overrides the user agent (Umami drops "HeadlessChrome" visits as bots).
if (process.env.UA) await send("Emulation.setUserAgentOverride", { userAgent: process.env.UA });
await send("Page.enable");
await send("Page.navigate", { url });
await sleep(4000);

const mouse = async (type, x, y, clickCount = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mousePressed" ? 1 : 0, clickCount });
for (const s of steps) {
  if (s.eval) console.log(JSON.stringify(await evaluate(s.eval)));
  else if (s.move) { await mouse("mouseMoved", ...s.move); }
  else if (s.click || s.clickAt) {
    const [x, y] = s.click || (await evaluate(s.clickAt));
    await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y);
  } else if (s.dblclick) {
    const [x, y] = s.dblclick;
    await mouse("mouseMoved", x, y);
    for (const c of [1, 2]) { await mouse("mousePressed", x, y, c); await mouse("mouseReleased", x, y, c); }
  } else if (s.tap || s.tapAt) {
    const [x, y] = s.tap || (await evaluate(s.tapAt));
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else if (s.key) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: s.key, code: s.key, windowsVirtualKeyCode: s.key === "Enter" ? 13 : s.key === "Escape" ? 27 : 0 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: s.key, code: s.key });
  } else if (s.type) await send("Input.insertText", { text: s.type });
  else if (s.wait) await sleep(s.wait);
  else if (s.shot) {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(s.shot, Buffer.from(r.result.data, "base64"));
    console.log("shot", s.shot);
  }
}
ws.close();
chrome.kill();
await new Promise((r) => chrome.once("exit", r));
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
