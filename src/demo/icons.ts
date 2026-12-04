// UI icons for the demo, drawn exactly like Obsidian with gogoga-icons installed:
// the plugin's Lucide-id -> Phosphor map, read from the released main.js that sync.mjs caches.
// Icons the plugin doesn't cover fall back to Phosphor (same family) by name.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function loadPluginIcons(): Record<string, string> {
  const dir = path.join(ROOT, ".cache", "gogoga-icons");
  const tags = fs.existsSync(dir) ? fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
  for (const tag of tags.reverse()) {
    const f = path.join(dir, tag, "assets", "main.js");
    if (!fs.existsSync(f)) continue;
    const m = fs.readFileSync(f, "utf8").match(/const ICONS = (\{.*?\});\n/s);
    if (m) return JSON.parse(m[1]);
  }
  throw new Error("gogoga-icons main.js not found in .cache; run scripts/sync.mjs first");
}

const PLUGIN = loadPluginIcons();

// Lucide ids Obsidian uses that gogoga-icons doesn't map -> closest Phosphor icon.
const FALLBACK: Record<string, string> = {
  flame: "fire",
  "message-square": "chat-text",
  notebook: "notebook",
  "layout-dashboard": "squares-four",
  "info-circle": "info",
  "list-tree": "text-indent",
  "arrow-up-right-from-square": "arrow-square-out",
  "chevrons-down-up": "arrows-in-line-vertical",
  "sort-desc": "sort-descending",
  "calendar-range": "calendar-dots",
  layers: "stack",
  "square-pen": "note-pencil",
  "panel-right-open": "sidebar-simple",
};

function phosphor(name: string): string | null {
  try {
    const svg = fs.readFileSync(require.resolve(`@phosphor-icons/core/assets/regular/${name}.svg`), "utf8");
    return svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  } catch {
    return null;
  }
}

/** An Obsidian-style icon: <svg class="svg-icon lucide-<id>"> on the 100 grid gogoga-icons uses. */
export function icon(id: string, extraClass = ""): string {
  let body = PLUGIN[id];
  if (!body) {
    const p = phosphor(FALLBACK[id] || id);
    if (!p) throw new Error(`no icon for ${id}`);
    body = p;
  }
  const cls = `svg-icon lucide-${id}${extraClass ? " " + extraClass : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 100 100" fill="currentColor" class="${cls}"><g transform="scale(0.390625)">${body}</g></svg>`;
}

/** A built-in (Lucide) icon as Obsidian draws it: gogoga-icons' Phosphor version when it has one. */
export function obsidianIcon(id: string): string | null {
  const name = id.replace(/^lucide-/, "");
  if (PLUGIN[name]) return icon(name);
  try {
    const raw = fs.readFileSync(require.resolve(`lucide-static/icons/${name}.svg`), "utf8");
    const inner = raw.replace(/<!--[\s\S]*?-->/g, "").replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/\s+/g, " ").trim();
    return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="svg-icon lucide-${name}">${inner}</svg>`;
  } catch {
    return null;
  }
}

/** Every icon a plugin bundle may ask setIcon() for: quoted names in its code that are real icons. */
export function iconsUsedBy(code: string): Record<string, string> {
  const out: Record<string, string> = {};
  // "grid-3x3|grid|layout-grid": a plugin's list of fallbacks, first icon that exists wins
  for (const m of code.matchAll(/["'`]((?:lucide-)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\|(?:lucide-)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*)*)["'`]/g)) {
    for (const part of m[1].split("|")) {
      const name = part.replace(/^lucide-/, "");
      if (out[name] || name.length < 2) continue;
      const svg = obsidianIcon(name);
      if (svg) out[name] = svg;
    }
  }
  return out;
}
