import { RUNNER_PY } from "./runnerPy";

/**
 * Python 跑在 worker 里：她写出死循环时页面不会跟着卡死，主线程还能把 worker 杀掉重来。
 * Pyodide 的文件由 vite.config.ts 的 pyodideAssets 插件放在站内 `pyodide-<版本>/` 下（**不走 CDN**）。
 */
interface Py {
  runPython(code: string): unknown;
  globals: { get(name: string): unknown };
}

const ctx = self as unknown as {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
};

let lab: ((payload: string) => string) | null = null;

ctx.onmessage = async (e) => {
  const m = e.data as { type: "init"; base: string } | { type: "run"; id: number; payload: string };
  if (m.type === "init") {
    try {
      const mod = (await import(/* @vite-ignore */ `${m.base}pyodide.mjs`)) as {
        loadPyodide(o: { indexURL: string }): Promise<Py>;
      };
      const py = await mod.loadPyodide({ indexURL: m.base });
      py.runPython(RUNNER_PY);
      lab = py.globals.get("lab") as (payload: string) => string;
      ctx.postMessage({ type: "ready" });
    } catch (err) {
      ctx.postMessage({ type: "fail", message: String(err) });
    }
    return;
  }
  try {
    if (!lab) throw new Error("Python 还没加载好");
    ctx.postMessage({ type: "result", id: m.id, json: lab(m.payload) });
  } catch (err) {
    ctx.postMessage({ type: "error", id: m.id, message: String(err) });
  }
};
