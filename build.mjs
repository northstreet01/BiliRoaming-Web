import { build } from "vite";
import vue from "@vitejs/plugin-vue";
await build({
  plugins: [vue()],
  build: { rollupOptions: { input: ["options.html", "popup.html"] } },
});
await build({
  publicDir: false,
  build: {
    emptyOutDir: false,
    lib: {
      entry: "src/home.ts",
      name: "BiliRoamingHome",
      formats: ["iife"],
      fileName: () => "home.js",
    },
  },
});
