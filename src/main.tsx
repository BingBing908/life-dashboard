import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { warmOffline } from "./lib/offline";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

/**
 * 注册 service worker。
 *
 * ⚠️ 为什么要有：**安卓 Chrome 的「安装应用」要求站点有一个带 fetch 处理器的 SW**，
 * 没有就只能「添加到主屏幕」做成快捷方式，不是独立 app。策略和坑都写在 `public/sw.js` 顶部。
 * ⚠️ Tauri 里不注册（桌面壳子本来就是本地文件，SW 只会添乱）；dev 也不注册，
 * 免得缓存干扰热更新。
 */
if (import.meta.env.PROD && !("__TAURI_INTERNALS__" in window)) {
  window.addEventListener("load", () => {
    // 请浏览器长期保留这个站的数据（本地库在 localStorage，离线文件在 Cache）：不请求的话，
    // 空间紧张、或者很久没来（Safari 是 7 天）时浏览器可以自己清掉。每次启动请求一次；
    // 给不给由浏览器定，结果在备份页能看到（lib/offline.ts 的 storageKept）。
    // 本地库不靠 service worker，所以这一句放在下面那道判断前面
    void navigator.storage?.persist?.()?.catch(() => {});
    if (!("serviceWorker" in navigator)) return;
    // BASE_URL 在 GitHub Pages 上是 /life-dashboard/，SW 的作用域跟着它走
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch((e) => console.warn("[sw] 注册失败（不影响使用）：", e));
    // 离线要用的文件：等首屏和第一轮同步忙完再存；开了「省流量」的设备不主动下（备份页里可以手动存）
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (!saveData) window.setTimeout(() => void warmOffline().catch(() => {}), 8000);
  });
}
