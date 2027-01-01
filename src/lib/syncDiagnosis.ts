import { SUPABASE_URL } from "./supabase";
import { LAND_ERR } from "./syncTable";

/**
 * 同步失败的自诊断（2026-12-22）。
 *
 * **为什么要有**：同步出问题时，横幅原来只会说「有 15 张表没能同步」加一句原始报错。
 * 两次真实事故里她的第一反应都是「怎么跑」——以为要跑 SQL：
 *   · 11/30 全部 15 张表挂 ＝ Supabase 项目被自动暂停，要去控制台点 Resume；
 *   · 12/15 全部 15 张表挂 ＝ 实例没醒（HTTP 526），打开控制台看一眼就好了。
 * 两次都跟 SQL 无关，而我每次都要靠 curl + 三个公共 DNS 才分得清。
 * 判据其实很机械：**挂一两张＝那张表的事（缺字段/没建表），全挂＝连接层的事**——
 * 那就让 app 自己判、自己说该做什么，别再让她转述、让我去猜。
 *
 * ⚠️ 纯判断，不改任何数据、不重试同步。唯一的副作用是「全挂」时发两个探测请求。
 */

export type SyncProblem =
  | "offline" // 这台设备没联网
  | "unreachable" // 有网，但到不了 Supabase（被当前网络挡了）
  | "paused" // 项目地址解析不到：多半被自动暂停
  | "asleep" // 项目有回应但接口全报错：没醒 / 维护
  | "column" // 云端缺字段
  | "table" // 云端没建这张表
  | "denied" // 权限
  | "local" // 云端有几行存不进这台设备（必填列是空的、两行撞了唯一约束又合并不了）
  | "flaky" // 个别表这次没连上，会自动重试
  | "pending" // 这一轮还没跑完，已经有表没连上——先别下结论
  | "unknown";

export interface SyncVerdict {
  problem: SyncProblem;
  /** info＝不用她做什么；warn＝要她动手 */
  level: "info" | "warn";
  /** 一句话结论 */
  title: string;
  /** 她现在该做什么（或者明确说不用做什么） */
  action: string;
  /** 给不给「打开 Supabase 控制台」的按钮 */
  dashboard: boolean;
  /** 原始报错（截断），给 Claude 看的 */
  raw: string;
}

export interface SyncFail {
  table: string;
  message: string;
}

/** Supabase 控制台里这个项目的地址（项目名取自 API 域名的第一段） */
export const SUPABASE_DASHBOARD_URL = `https://supabase.com/dashboard/project/${new URL(SUPABASE_URL).hostname.split(".")[0]}`;

type Cls = "column" | "table" | "denied" | "local" | "network" | "other";

/** 一条报错属于哪一类。⚠️ 先判 column：缺字段的报错里也带 "schema cache"，放后面会被当成缺表 */
export function classifyMessage(msg: string): Cls {
  const m = msg.toLowerCase();
  if (/column/.test(m) && /(could not find|does not exist|pgrst204|42703)/.test(m)) return "column";
  if (/(could not find the table|relation .* does not exist|pgrst205|42p01)/.test(m)) return "table";
  if (/(permission denied|row-level security|jwt|invalid api key|unauthorized|forbidden)/.test(m)) return "denied";
  // 排在 network 前面：这类报错后面跟着本地库的原话，里面可能碰巧有三位数字
  if (msg.includes(LAND_ERR)) return "local";
  if (
    m.trim() === "" ||
    /(failed to fetch|networkerror|load failed|fetch failed|network request failed|timed? ?out|gateway|service unavailable|ssl|\b5\d\d\b)/.test(m)
  )
    return "network";
  return "other";
}

/** 从缺字段的报错里抠出列名（"Could not find the 'valid_from' column of 'plan_items'…"） */
export function missingColumn(msg: string): string | null {
  const a = msg.match(/'([\w.]+)' column/i);
  if (a) return a[1];
  const b = msg.match(/column "?([\w.]+)"? (?:of relation [^ ]+ )?does not exist/i);
  return b ? b[1] : null;
}

/** 这条报错是不是「没连上」那一类（而不是表结构/权限的事） */
function isSoft(f: SyncFail): boolean {
  const c = classifyMessage(f.message);
  return c === "network" || c === "other";
}

