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
 * ⚠️ 清单里只有内容不会变的文件（文件名带哈希、目录名带版本）和图标，没有 index.html。
 *    **页面本身（index.html）单独处理、最后才存**（2027-01-01）：存在「站点根」这个地址名下，
 *    而且要等它引用的脚本、样式都在设备上了才存——页面先存下、它要的文件没到齐，断网打开就是白屏。
 *    平时由 service worker 在每次联网打开时这么存；第一次访问时页面不归它管，由这里补上。
 * ⚠️ 顺序不能乱：**清单存全 → 存页面 → 才清旧版本的文件**。存着的页面还是上一版的时候把上一版的文件清了，
 *    断网打开同样是白屏。
 * ⚠️ CACHE 的名字和 public/sw.js 里那个必须一致。
 */
const CACHE = "pwt-shell-v1";

export interface OfflineState {
  /** desktop＝桌面版，文件本来就在本机；unsupported＝这个环境存不了；unknown＝拿不到清单（多半是断网且从没存过） */
  kind: "ok" | "desktop" | "unsupported" | "unknown";
  /** 清单里的文件数 + 1（页面本身也算一个） */
  total: number;
  cached: number;
}

function env(): "ok" | "desktop" | "unsupported" {
  if ("__TAURI_INTERNALS__" in window) return "desktop";
  if (!import.meta.env.PROD || !("caches" in window) || !("serviceWorker" in navigator)) return "unsupported";
  return "ok";
}

/** 站点根的地址，也是 service worker 的作用域。页面本身就存在这个地址名下（sw.js 的 root()） */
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

/** 页面（index.html）引用的 assets/ 下的文件：入口脚本、样式、预加载。sw.js 的 shellRefs 是同一个判断 */
function pageRefs(html: string, b: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) {
    try {
      const u = new URL(m[1], b);
      if (u.origin === location.origin && u.pathname.includes("/assets/")) out.add(u.href);
    } catch {
      /* 不是地址，跳过 */
    }
  }
  return [...out];
}

/** 存着的那份页面靠 `have` 里的文件跑不跑得起来：有这一份，而且它引用的文件都在 `have` 里 */
async function pageUsable(cache: Cache, b: string, have: ReadonlySet<string>): Promise<boolean> {
  const hit = await cache.match(b, { ignoreVary: true });
  if (!hit) return false;
  const refs = pageRefs(await hit.text(), b);
  return refs.length > 0 && refs.every((u) => have.has(u));
}

/**
 * 从网络取现在这一版的页面存下来。它引用的文件必须都在这一版的清单里：
 * 对不上＝取清单和取页面之间正好发了版（或者断网、拿到的是存着的旧页面），这次不存，下一轮再来。
 * 一个 assets/ 下的文件都没引用＝拿到的不是这个应用的页面，同样不存。
 */
async function storePage(cache: Cache, b: string, want: ReadonlySet<string>): Promise<boolean> {
  try {
    const res = await fetch(b, { cache: "no-store" });
    if (!res.ok || res.redirected) return false;
    const copy = res.clone();
    const refs = pageRefs(await res.text(), b);
    if (refs.length === 0 || !refs.every((u) => want.has(u))) return false;
    await cache.put(b, copy);
    return true;
  } catch {
    return false;
  }
}

/** 只看不存：这台设备存好了多少。页面本身也算一个，没有它断网根本打不开 */
export async function offlineState(): Promise<OfflineState> {
  const kind = env();
  if (kind !== "ok") return { kind, total: 0, cached: 0 };
  try {
    const [want, have] = await Promise.all([wanted(), cachedUrls()]);
    const page = await pageUsable(await caches.open(CACHE), base(), have);
    return { kind: "ok", total: want.length + 1, cached: want.filter((u) => have.has(u)).length + (page ? 1 : 0) };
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
  const b = base();
  const cache = await caches.open(CACHE);
  const have = await cachedUrls();
  let cached = 0;
  let failed = 0;
  // 一个一个来：不跟页面自己的请求（同步、读库）抢网
  for (const u of want) {
    if (have.has(u)) {
      cached++;
      continue;
    }
    try {
      const res = await fetch(u);
      // 404 之类的不存、不算数，接着存别的
      if (res.ok && !res.redirected) {
        await cache.put(u, res);
        cached++;
      }
      failed = 0;
    } catch {
      // 单独一个失败（连接断了一下）不放弃整批；连着两个都失败＝网断了，或者这台设备存不下了——下次打开接着存
      if (++failed >= 2) break;
    }
  }
  // 页面本身最后存。current＝存着的页面就是清单这一版的（它引用的文件都在清单里，而清单已经存全）
  const wantSet = new Set(want);
  const current = cached === want.length && ((await pageUsable(cache, b, wantSet)) || (await storePage(cache, b, wantSet)));
  // 清旧版本的文件。三个条件都满足才清：这一版已经存全；存着的页面已经换成这一版
  // （还是上一版的话，清了它的文件，断网打开就是白屏）；正在跑的页面就是这一版
  // （弱网时可能先拿到上一版的页面，那时把上一版的文件删了，它还没加载的部分就再也拿不到）
  const running = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => s.src);
  if (current && running.some((s) => wantSet.has(s))) {
    for (const u of have) {
      if (!wantSet.has(u) && /\/(assets|pyodide[^/]*)\//.test(new URL(u).pathname)) await cache.delete(u);
    }
  }
  // 没存全时，存着的可能是上一版的页面：它要的文件还都在，断网照样打得开，也算数
  const page = current || (await pageUsable(cache, b, await cachedUrls()));
  return { kind: "ok", total: want.length + 1, cached: cached + (page ? 1 : 0) };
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

/**
 * 浏览器答没答应长期保留这个站的数据（本地库在 localStorage，离线文件在 Cache）。
 * 启动时 main.tsx 会用 `navigator.storage.persist()` 请求一次；给不给由浏览器自己定，这里只读结果。
 * yes＝答应了；no＝没答应，长时间不来它可能自己清掉（Safari 对 7 天没访问的站会这么做）；unknown＝这个浏览器查不到。
 * ⚠️ 即使是 yes 也不是保证：手动清浏览器数据、删掉主屏幕图标照样会没。文案别写成「不会丢」。
 */
export async function storageKept(): Promise<"yes" | "no" | "unknown"> {
  try {
    // 旧浏览器、非 https 的页面没有这个接口，拿到的不是布尔值
    const kept: unknown = await navigator.storage?.persisted?.();
    return typeof kept === "boolean" ? (kept ? "yes" : "no") : "unknown";
  } catch {
    return "unknown";
  }
}
