#!/usr/bin/env node
// Print "<id> <tag>" for the latest GitHub Release of every catalog item: a cheap fingerprint
// that tells the timer whether a full sync is needed (one API call per repo).
import fs from "node:fs";
const catalog = JSON.parse(fs.readFileSync(new URL("../catalog.json", import.meta.url), "utf8"));
const headers = { "User-Agent": "gogoga-site-sync", Accept: "application/vnd.github+json" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const lines = [];
for (const item of catalog.items) {
  const res = await fetch(`https://api.github.com/repos/${catalog.owner}/${item.repo}/releases/latest`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) { console.error(`${res.status} ${item.repo}`); process.exit(1); }
  lines.push(`${item.id} ${(await res.json()).tag_name}`);
}
console.log(lines.join("\n"));
