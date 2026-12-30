import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import fs from "node:fs";

/**
 * 把 Pyodide（浏览器里的 Python）的五个文件放到站内 `pyodide/` 下：代码练习用。
 * ⚠️ 刻意不走 CDN：国内连国外 CDN 时好时坏，而能打开这个站就一定能拿到同一个域名下的文件。
 * 升级＝改 package.json 的版本，文件跟着 node_modules 走，不进仓库。
 */
const PY_FILES: Record<string, string> = {
  "pyodide.mjs": "text/javascript",
  "pyodide.asm.mjs": "text/javascript",
  "pyodide.asm.wasm": "application/wasm",
  "python_stdlib.zip": "application/zip",
  "pyodide-lock.json": "application/json",
};
function pyodideAssets(): Plugin {
  const file = (n: string) => path.resolve(__dirname, "node_modules/pyodide", n);
  return {
    name: "pyodide-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const n = (req.url ?? "").split("?")[0].match(/\/pyodide\/([^/]+)$/)?.[1];
        if (!n || !PY_FILES[n]) return next();
        res.setHeader("Content-Type", PY_FILES[n]);
        fs.createReadStream(file(n)).pipe(res);
      });
    },
    generateBundle() {
      for (const n of Object.keys(PY_FILES)) {
        this.emitFile({ type: "asset", fileName: `pyodide/${n}`, source: fs.readFileSync(file(n)) });
      }
    },
  };
}

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  // GitHub Pages 部署在 /life-dashboard/ 子路径下；本地和 Tauri 用根路径
  base: process.env.GHPAGES ? "/life-dashboard/" : "/",
  plugins: [react(), tailwindcss(), pyodideAssets()],
  // 代码练习的 Python 跑在 module worker 里（里面有动态 import）
  worker: { format: "es" as const },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