/**
 * 是不是「连接层」的问题：绝大多数表都挂了，而且没有一条是结构性报错。
 * ⚠️ 门槛是八成而不是全部：同步是逐表跑的，恢复的瞬间可能恰好有一两张表先通了。
 *
 * ⚠️⚠️ **这个判据只用来认「云端有回应但接口全挂」（asleep）**，别拿它当暂停/断网的前提
 * （第一版就是这么写的，线上一模拟就露馅）：请求**直接失败**时，底层库自己会带退避重试，
 * 一张表要 30 秒左右才判失败，15 张跑完一轮七八分钟。等「八成都挂」才下结论的话，
 * 这七八分钟里横幅一直在说「1 张表没连上，多半是网络抖了一下」——在真故障里这句话是错的。
 * 所以暂停/断网/被挡改成**看探测结果**：项目地址到不了，就是到不了，不用等别的表陪它挂。
 */
export function isConnectionLevel(fails: SyncFail[], total: number): boolean {
  if (fails.length < Math.max(2, Math.ceil(total * 0.8))) return false;
  return fails.every(isSoft);
}

const LOCAL_SAFE = "这期间的改动存在这台设备上，恢复后自动同步。";

/** 断网：不是故障，只是告诉她现在记的东西先留在这台设备上 */
const offlineVerdict = (raw: string): SyncVerdict => ({
  problem: "offline",
  level: "info",
  title: "这台设备现在没联网",
  action: `不用做什么，照常用。${LOCAL_SAFE}`,
  dashboard: false,
  raw,
});

/**
 * 出结论。`probe`：project＝项目自己的地址有没有回应，internet＝supabase.com 到不到得了
 * （null＝没探）；syncing＝这一轮同步还在跑。
 */
