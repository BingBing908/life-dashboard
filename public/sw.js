/* 极简 service worker——存在的理由有两个，别往里加花样：
 *
 * ① **安卓 Chrome 的「安装应用」要求站点有一个带 fetch 处理器的 SW**，没有就只能
 *    「添加到主屏幕」做成快捷方式，不是独立 app（iOS 不看这个，它只认 apple-mobile-web-app-capable）。
 * ② 离线可用：数据本来就在本地 SQLite/sql.js 里，缺的只是外壳。
 *
 * ⚠️⚠️ **缓存策略必须是「HTML 走网络优先、内容不会变的文件才走缓存优先」**，别图省事全缓存：
 * Vite 产出的 assets/xxx-<hash>.js 文件名带内容哈希、改了就换名，缓存它们永远不会给出旧代码；
 * 而 index.html 名字不变，一旦缓存优先，就会**一直打开旧版本的 app**——
 * 这对一个每天都在改的工具是最糟的 bug，而且极难察觉（看起来像是没发版）。
 *
 * 2026-12-30「离线可用」加的三样：
 * · pyodide-<版本>/ 也算内容不会变的（目录名带版本号，升级就换目录），缓存优先。
 * · 打开页面时网络 4 秒没回应 ⇒ 先给上次存下的那份（弱网、电梯里不再白屏干等）；
 *   网络那边照常跑完并更新缓存，所以最多落后一次打开。**别把这 4 秒改成 0**，那就成了缓存优先。
 *   存着的那份还没有（第一次来就遇上弱网）⇒ 什么都不做，接着等网络。
 * · 这里**不负责预存**。「要存哪些文件」由页面按构建时生成的 precache.json 去存（src/lib/offline.ts）——
 *   sw.js 的内容不随发版变化，浏览器不会重装它，清单写在这里面永远是旧的。
 *
 * 2027-01-01 补的四个缺口：
 * · **页面本身只存在「站点根」这一个地址名下，而且要等它引用的脚本、样式都在设备上了才存**（commitShell）。
 *   原来是网络一回来就存：发版后新页面先进了缓存、它要的新文件还没下完就断网 ⇒ 下次断网打开是白屏，
 *   而原来存着的上一版本来是能用的。取不齐就不换，留着上一版。
 * · 网络给的是报错页（4xx、5xx）时也先给存着的那份。原来只认 5xx，
 *   站点临时下线（返回 404）的那段时间看到的是托管方的 404 页。
 * · 「打开页面」退回存着的那份，只对页面本身的地址（站点根、index.html）这么做；
 *   站内别的文件（比如第三方声明那个 txt）在新标签页打开时，断网就是打不开，不拿应用页面顶替。
 * · 清旧缓存只清自己起的名字（pwt- 开头）。github.io 一个域名下的几个站共用一套缓存，别的站的不能碰。
 *
 * ⚠️ CACHE 这个名字 src/lib/offline.ts 里也写了一份，改名要两边一起改。
 * ⚠️ 这个文件不经过编译，写错了构建不会报。改完逐行读一遍，再照 CLAUDE.md「离线外壳」说的办法实测。
 */
const CACHE = "pwt-shell-v1";
const NAV_TIMEOUT_MS = 4000;
/** 存页面之前等它引用的文件到齐：隔这么久看一眼，最多看这么多次（合计约 12 秒） */
const SETTLE_MS = 1500;
const SETTLE_TRIES = 8;

self.addEventListener("install", (e) => {
  // 新版本立刻接管，不要等所有标签页关掉——否则刷新了还是旧的。
  // 能这么做是因为这个文件里没有任何跟「哪一版」有关的东西：新旧 SW 用同一个缓存、同一套规则，中途换手不会给错文件
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      try {
        const names = await caches.keys();
        await Promise.all(names.filter((n) => n.startsWith("pwt-") && n !== CACHE).map((n) => caches.delete(n)));
      } catch {
        /* 清不掉旧的不碍事，别因此不接管页面 */
      }
      await self.clients.claim();
    })(),
  );
});

/** 站点根的地址（线上是 https://…/life-dashboard/）。页面本身就存在这个地址名下 */
const root = () => self.registration.scope;

/** 文件名（或目录名）里带着版本的＝内容不可变 */
function isImmutable(pathname) {
  return /\/assets\/.+-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(pathname) || /\/pyodide-[^/]+\/[^/]+$/.test(pathname);
}

/** 要的是不是页面本身：站点根，或者写明了 index.html。查询串不算数 */
function isShell(url) {
  const p = new URL(root()).pathname;
  return url.pathname === p || url.pathname === p + "index.html";
}

