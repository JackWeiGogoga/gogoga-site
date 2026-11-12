#!/usr/bin/env python3
"""Capture the theme showcase images for the site.

Uses the "gogoga 截图" vault (gogoga/demo-vaults/gogoga 截图): a copy of the demo notes only, with the
released theme plus gogoga-icons, gogoga-outline and Notebook Navigator enabled. Do not shoot in "gogoga 演示":
it doubles as the e2e vault (other sessions drive it) and holds test notes that must not be published.
Obsidian must be running with the vault open. View state is restored at the end.

    python3 scripts/theme-shots.py     # raw captures (2992x1684) go to .cache/theme-shots/
"""
import json, os, subprocess, sys, time

VAULT = "gogoga 截图"
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", ".cache", "theme-shots")
OUT = os.path.join(HERE, "..", "public", "img", "theme")
NOTE = "欢迎使用 gogoga.md"


def run(args, timeout=25):
    for _ in range(3):
        try:
            return subprocess.run(["obsidian", f"vault={VAULT}", *args], capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            print("retry", args[0], file=sys.stderr)
    sys.exit("obsidian CLI kept timing out")


def ev(code):
    out = (run(["eval", f"code={code}"]).stdout or "").strip()
    if not out.startswith("=>"):
        sys.exit(f"eval failed: {out}\n{code[:200]}")
    return out[3:]


def shot(name):
    path = os.path.abspath(os.path.join(RAW, f"{name}.png"))
    if os.path.exists(path):
        os.remove(path)
    run(["dev:screenshot", f"path={path}"])
    for _ in range(40):  # dev:screenshot returns before the file is written
        if os.path.exists(path) and os.path.getsize(path) > 0:
            time.sleep(0.3)
            break
        time.sleep(0.25)
    print("shot", name)


def settle(s=1.4):
    time.sleep(s)


HELPERS = """(()=>{
  window.__s = {
    md: () => app.workspace.getLeavesOfType('markdown')[0],
    scroller: () => { const l = app.workspace.getLeavesOfType('markdown')[0]; return l && l.view.containerEl.querySelector('.cm-scroller'); },
    blur: () => { document.activeElement && document.activeElement.blur(); window.getSelection().removeAllRanges(); },
    scrollTo: (text) => {
      const sc = __s.scroller(); if (!sc) return 'no scroller';
      const el = [...sc.querySelectorAll('.cm-line, .HyperMD-header, .cm-embed-block')].find(e => e.innerText.trim().startsWith(text));
      if (!el) return 'not found';
      sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 24; return 'ok';
    },
  };
  return 'ok';
})()"""

MARKER = ["gogoga-marker-h1", "gogoga-marker-headings", "gogoga-marker-highlight", "gogoga-marker-underline", "gogoga-marker-strike"]


def main():
    os.makedirs(RAW, exist_ok=True)
    ev(HELPERS)
    state = json.loads(ev("""JSON.stringify({
      dark: document.body.classList.contains('theme-dark'),
      left: !app.workspace.leftSplit.collapsed, right: !app.workspace.rightSplit.collapsed,
      leftSize: app.workspace.leftSplit.size, rightSize: app.workspace.rightSplit.size,
      w: window.outerWidth, h: window.outerHeight,
      marker: %s.filter(c => document.body.classList.contains(c)),
    })""" % json.dumps(MARKER)))
    try:
        # Layout: Notebook Navigator on the left, properties on the right, the sample note in the middle.
        ev(f"""(async()=>{{
          window.resizeTo(1496, 842);
          app.changeTheme('moonstone');
          document.body.classList.remove(...{json.dumps(MARKER)});
          const f = app.vault.getAbstractFileByPath({json.dumps(NOTE)});
          const leaf = __s.md() || app.workspace.getLeaf(false);
          await leaf.openFile(f, {{ active: true }});
          // Left sidebar: the built-in file explorer (the theme styles it too).
          for (const b of document.querySelectorAll('.modal-container .modal-close-button')) b.click();
          const fe = app.internalPlugins.getPluginById('file-explorer');
          if (!fe.enabled) await fe.enable(true);
          app.workspace.getLeavesOfType('empty').forEach(l => {{ if (l.getRoot() === app.workspace.leftSplit) l.detach(); }});
          app.workspace.leftSplit.children.forEach(t => t.children?.forEach(l => {{ if (l.view?.getViewType?.() === 'file-explorer' && !l.view.fileItems) l.detach(); }}));
          let nav = app.workspace.getLeavesOfType('file-explorer')[0];
          if (!nav) {{ nav = app.workspace.getLeftLeaf(false); await nav.setViewState({{ type: 'file-explorer', active: true }}); }}
          app.workspace.revealLeaf(nav);
          for (const it of Object.values(nav.view.fileItems || {{}})) if (it.setCollapsed && it.file?.children) it.setCollapsed(false);
          nav.view.revealInFolder?.(f);
          await new Promise(r => setTimeout(r, 300));
          document.querySelectorAll('.has-focus').forEach(e => e.classList.remove('has-focus'));
          nav.view.tree?.setFocusedItem?.(null);
          let props = app.workspace.getLeavesOfType('file-properties')[0];
          if (!props) {{ props = app.workspace.getRightLeaf(false); await props.setViewState({{ type: 'file-properties', active: false }}); }}
          app.workspace.revealLeaf(props);
          app.workspace.leftSplit.expand(); app.workspace.rightSplit.expand();
          app.workspace.leftSplit.setSize(300); app.workspace.rightSplit.setSize(300);
          app.workspace.setActiveLeaf(__s.md(), {{ focus: false }});
          __s.scroller().scrollTop = 0; __s.blur();
          return 'ok';
        }})()""")
        settle(2.5)
        shot("layout-light")
        ev("(()=>{ app.changeTheme('obsidian'); __s.blur(); return 'ok'; })()")
        settle()
        shot("layout-dark")

        # Editor close-ups: sidebars closed so the note gets the full window.
        ev("(()=>{ app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse(); app.changeTheme('moonstone'); __s.scroller().scrollTop = 0; __s.blur(); return 'ok'; })()")
        settle()
        shot("editor-light-top")
        ev("(()=>{ const r = __s.scrollTo('引用'); __s.blur(); return r; })()")
        settle()
        shot("editor-light-callouts")
        ev("(()=>{ app.changeTheme('obsidian'); const r = __s.scrollTo('代码'); __s.blur(); return r; })()")
        settle()
        shot("editor-dark-code")
        ev("(()=>{ const r = __s.scrollTo('表格'); __s.blur(); return r; })()")
        settle()
        shot("editor-dark-table")

        # Highlighter look (Style Settings → 荧光笔记), applied as body classes for the shot only.
        ev(f"(()=>{{ app.changeTheme('moonstone'); document.body.classList.add(...{json.dumps(MARKER)}); __s.scroller().scrollTop = 0; __s.blur(); return 'ok'; }})()")
        settle()
        shot("marker-light")
        ev("(()=>{ app.changeTheme('obsidian'); __s.blur(); return 'ok'; })()")
        settle()
        shot("marker-dark")
    finally:
        ev(f"""(()=>{{
          document.body.classList.remove(...{json.dumps(MARKER)});
          {json.dumps(state['marker'])}.forEach(c => document.body.classList.add(c));
          app.changeTheme({json.dumps('obsidian' if state['dark'] else 'moonstone')});
          app.workspace.leftSplit.setSize({state['leftSize'] or 300}); app.workspace.rightSplit.setSize({state['rightSize'] or 300});
          {'app.workspace.leftSplit.expand()' if state['left'] else 'app.workspace.leftSplit.collapse()'};
          {'app.workspace.rightSplit.expand()' if state['right'] else 'app.workspace.rightSplit.collapse()'};
          window.resizeTo({state['w']}, {state['h']});
          return 'restored';
        }})()""")
        print("restored view state")


if __name__ == "__main__":
    main()