export function diagnose(
  fails: SyncFail[],
  total: number,
  probe: { online: boolean; project: boolean | null; internet: boolean | null; syncing: boolean },
): SyncVerdict | null {
  // 断网时同步根本不会跑（见 runSync），所以没有失败记录也要能说出「没联网」
  if (fails.length === 0) return probe.online ? null : offlineVerdict("");
  const rawOf = (f: SyncFail) => `${f.table}: ${f.message}`.slice(0, 160);
  const soft = fails.filter(isSoft);

  // ① 有表没连上，而且探测说项目地址确实到不了 ⇒ 连接层，**不管已经挂了几张**
  if (soft.length > 0 && (!probe.online || probe.project === false)) {
    const raw = rawOf(soft[0]);
    if (!probe.online) return offlineVerdict(raw);
    if (probe.internet === true)
      return {
        problem: "paused",
        level: "warn",
        title: "云端连不上，项目地址解析不到——多半是 Supabase 项目被自动暂停了",
        action: `打开 Supabase 控制台，页面写着 paused 就点 Resume project（别点 Upgrade to Pro）。不用跑 SQL，数据不会丢。${LOCAL_SAFE}`,
        dashboard: true,
        raw,
      };
    return {
      problem: "unreachable",
      level: "warn",
      title: "这台设备的网络到不了 Supabase",
      action: `别的网站能开的话，是当前网络把它挡了（公司网络、代理）：换个网络，或等一会儿。不用跑 SQL。${LOCAL_SAFE}`,
      dashboard: false,
      raw,
    };
  }

  // ② 项目地址有回应，但绝大多数表都挂了 ⇒ 实例没醒 / 维护
  if (isConnectionLevel(fails, total)) {
    const raw = rawOf(fails[0]);
    return {
      problem: "asleep",
      level: "warn",
      title: `云端有回应，但接口全部报错（${fails.length} 张表）——多半是实例没醒或在维护`,
      action: `打开 Supabase 控制台看一眼，通常就醒了；或者等几分钟。不用跑 SQL，数据不会丢。${LOCAL_SAFE}`,
      dashboard: true,
      raw,
    };
  }

  // 不是连接层 ⇒ 是某几张表自己的事。结构性的优先说（那是要她动手的），网络抖动排最后
  const by = (c: Cls) => fails.filter((f) => classifyMessage(f.message) === c);
  const more = (n: number) => (fails.length > n ? `（另有 ${fails.length - n} 张表也没同步上）` : "");
  const cols = by("column");
  if (cols.length)
    return {
      problem: "column",
      level: "warn",
      title: `云端缺字段：${cols.map((f) => `${f.table} 缺 ${missingColumn(f.message) ?? "?"}`).join("、")}${more(cols.length)}`,
      action: "把这一行原样发给 Claude，要一句 alter table，到 Supabase 控制台的 SQL Editor 里跑。跑之前，这几张表的改动只存在这台设备上。",
      dashboard: true,
      raw: rawOf(cols[0]),
    };
  const tabs = by("table");
  if (tabs.length)
    return {
      problem: "table",
      level: "warn",
      title: `云端还没有这张表：${tabs.map((f) => f.table).join("、")}${more(tabs.length)}`,
      action: "把这一行发给 Claude 要建表 SQL，到 Supabase 控制台的 SQL Editor 里跑。跑之前，这张表的内容只存在这台设备上。",
      dashboard: true,
      raw: rawOf(tabs[0]),
    };
  const den = by("denied");
  if (den.length)
    return {
      problem: "denied",
      level: "warn",
      title: `云端拒绝了读写：${den.map((f) => f.table).join("、")}${more(den.length)}`,
      action: "把这一行和下面的原始报错发给 Claude。",
      dashboard: false,
      raw: rawOf(den[0]),
    };
  const loc = by("local");
  if (loc.length)
    return {
      problem: "local",
      level: "warn",
      title: `云端有几行存不进这台设备：${loc.map((f) => f.table).join("、")}${more(loc.length)}`,
      action: "把这一行和下面的原始报错发给 Claude。这几张表其余的行照常同步，这台设备上的改动也照常上传。",
      dashboard: false,
      raw: rawOf(loc[0]),
    };
  const other = by("other");
  if (other.length)
    return {
      problem: "unknown",
      level: "warn",
      title: `${other.map((f) => f.table).join("、")} 没能同步到云端${more(other.length)}`,
      action: "这种报错我没见过——把下面的原始报错发给 Claude。改动目前只存在这台设备上。",
      dashboard: false,
      raw: rawOf(other[0]),
    };
  // 这一轮还没跑完：现在说「网络抖了一下」为时过早（后面的表可能接着挂），先如实说在等
  if (probe.syncing)
    return {
      problem: "pending",
      level: "info",
      title: `正在同步，已有 ${fails.length} 张表没连上（${fails.map((f) => f.table).join("、")}）`,
      action: "还在重试，这一轮跑完这里会给出结论，现在不用做什么。",
      dashboard: false,
      raw: rawOf(fails[0]),
    };
  return {
    problem: "flaky",
    level: "info",
    title: `${fails.length} 张表这次没连上（${fails.map((f) => f.table).join("、")}）`,
    action: "多半是网络抖了一下，30 秒内会自动重试，不用做什么。",
    dashboard: false,
    raw: rawOf(fails[0]),
  };
}

/**
 * 这个地址到不到得了。`no-cors` 拿到的是看不见内容的响应，但**只要服务器答了话就算到得了**
 * （401、526 都算）；DNS 解析不到、连不上才会抛错。这正好是手工排查时
 * 「不带 key 请求返回 401＝服务器在；NXDOMAIN＝地址没了」那一步。
 */
async function reachable(url: string): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    await fetch(url, { mode: "no-cors", cache: "no-store", referrerPolicy: "no-referrer", signal: ctl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 给横幅用：拿失败列表出结论。
 * 只要有表是「没连上」那一类、且设备自认为在线，就发探测（两个小请求）；
 * 全是结构性报错、或者没有失败时，零请求。
 */
export async function assessSync(fails: SyncFail[], total: number, syncing: boolean): Promise<SyncVerdict | null> {
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  if (fails.length === 0 && online) return null;
  if (!online || !fails.some(isSoft)) return diagnose(fails, total, { online, project: null, internet: null, syncing });
  const [project, internet] = await Promise.all([
    reachable(`${SUPABASE_URL}/rest/v1/`),
    reachable("https://supabase.com/favicon.ico"),
  ]);
  return diagnose(fails, total, { online, project, internet, syncing });
}
