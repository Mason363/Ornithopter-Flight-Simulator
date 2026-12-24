import { defineConfig, type Plugin } from "vite";

/** Puts scripts and styles into the page itself: one file that opens without a server or a network. */
function oneFile(): Plugin {
  return {
    name: "one-file",
    enforce: "post",
    generateBundle(_, bundle) {
      const page = Object.values(bundle).find((f) => f.fileName.endsWith(".html"));
      if (page?.type !== "asset") return;
      let html = String(page.source);
      for (const f of Object.values(bundle)) {
        const name = f.fileName
          .split("/")
          .pop()!
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (f.type === "chunk") {
          const code = f.code.replace(/<\/script/g, "<\\/script");
          html = html.replace(new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`), "");
          html = html.replace("</body>", () => `<script type="module">${code}</script></body>`);
          delete bundle[f.fileName];
        } else if (f.fileName.endsWith(".css")) {
          html = html.replace(
            new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`),
            () => `<style>${String(f.source)}</style>`,
          );
          delete bundle[f.fileName];
        }
      }
      page.source = html;
      page.fileName = "ornithopter-flight-simulator.html";
    },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === "single";
  return {
    base: "./",
    plugins: single ? [oneFile()] : [],
    build: {
      target: "es2022",
      outDir: single ? "dist/offline" : "dist/web",
      assetsInlineLimit: single ? Number.MAX_SAFE_INTEGER : 4096,
      chunkSizeWarningLimit: 1500,
    },
    test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000 },
  };
});
