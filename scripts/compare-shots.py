#!/usr/bin/env python3
"""Side-by-side check of the web demo against real Obsidian (dev tool).

Shoots the same note, mode and scroll position in the "gogoga 截图" vault (Obsidian CLI) and in the
local demo (headless Chrome against the dev server), then stacks crops: Obsidian on top, demo below.

    python3 scripts/compare-shots.py "欢迎使用 gogoga.md" dark 0
    -> .cache/compare/<name>-<mode>-<scroll>-{left,mid,right}.png
"""
import json, os, subprocess, sys, time, urllib.parse

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, ".cache", "compare")
VAULT = "gogoga 截图"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
DEV = "http://localhost:4321/demo/"


def ev(code):
    r = subprocess.run(["obsidian", f"vault={VAULT}", "eval", f"code={code}"], capture_output=True, text=True, timeout=40)
    return r.stdout.strip()


def obsidian_shot(path, mode, scroll, out):
    ev(f"""(async()=>{{
      window.resizeTo(1496, 842);
      app.changeTheme({json.dumps('obsidian' if mode == 'dark' else 'moonstone')});
      const nn = app.workspace.getLeavesOfType('notebook-navigator')[0]; if (nn) app.workspace.revealLeaf(nn);
      app.workspace.leftSplit.expand(); app.workspace.leftSplit.setSize(560);
      app.workspace.rightSplit.expand(); app.workspace.rightSplit.setSize(300);
      const f = app.vault.getAbstractFileByPath({json.dumps(path)});
      const leaf = app.workspace.getLeavesOfType('markdown')[0];
      await leaf.setViewState({{ type: 'markdown', state: {{ file: f.path, mode: 'preview' }} }});
      app.workspace.setActiveLeaf(leaf, {{ focus: false }});
      await new Promise(r => setTimeout(r, 600));
      leaf.view.previewMode.containerEl.querySelector('.markdown-preview-view').scrollTop = {scroll};
      document.activeElement && document.activeElement.blur();
      return 'ok';
    }})()""")
    time.sleep(1.5)
    if os.path.exists(out):
        os.remove(out)
    subprocess.run(["obsidian", f"vault={VAULT}", "dev:screenshot", f"path={out}"], capture_output=True, timeout=30)
    for _ in range(40):
        if os.path.exists(out) and os.path.getsize(out) > 0:
            break
        time.sleep(0.25)
    time.sleep(0.5)


def demo_shot(path, mode, scroll, out):
    url = DEV + "?" + urllib.parse.urlencode({"theme": mode, "left": 560, "right": 300, "clean": 1, "note": path, "scroll": scroll})
    profile = os.path.join(OUT, "chrome-profile")
    if os.path.exists(out):
        os.remove(out)
    p = subprocess.Popen([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={profile}", "--force-device-scale-factor=2",
                          "--window-size=1496,842", "--virtual-time-budget=5000", f"--screenshot={out}", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        if os.path.exists(out) and os.path.getsize(out) > 0:
            break
        time.sleep(0.5)
    time.sleep(0.5)
    p.kill()


def main():
    path, mode, scroll = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "light", int(sys.argv[3]) if len(sys.argv) > 3 else 0
    os.makedirs(OUT, exist_ok=True)
    name = os.path.splitext(os.path.basename(path))[0]
    a, b = os.path.join(OUT, f"{name}-{mode}-{scroll}-obsidian.png"), os.path.join(OUT, f"{name}-{mode}-{scroll}-demo.png")
    obsidian_shot(path, mode, scroll, a)
    demo_shot(path, mode, scroll, b)
    for label, x in [("left", 0), ("mid", 1100), ("right", 1492)]:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", a, "-i", b, "-filter_complex",
                        f"[0]crop=1500:900:{x}:0[a];[1]scale=2992:1684,crop=1500:900:{x}:0[b];[a][b]vstack",
                        os.path.join(OUT, f"{name}-{mode}-{scroll}-{label}.png")], check=True)
    ev("(()=>{ app.changeTheme('moonstone'); return 'ok'; })()")
    print("wrote", os.path.join(OUT, f"{name}-{mode}-{scroll}-*.png"))


if __name__ == "__main__":
    main()
