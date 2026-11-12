#!/usr/bin/env python3
"""Dump how real Obsidian renders the demo notes (reading view DOM + computed styles), as the
reference the web demo is matched against. Uses the "gogoga 截图" vault (demo notes only).

    python3 scripts/obsidian-ref.py dom "欢迎使用 gogoga.md"     # -> .cache/ref/<name>.html
    python3 scripts/obsidian-ref.py styles light|dark          # -> .cache/ref/styles-<mode>.json
"""
import json, os, subprocess, sys, time

VAULT = "gogoga 截图"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache", "ref")


def ev(code, timeout=40):
    r = subprocess.run(["obsidian", f"vault={VAULT}", "eval", f"code={code}"], capture_output=True, text=True, timeout=timeout)
    out = r.stdout.strip()
    if not out.startswith("=>"):
        sys.exit(f"eval failed: {out} {r.stderr[:300]}")
    return out[3:]


def open_reading(path):
    ev(f"""(async()=>{{
      const f = app.vault.getAbstractFileByPath({json.dumps(path)});
      const leaf = app.workspace.getLeavesOfType('markdown')[0] || app.workspace.getLeaf(false);
      await leaf.setViewState({{ type: 'markdown', state: {{ file: f.path, mode: 'preview' }} }});
      app.workspace.setActiveLeaf(leaf, {{ focus: false }});
      return 'ok';
    }})()""")
    time.sleep(1.5)


def dom(path):
    open_reading(path)
    # Reading view is virtualized: scroll through so every section renders, then collect them.
    ev("""(async()=>{
      const v = app.workspace.getLeavesOfType('markdown')[0].view;
      const sc = v.previewMode.containerEl.querySelector('.markdown-preview-view');
      for (let y = 0; y < sc.scrollHeight + 2000; y += 400) { sc.scrollTop = y; await new Promise(r => setTimeout(r, 120)); }
      sc.scrollTop = 0; return 'ok';
    })()""", timeout=90)
    html = ev("""(()=>{
      const v = app.workspace.getLeavesOfType('markdown')[0].view;
      const r = v.previewMode.renderer;
      return r.sections.map(s => s.el.outerHTML).join('\\n');
    })()""")
    os.makedirs(OUT, exist_ok=True)
    name = os.path.splitext(os.path.basename(path))[0]
    open(os.path.join(OUT, f"{name}.html"), "w").write(html)
    print(f"{name}: {len(html)} chars")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "dom":
        for p in sys.argv[2:]:
            dom(p)


PROPS = ["display", "position", "box-sizing", "width", "height", "min-width", "max-width", "margin-top", "margin-right", "margin-bottom", "margin-left",
         "padding-top", "padding-right", "padding-bottom", "padding-left", "font-family", "font-size", "font-weight", "font-style", "line-height",
         "letter-spacing", "color", "background-color", "border-top", "border-right", "border-bottom", "border-left", "border-radius",
         "text-decoration-line", "text-decoration-style", "text-underline-offset", "opacity", "gap", "align-items", "justify-content", "flex-direction",
         "top", "left", "right", "bottom", "transform", "box-shadow", "overflow", "white-space", "list-style-type", "vertical-align", "content",
         "-webkit-mask-image", "background-image", "inset-inline-start", "text-align", "cursor", "z-index", "flex", "grid-template-columns"]

