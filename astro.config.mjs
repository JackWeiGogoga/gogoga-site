import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://obsidian.gogoga.top",
  trailingSlash: "always",
  build: { format: "directory" },
  devToolbar: { enabled: false },
  // The theme moved from /plugins/gogoga/ to its own page.
  redirects: { "/plugins/gogoga/": "/theme/", "/en/plugins/gogoga/": "/en/theme/" },
});