/** 只查自己这一个缓存。查的过程出错（存储被浏览器收走之类）当作没存，照常走网络 */
const cached = (key) => caches.match(key, { cacheName: CACHE, ignoreVary: true }).catch(() => undefined);

/** 存一份。报错页不存；跳转得来的响应也不存：拿它去回应「打开页面」的请求，浏览器会直接报错 */
function store(req, res) {
  if (!res.ok || res.redirected) return Promise.resolve();
  const copy = res.clone();
  return caches
    .open(CACHE)
    .then((c) => c.put(req, copy))
    .catch(() => {});
}

/** 让 SW 活到 p 结束。事件已经收尾时 waitUntil 会抛错——存不存得上是次要的，不能因此把请求弄失败 */
function keep(e, p) {
  try {
    e.waitUntil(p);
  } catch {
    /* 来不及就算了 */
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 页面里引用的、地址带版本的文件（入口脚本、样式、预加载）：页面靠它们才跑得起来 */
function shellRefs(html) {
  const out = new Set();
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) {
    let u;
    try {
      u = new URL(m[1], root());
    } catch {
      continue;
    }
    if (u.origin === self.location.origin && isImmutable(u.pathname)) out.add(u.href);
  }
  return [...out];
}

/**
 * 把刚从网络拿到的页面存下来，存在站点根的名下。存之前先确认它引用的文件都在设备上：
 * 页面自己马上会来要这几个文件（缓存优先那条路顺手就存下了），所以先等一会儿，别同一个文件下两遍；
 * 等不来（这一页没归 SW 管，或者这次给页面的是存着的旧版）就自己去取。有一个取不到就不存，留着上一版。
 */
async function commitShell(res) {
  if (!res.ok || res.redirected) return;
  const copy = res.clone();
  const refs = shellRefs(await res.text());
  // 一个带版本的文件都没引用＝这不是这个应用的页面（比如网络中途塞进来的登录页），不存
  if (refs.length === 0) return;
  const cache = await caches.open(CACHE);
  const lacking = async () => {
    const out = [];
    for (const u of refs) {
      if (!(await cache.match(u, { ignoreVary: true }))) out.push(u);
    }
    return out;
  };
  let lack = await lacking();
  for (let i = 0; i < SETTLE_TRIES && lack.length > 0; i++) {
    await wait(SETTLE_MS);
    lack = await lacking();
  }
  for (const u of lack) {
    const r = await fetch(u);
    if (!r.ok || r.redirected) return;
    await cache.put(u, r);
  }
  await cache.put(root(), copy);
}

/** 内容不会变的文件：存着就用存着的，没有才走网络并顺手存下。网络也拿不到就是拿不到，照实失败 */
function cacheFirst(e, req) {
  return cached(req).then(
    (hit) =>
      hit ??
      fetch(req).then((res) => {
        keep(e, store(req, res));
        return res;
      }),
  );
}

/**
 * 页面本身：网络优先。网络给不出能用的（断网、报错页、打开页面时 4 秒没回应）才给存着的那份；
 * 存着的也没有，就照网络的结果来——还在等的接着等，失败的照实失败。
 */
function shell(e, req) {
  const fromCache = () => cached(root());
  const net = fetch(req).then((res) => {
    keep(e, commitShell(res.clone()).catch(() => {}));
    return res;
  });
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    // 只有「打开页面」才抢这 4 秒。页面里的脚本来取这个地址（存离线文件时）要的是网络上现在那一版，等得起
    const timer = req.mode === "navigate" ? setTimeout(() => fromCache().then((hit) => hit && done(hit)), NAV_TIMEOUT_MS) : 0;
    net.then(
      (res) => {
        clearTimeout(timer);
        // 4xx、5xx 都算网络没给出能用的。跳转（status 是 0）原样交回去，由浏览器自己跟
        if (res.status >= 400) fromCache().then((hit) => done(hit ?? res));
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

/** 其余（precache.json / manifest / 图标 / 站内别的文件）：网络优先，断网或拿到报错页才回落到缓存 */
function networkFirst(e, req) {
  return fetch(req).then(
    (res) => {
      if (res.status >= 400) return cached(req).then((hit) => hit ?? res);
      keep(e, store(req, res));
      return res;
    },
    () => cached(req).then((hit) => hit ?? Response.error()),
  );
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // 只管自己这个站：别的源（Supabase 的请求一律放行，绝不缓存，缓存了会读到过期数据）
  // 和同一个域名下别的站的地址都不碰
  if (url.origin !== self.location.origin || !url.href.startsWith(root())) return;

  if (isImmutable(url.pathname)) e.respondWith(cacheFirst(e, req));
  else if (isShell(url)) e.respondWith(shell(e, req));
  else e.respondWith(networkFirst(e, req));
});