# (label, selector, pseudo) — the first match inside the document is measured.
PROBES = [
    ("body", "body", ""),
    ("workspace", ".workspace", ""),
    ("left-split", ".workspace-split.mod-left-split", ""),
    ("right-split", ".workspace-split.mod-right-split", ""),
    ("root-split", ".workspace-split.mod-root", ""),
    ("sidedock-tabs", ".mod-left-split .workspace-tab-header-container", ""),
    ("sidedock-tab", ".mod-left-split .workspace-tab-header", ""),
    ("sidedock-tab-active", ".mod-left-split .workspace-tab-header.is-active", ""),
    ("sidedock-tab-icon", ".mod-left-split .workspace-tab-header-inner-icon", ""),
    ("tabs", ".mod-root .workspace-tab-header-container", ""),
    ("tab", ".mod-root .workspace-tab-header", ""),
    ("tab-active", ".mod-root .workspace-tab-header.is-active", ""),
    ("tab-inner", ".mod-root .workspace-tab-header.is-active .workspace-tab-header-inner", ""),
    ("tab-title", ".mod-root .workspace-tab-header.is-active .workspace-tab-header-inner-title", ""),
    ("tab-close", ".mod-root .workspace-tab-header.is-active .workspace-tab-header-inner-close-button", ""),
    ("new-tab", ".mod-root .workspace-tab-header-new-tab", ""),
    ("view-header", ".mod-root .view-header", ""),
    ("view-header-title", ".mod-root .view-header-title", ""),
    ("view-header-breadcrumb", ".mod-root .view-header-breadcrumb", ""),
    ("view-action", ".mod-root .view-action", ""),
    ("view-content", ".mod-root .view-content", ""),
    ("preview-view", ".mod-root .markdown-preview-view", ""),
    ("sizer", ".mod-root .markdown-preview-sizer", ""),
    ("h1", ".mod-root .markdown-rendered h1", ""),
    ("h2", ".mod-root .markdown-rendered h2", ""),
    ("h3", ".mod-root .markdown-rendered h3", ""),
    ("p", ".mod-root .markdown-rendered p", ""),
    ("strong", ".mod-root .markdown-rendered strong", ""),
    ("em", ".mod-root .markdown-rendered em", ""),
    ("mark", ".mod-root .markdown-rendered mark", ""),
    ("u", ".mod-root .markdown-rendered u", ""),
    ("del", ".mod-root .markdown-rendered del", ""),
    ("code-inline", ".mod-root .markdown-rendered p > code", ""),
    ("internal-link", ".mod-root .markdown-rendered a.internal-link", ""),
    ("external-link", ".mod-root .markdown-rendered a.external-link", ""),
    ("external-link-after", ".mod-root .markdown-rendered a.external-link", "::after"),
    ("tag", ".mod-root .markdown-rendered a.tag", ""),
    ("ul", ".mod-root .markdown-rendered ul", ""),
    ("li", ".mod-root .markdown-rendered ul > li", ""),
    ("list-bullet", ".mod-root .markdown-rendered ul > li > .list-bullet", ""),
    ("list-bullet-after", ".mod-root .markdown-rendered ul > li > .list-bullet", "::after"),
    ("list-bullet2-after", ".mod-root .markdown-rendered ul ul > li > .list-bullet", "::after"),
    ("list-bullet3-after", ".mod-root .markdown-rendered ul ul ul > li > .list-bullet", "::after"),
    ("ol", ".mod-root .markdown-rendered ol", ""),
    ("ol-li", ".mod-root .markdown-rendered ol > li", ""),
    ("ol-li-marker", ".mod-root .markdown-rendered ol > li", "::marker"),
    ("task-li", ".mod-root .markdown-rendered li.task-list-item", ""),
    ("task-li-checked", ".mod-root .markdown-rendered li.task-list-item.is-checked", ""),
    ("task-bullet", ".mod-root .markdown-rendered li.task-list-item > .list-bullet", ""),
    ("checkbox", ".mod-root .markdown-rendered input.task-list-item-checkbox", ""),
    ("checkbox-checked", ".mod-root .markdown-rendered input.task-list-item-checkbox:checked", ""),
    ("checkbox-checked-after", ".mod-root .markdown-rendered input.task-list-item-checkbox:checked", "::after"),
    ("blockquote", ".mod-root .markdown-rendered blockquote", ""),
    ("callout", ".mod-root .markdown-rendered .callout", ""),
    ("callout-note", ".mod-root .markdown-rendered .callout[data-callout=note]", ""),
    ("callout-tip", ".mod-root .markdown-rendered .callout[data-callout=tip]", ""),
    ("callout-warning", ".mod-root .markdown-rendered .callout[data-callout=warning]", ""),
    ("callout-quote", ".mod-root .markdown-rendered .callout[data-callout=quote]", ""),
    ("callout-title", ".mod-root .markdown-rendered .callout-title", ""),
    ("callout-icon", ".mod-root .markdown-rendered .callout-icon", ""),
    ("callout-icon-svg", ".mod-root .markdown-rendered .callout-icon svg", ""),
    ("callout-title-inner", ".mod-root .markdown-rendered .callout-title-inner", ""),
    ("callout-content", ".mod-root .markdown-rendered .callout-content", ""),
    ("callout-content-p", ".mod-root .markdown-rendered .callout-content p", ""),
    ("pre", ".mod-root .markdown-rendered pre", ""),
    ("pre-code", ".mod-root .markdown-rendered pre code", ""),
    ("pre-before", ".mod-root .markdown-rendered pre", "::before"),
    ("copy-button", ".mod-root .markdown-rendered .copy-code-button", ""),
    ("token-keyword", ".mod-root .markdown-rendered .token.keyword", ""),
    ("token-comment", ".mod-root .markdown-rendered .token.comment", ""),
    ("token-function", ".mod-root .markdown-rendered .token.function", ""),
    ("token-string", ".mod-root .markdown-rendered .token.string", ""),
    ("token-number", ".mod-root .markdown-rendered .token.number", ""),
    ("token-punctuation", ".mod-root .markdown-rendered .token.punctuation", ""),
    ("token-operator", ".mod-root .markdown-rendered .token.operator", ""),
    ("el-table", ".mod-root .markdown-rendered .el-table", ""),
    ("table", ".mod-root .markdown-rendered table", ""),
    ("th", ".mod-root .markdown-rendered th", ""),
    ("td", ".mod-root .markdown-rendered td", ""),
    ("td-code", ".mod-root .markdown-rendered td code", ""),
    ("math-block", ".mod-root .markdown-rendered .math-block", ""),
    ("image-embed", ".mod-root .markdown-rendered .image-embed", ""),
    ("img", ".mod-root .markdown-rendered .image-embed img", ""),
    ("hr", ".mod-root .markdown-rendered hr", ""),
    ("footnote-ref", ".mod-root .markdown-rendered sup.footnote-ref", ""),
    ("footnote-link", ".mod-root .markdown-rendered .footnote-link", ""),
    ("footnotes", ".mod-root .markdown-rendered section.footnotes", ""),
    ("footnotes-li", ".mod-root .markdown-rendered section.footnotes li", ""),
    ("heading-collapse", ".mod-root .markdown-rendered .heading-collapse-indicator", ""),
    ("status-bar", ".status-bar", ""),
    ("status-bar-item", ".status-bar-item", ""),
    ("nav-header", ".nav-header", ""),
    ("nav-buttons", ".nav-buttons-container", ""),
    ("nav-action", ".nav-action-button", ""),
    ("nav-files", ".nav-files-container", ""),
    ("nav-folder", ".nav-folder", ""),
    ("nav-folder-title", ".nav-folder:not(.mod-root) > .nav-folder-title", ""),
    ("nav-folder-collapse", ".nav-folder:not(.mod-root) > .nav-folder-title .collapse-icon", ""),
    ("nav-folder-collapse-before", ".nav-folder:not(.mod-root) > .nav-folder-title .collapse-icon", "::before"),
    ("nav-folder-children", ".nav-folder-children", ""),
    ("nav-file", ".nav-file", ""),
    ("nav-file-title", ".nav-file-title", ""),
    ("nav-file-title-active", ".nav-file-title.is-active", ""),
    ("nav-file-title-content", ".nav-file-title-content", ""),
    ("nav-file-tag", ".nav-file-tag", ""),
    ("vault-profile", ".workspace-sidedock-vault-profile", ""),
    ("vault-switcher", ".workspace-drawer-vault-switcher", ""),
    ("vault-name", ".workspace-drawer-vault-name", ""),
    ("vault-actions", ".workspace-drawer-vault-actions", ""),
    ("props-view-content", ".workspace-leaf-content[data-type=file-properties] .view-content", ""),
    ("metadata-container", ".workspace-leaf-content[data-type=file-properties] .metadata-container", ""),
    ("metadata-properties", ".workspace-leaf-content[data-type=file-properties] .metadata-properties", ""),
    ("metadata-property", ".workspace-leaf-content[data-type=file-properties] .metadata-property", ""),
    ("metadata-property-key", ".workspace-leaf-content[data-type=file-properties] .metadata-property-key", ""),
    ("metadata-property-icon", ".workspace-leaf-content[data-type=file-properties] .metadata-property-icon", ""),
    ("metadata-key-input", ".workspace-leaf-content[data-type=file-properties] .metadata-property-key-input", ""),
    ("metadata-property-value", ".workspace-leaf-content[data-type=file-properties] .metadata-property-value", ""),
    ("multi-select-container", ".workspace-leaf-content[data-type=file-properties] .multi-select-container", ""),
    ("pill", ".workspace-leaf-content[data-type=file-properties] .multi-select-pill", ""),
    ("pill-content", ".workspace-leaf-content[data-type=file-properties] .multi-select-pill-content", ""),
    ("pill-remove", ".workspace-leaf-content[data-type=file-properties] .multi-select-pill-remove-button", ""),
    ("metadata-input-text", ".workspace-leaf-content[data-type=file-properties] .metadata-input-text", ""),
    ("metadata-longtext", ".workspace-leaf-content[data-type=file-properties] .metadata-input-longtext", ""),
    ("metadata-add", ".workspace-leaf-content[data-type=file-properties] .metadata-add-button", ""),
    ("titlebar", ".titlebar", ""),
    ("sidebar-toggle", ".sidebar-toggle-button", ""),
    ("clickable-icon", ".mod-root .view-header .clickable-icon", ""),
    ("svg-icon", ".mod-root .view-header .clickable-icon svg", ""),
]


