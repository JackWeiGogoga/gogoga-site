// The build-time note renderer, loaded on demand in the browser: re-renders the reading view of a
// note a plugin changed (e.g. after editing a mind map and switching to Markdown).
import "prismjs";
import "prismjs/components/prism-python";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-json";
import { renderNote, setIconRenderer, type NoteRef } from "./markdown";

export function render(src: string, icons: Record<string, string>, resolve: (t: string) => NoteRef | null, asset: (name: string) => string | null) {
  setIconRenderer((id) => icons[id] ?? "");
  return renderNote(src, resolve, asset);
}
