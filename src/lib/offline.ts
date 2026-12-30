/**
 * 离线可用：把外壳要用的文件在这台设备上存好（2026-12-30）。
 *
 * 数据一直在本地库里，断网时缺的只是「程序本身」。service worker 只会存**用到过的**文件，
 * 所以发版之后没点开过的功能（最典型：代码练习的 Python，约 12 MB）断网时打不开。
 * 这里在页面空闲时按构建产出的清单 `precache.json`（vite.config.ts 的 precacheList 生成）
 * 把还没存的补齐，并清掉旧版本留下的文件。
 *
 * ⚠️ 为什么不放在 service worker 里做：sw.js 的内容不随发版变化，浏览器就不会重装它，
 *    写在它里面的清单永远是旧的。页面每次打开都会拿到最新的清单。
 * ⚠️ 只存内容不会变的文件（文件名带哈希、目录名带版本）和图标；index.html 不在清单里——
 *    它由 service worker 在每次联网打开时更新。
 * ⚠️ CACHE 的名字和 public/sw.js 里那个必须一致。
 */
const CACHE = "pwt-shell-v1";

export interface OfflineState {
  /** desktop＝桌面版，文件本来就在本机；unsupported＝这个环境存不了；unknown＝拿不到清单（多半是断网且从没存过） */
  kind: "ok" | "desktop" | "unsupported" | "unknown";
  total: number;
  cached: number;
}

function env(): "ok" | "desktop" | "unsupported" {
  if ("__TAURI_INTERNALS__" in window) return "desktop";
  if (!import.meta.env.PROD || !("caches" in window) || !("serviceWorker" in navigator)) return "unsupported";
  return "ok";
}

const base = () => new URL(import.meta.env.BASE_URL, document.baseURI).href;

/** 这一版要存的全部地址。断网时由 service worker 给出上次存下的清单 */
async function wanted(): Promise<string[]> {
  const b = base();
  const res = await fetch(`${b}precache.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`precache.json ${res.status}`);
  const j = (await res.json()) as { files?: string[] };
  return (j.files ?? []).map((f) => new URL(f, b).href);
}

async function cachedUrls(): Promise<Set<string>> {
  const c = await caches.open(CACHE);
  return new Set((await c.keys()).map((r) => r.url));
}

/** 只看不存：这台设备存好了多少 */
export async function offlineState(): Promise<OfflineState> {
  const kind = env();
  if (kind !== "ok") return { kind, total: 0, cached: 0 };
  try {
    const [want, have] = await Promise.all([wanted(), cachedUrls()]);
    return { kind: "ok", total: want.length, cached: want.filter((u) => have.has(u)).length };
  } catch {
    return { kind: "unknown", total: 0, cached: 0 };
  }
}

async function doWarm(): Promise<OfflineState> {
  const kind = env();
  if (kind !== "ok") return { kind, total: 0, cached: 0 };
  let want: string[];
  try {
    want = await wanted();
  } catch {
    return { kind: "unknown", total: 0, cached: 0 };
  }
  const cache = await caches.open(CACHE);
  const have = await cachedUrls();
  let cached = 0;
  // 一个一个来：不跟页面自己的请求（同步、读库）抢网
  for (const u of want) {
    if (have.has(u)) {
      cached++;
      continue;
    }
    try {
      const res = await fetch(u);
      if (res.ok && !res.redirected) {
        await cache.put(u, res);
        cached++;
      }
    } catch {
      break; // 网断了，或者这台设备存不下了——下次打开接着存
    }
  }
  // 清旧版本的文件。只在两个条件都满足时清：这一版已经存全；正在跑的页面就是这一版
  // （弱网时可能先拿到上一版的页面，那时把上一版的文件删了，它还没加载的部分就再也拿不到）
  const running = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => s.src);
  if (cached === want.length && running.some((s) => want.includes(s))) {
    const keep = new Set(want);
    for (const u of have) {
      if (!keep.has(u) && /\/(assets|pyodide[^/]*)\//.test(new URL(u).pathname)) await cache.delete(u);
    }
  }
  return { kind: "ok", total: want.length, cached };
}

let warming: Promise<OfflineState> | null = null;

/** 把还没存的补齐。同一时间只跑一轮 */
export function warmOffline(): Promise<OfflineState> {
  if (!warming) {
    warming = doWarm().finally(() => {
      warming = null;
    });
  }
  return warming;
}