def styles(mode, scroll="top"):
    probes = json.dumps(PROBES)
    props = json.dumps(PROPS)
    data = ev(f"""(async()=>{{
      app.changeTheme({json.dumps('obsidian' if mode == 'dark' else 'moonstone')});
      const pvs = document.querySelector('.mod-root .markdown-preview-view');
      if (pvs) pvs.scrollTop = {'0' if scroll == 'top' else 'pvs.scrollHeight'};
      await new Promise(r => setTimeout(r, 900));
      const out = {{ vars: {{}}, el: {{}} }};
      const cs = getComputedStyle(document.body);
      for (let i = 0; i < cs.length; i++) {{ const n = cs[i]; if (n.startsWith('--')) out.vars[n] = cs.getPropertyValue(n).trim(); }}
      const pv = document.querySelector('.mod-root .markdown-preview-view');
      if (pv) {{ const c2 = getComputedStyle(pv); out.previewVars = {{}};
        for (let i = 0; i < c2.length; i++) {{ const n = c2[i]; if (n.startsWith('--') && c2.getPropertyValue(n).trim() !== out.vars[n]) out.previewVars[n] = c2.getPropertyValue(n).trim(); }} }}
      for (const [label, sel, pseudo] of {probes}) {{
        const e = document.querySelector(sel); if (!e) {{ out.el[label] = null; continue; }}
        const c = getComputedStyle(e, pseudo || null); const r = e.getBoundingClientRect(); const o = {{ _rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }};
        for (const p of {props}) {{ const v = c.getPropertyValue(p); if (v && v !== 'none' && v !== 'normal' && v !== 'auto' && v !== '0px' && v !== 'rgba(0, 0, 0, 0)') o[p] = v; }}
        out.el[label] = o;
      }}
      return JSON.stringify(out);
    }})()""", timeout=60)
    os.makedirs(OUT, exist_ok=True)
    d = json.loads(data)
    f = os.path.join(OUT, f"styles-{mode}.json")
    if scroll != "top" and os.path.exists(f):
        old = json.load(open(f))
        for k, v in d["el"].items():
            if v and not old["el"].get(k):
                old["el"][k] = v
        d = old
    open(f, "w").write(json.dumps(d, ensure_ascii=False, indent=1))
    print(mode, "vars:", len(d["vars"]), "elements:", sum(1 for v in d["el"].values() if v), "/", len(d["el"]), "missing:", [k for k, v in d["el"].items() if not v])


