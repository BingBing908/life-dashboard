/* 极简 service worker——存在的理由有两个，别往里加花样：
 *
 * ① **安卓 Chrome 的「安装应用」要求站点有一个带 fetch 处理器的 SW**，没有就只能
 *    「添加到主屏幕」做成快捷方式，不是独立 app（iOS 不看这个，它只认 apple-mobile-web-app-capable）。
 * ② 离线可用：她的数据本来就在本地 SQLite/sql.js 里，缺的只是外壳。
 *
 * ⚠️⚠️ **缓存策略必须是「HTML 走网络优先、内容不会变的文件才走缓存优先」**，别图省事全缓存：
 * Vite 产出的 assets/xxx-<hash>.js 文件名带内容哈希、改了就换名，缓存它们永远不会给出旧代码；
 * 而 index.html 名字不变，一旦缓存优先，她就会**一直打开旧版本的 app**——
 * 这对一个每天都在改的工具是最糟的 bug，而且极难察觉（她会以为我没发版）。
 *
 * 2026-12-30「离线可用」加的三样：
 * · `pyodide-<版本>/` 也算内容不会变的（目录名带版本号，升级就换目录），缓存优先。
 * · 打开页面时网络 4 秒没回应 ⇒ 先给上次存下的那份（弱网、电梯里不再白屏干等）；
 *   网络那边照常跑完并更新缓存，所以最多落后一次打开。**别把这 4 秒改成 0**，那就成了缓存优先。
 * · 这里**不负责预存**。「要存哪些文件」由页面按构建时生成的 precache.json 去存（src/lib/offline.ts）——
 *   sw.js 的内容不随发版变化，浏览器不会重装它，清单写在这里面永远是旧的。
 *
 * ⚠️ CACHE 这个名字 src/lib/offline.ts 里也写了一份，改名要两边一起改。
 */
const CACHE = "pwt-shell-v1";
const NAV_TIMEOUT_MS = 4000;

self.addEventListener("install", (e) => {
  // 新版本立刻接管，不要等所有标签页关掉——否则她刷新了还是旧的
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

/** 文件名（或目录名）里带着版本的＝内容不可变 */
function isImmutable(pathname) {
  return /\/assets\/.+-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(pathname) || /\/pyodide-[^/]+\/[^/]+$/.test(pathname);
}

/** 存一份。跳转得来的响应不存：拿它去回应「打开页面」的请求，浏览器会直接报错 */
function store(req, res) {
  if (!res.ok || res.redirected) return Promise.resolve();
  const copy = res.clone();
  return caches
    .open(CACHE)
    .then((c) => c.put(req, copy))
    .catch(() => {});
}

const cached = (key) => caches.match(key, { ignoreVary: true });

/** 让 SW 活到 p 结束。事件已经收尾时 waitUntil 会抛错——存不存得上是次要的，不能因此把请求弄失败 */
function keep(e, p) {
  try {
    e.waitUntil(p);
  } catch {
    /* 来不及就算了 */
  }
}

function networkFirst(e, req) {
  const nav = req.mode === "navigate";
  // 打开页面时，找不到这个确切地址就退到站点根（带了查询串、或写了 index.html 的情况）
  const fromCache = () => cached(req).then((hit) => hit ?? (nav ? cached(self.registration.scope) : undefined));
  const net = fetch(req).then((res) => {
    keep(e, store(req, res));
    return res;
  });
  if (!nav) return net.catch(() => fromCache().then((hit) => hit ?? Response.error()));

  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    const timer = setTimeout(() => fromCache().then((hit) => hit && done(hit)), NAV_TIMEOUT_MS);
    net.then(
      (res) => {
        clearTimeout(timer);
        // 服务器自己出毛病（5xx）时也先给存着的那份
        if (res.status >= 500) fromCache().then((hit) => done(hit ?? res));
        else done(res);
      },
      () => {
        clearTimeout(timer);
        fromCache().then((hit) => done(hit ?? Response.error()));
      },
    );
    // 超时先回了缓存之后，网络那边继续跑完、把新的存下来
    keep(e, net.catch(() => {}));
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // 只管自己这个源；Supabase 的请求一律放行，绝不缓存（缓存了会读到过期数据）
  if (url.origin !== self.location.origin) return;

  if (isImmutable(url.pathname)) {
    e.respondWith(
      cached(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            keep(e, store(req, res));
            return res;
          }),
      ),
    );
    return;
  }

  // 其余（index.html / precache.json / manifest / 图标）＝网络优先，断网才回落到缓存
  e.respondWith(networkFirst(e, req));
});
