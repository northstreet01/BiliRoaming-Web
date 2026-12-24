import { build } from "vite";
import vue from "@vitejs/plugin-vue";
await build({
  plugins: [vue()],
  build: { rollupOptions: { input: ["options.html", "popup.html"] } },
});
for (const entry of ["home", "bridge"])
  await build({
    publicDir: false,
    build: {
      emptyOutDir: false,
      lib: {
        entry: `src/${entry}.ts`,
        name: `BiliRoaming_${entry}`,
        formats: ["iife"],
        fileName: () => `${entry}.js`,
      },
    },
  });