def setup_layout(path):
    ev(f"""(async()=>{{
      app.vault.setConfig('showInlineTitle', false); app.vault.setConfig('propertiesInDocument', 'hidden');
      window.resizeTo(1496, 842);
      for (const b of document.querySelectorAll('.modal-container .modal-close-button')) b.click();
      const fe = app.internalPlugins.getPluginById('file-explorer'); if (!fe.enabled) await fe.enable(true);
      const f = app.vault.getAbstractFileByPath({json.dumps(path)});
      const leaf = app.workspace.getLeavesOfType('markdown')[0] || app.workspace.getLeaf(false);
      await leaf.setViewState({{ type: 'markdown', state: {{ file: f.path, mode: 'preview' }} }});
      let nav = app.workspace.getLeavesOfType('file-explorer')[0];
      if (!nav) {{ nav = app.workspace.getLeftLeaf(false); await nav.setViewState({{ type: 'file-explorer', active: true }}); }}
      app.workspace.revealLeaf(nav);
      for (const it of Object.values(nav.view.fileItems || {{}})) if (it.setCollapsed && it.file?.children) it.setCollapsed(false);
      let props = app.workspace.getLeavesOfType('file-properties')[0];
      if (!props) {{ props = app.workspace.getRightLeaf(false); await props.setViewState({{ type: 'file-properties', active: false }}); }}
      app.workspace.revealLeaf(props);
      app.workspace.leftSplit.expand(); app.workspace.rightSplit.expand();
      app.workspace.leftSplit.setSize(300); app.workspace.rightSplit.setSize(300);
      app.workspace.setActiveLeaf(leaf, {{ focus: false }});
      document.querySelectorAll('.has-focus').forEach(e => e.classList.remove('has-focus'));
      return 'ok';
    }})()""")
    time.sleep(2)


if __name__ == "__main__" and sys.argv[1] == "styles":
    setup_layout("欢迎使用 gogoga.md")
    for m in sys.argv[2:] or ["light", "dark"]:
        styles(m)
        styles(m, "bottom")
    ev("(()=>{ app.changeTheme('moonstone'); return 'ok'; })()")


