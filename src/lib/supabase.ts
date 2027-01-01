import { createClient } from "@supabase/supabase-js";

/**
 * Supabase 云端同步的客户端。
 *
 * ⚠️ 这里的 key 是 **publishable / anon（可公开）key**，Supabase 设计上就允许放前端、
 * 进仓库也安全——真正保护数据的是数据库的行级安全策略（本项目档位 A：公开可读写）。
 * **绝不要**把 service_role / secret key 放进这里或任何前端代码。
 *
 * 个人 API Key（如将来接 AI Agent 用的 Anthropic key）也**绝不**放这里——
 * 那类 key 只在运行时由用户填、存本机 localStorage，见 CLAUDE.md「云端同步方案」。
 */
export const SUPABASE_URL = "https://mqzvjrhfvjjuanjkwfsw.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lnEmC16u5sk2ylhzpBx1rg_l3VQQCb0";

/**
 * 服务器时间 − 本机时间（毫秒）。null＝这次会话还没从响应头里读到过。
 *
 * 同步要靠它认「未来的时间戳」（见 syncTable.ts）：本机时钟可能是错的，不能自己当裁判。
 * 每个响应都带 `Date` 头（接口把它列在允许页面读取的响应头里），顺手记下来，不为这个多发请求。
 */
let serverOffsetMs: number | null = null;

const fetchNotingServerTime: typeof fetch = async (input, init) => {
  // 这里的 fetch 是调用那一刻的全局 fetch，不在模块加载时抓住——验收用的写入沙箱要能换掉它
  const res = await fetch(input, init);
  const at = Date.parse(res.headers.get("date") ?? "");
  if (!Number.isNaN(at)) serverOffsetMs = at - Date.now();
  return res;
};

/** 服务器此刻的时间（毫秒）；还没读到过就是 null */
export function serverNowMs(): number | null {
  return serverOffsetMs === null ? null : Date.now() + serverOffsetMs;
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false },
  global: { fetch: fetchNotingServerTime },
});