NN_PROBES = [(f"nn:{s}", s, p) for s, p in [
    (".nn-split-container", ""), (".nn-navigation-pane", ""), (".nn-navigation-pane-chrome", ""), (".nn-navigation-pane .nn-pane-header", ""),
    (".nn-navigation-pane .nn-header-actions", ""), (".nn-icon-button", ""), (".nn-icon-button svg", ""), (".nn-icon-button-active", ""),
    (".nn-shortcut-pinned", ""), (".nn-shortcut-header-item", ""), (".nn-navigation-pane-content", ""), (".nn-navitem", ""),
    (".nn-navitem-content", ""), (".nn-navitem-chevron", ""), (".nn-navitem-chevron svg", ""), (".nn-navitem-icon", ""), (".nn-navitem-icon svg", ""),
    (".nn-navitem-name", ""), (".nn-navitem-count", ""), (".nn-navitem.nn-selected", ""), (".nn-navitem.nn-selected .nn-navitem-content", ""),
    (".nn-navitem.nn-tag .nn-navitem-content", ""), (".nn-nav-list-spacer", ""), (".nn-list-pane", ""), (".nn-list-pane .nn-pane-header", ""),
    (".nn-pane-header-title", ""), (".nn-pane-header-icon", ""), (".nn-pane-header-text", ""), (".nn-list-pane-scroller", ""),
    (".nn-list-group-header", ""), (".nn-list-group-header-text", ""), (".nn-virtual-file-item", ""), (".nn-virtual-file-item", "::after"),
    (".nn-file", ""), (".nn-file-content", ""), (".nn-file-inner-content", ""), (".nn-file-text-content", ""), (".nn-file-name", ""),
    (".nn-file-preview", ""), (".nn-file-tags", ""), (".nn-file-tag", ""), (".nn-file-second-line", ""), (".nn-file-task-progress", ""),
    (".nn-file-task-progress-icon", ""), (".nn-file-task-progress-track", ""), (".nn-file-task-progress-fill", ""), (".nn-file-task-progress-count", ""),
    (".nn-file-date", ""), (".nn-parent-folder", ""), (".nn-file-thumbnail", ""), (".nn-file-thumbnail-img", ""),
    (".nn-file.nn-selected .nn-file-content", ""), (".nn-file.nn-selected .nn-file-name", ""), (".nn-file.nn-selected .nn-file-tag", ""),
    (".nn-resize-handle", ""), (".workspace-leaf-content[data-type=notebook-navigator] .view-content", ""),
]]

if __name__ == "__main__" and sys.argv[1] == "nn":
    PROBES[:] = NN_PROBES
    for m in ["light", "dark"]:
        f = os.path.join(OUT, f"styles-{m}.json")
        base = json.load(open(f))
        styles(m)
        new = json.load(open(f))
        base["el"].update(new["el"])
        open(f, "w").write(json.dumps(base, ensure_ascii=False, indent=1))
        print(m, "nn merged")
    ev("(()=>{ app.changeTheme('moonstone'); return 'ok'; })()")


def rhythm(path):
    """Top offset and height of every reading-view block, keyed by its text, for vertical-rhythm checks."""
    open_reading(path)
    data = ev("""(async()=>{
      const v = app.workspace.getLeavesOfType('markdown')[0].view;
      const sc = v.previewMode.containerEl.querySelector('.markdown-preview-view');
      const sizer = sc.querySelector('.markdown-preview-sizer');
      const seen = {};
      for (let y = 0; y < sc.scrollHeight + 1500; y += 300) {
        sc.scrollTop = y; await new Promise(r => setTimeout(r, 150));
        const top = sizer.getBoundingClientRect().top;
        for (const el of sizer.children) {
          if (!el.className || /pusher|mod-header|mod-footer|mod-frontmatter/.test(el.className)) continue;
          const key = (el.className.split(' ')[0] + ':' + (el.textContent || '').trim().slice(0, 16));
          const r = el.getBoundingClientRect();
          if (r.height && !(key in seen)) seen[key] = [Math.round((r.top - top) * 10) / 10, Math.round(r.height * 10) / 10];
        }
      }
      sc.scrollTop = 0;
      return JSON.stringify(seen);
    })()""", timeout=120)
    os.makedirs(OUT, exist_ok=True)
    name = os.path.splitext(os.path.basename(path))[0]
    open(os.path.join(OUT, f"rhythm-{name}.json"), "w").write(data)
    print(name, len(json.loads(data)), "blocks")


if __name__ == "__main__" and sys.argv[1] == "rhythm":
    for p in sys.argv[2:]:
        rhythm(p)
