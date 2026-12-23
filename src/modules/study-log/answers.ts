import type { Entry } from "./data";

/**
 * 「答案集」的数据层（2026-12-22）：把散在各条目 `meta.homework` 里的批改汇成一份清单。
 *
 * **为什么要有**：她冲的是 3–4 月的面试，而她写过、被批改过的答案（Abuse 架构图、项目翻译、
 * 用户故事……）才是面试前真正要翻的材料——它们原先埋在 27 个条目各自的作业框里，
 * 不记得是哪天哪一条就翻不到。这里**只读、不复制**：单一来源仍是 `meta.homework`，
 * 批改更新了这里自动跟着变（「跨模块一律引用单一来源，别复印」同一条原则）。
 *
 * ⚠️ 纯函数，别在组件里重写解析。批改的小节名历史上并不统一
 * （【原文】/【我的答案】/【我的回答】；有的没有【批改 · X】），
 * 所以这里**只依赖两样最稳的东西**：`【批改 · X】` 里的字母档、`【一句话心法】` 整节。
 * 27 条存量里心法节 27/27 都有，分数 23/27 有。
 */
export interface Answer {
  entry: Entry;
  /** 整份批改原文（带行内标记，交给 RichText 渲染） */
  homework: string;
  /** 字母档分数；没打分、或写成别的形式（如「句式 D / 思考 A」）时为 null */
  grade: string | null;
  /** 【一句话心法】那一节；没有就是空串 */
  maxim: string;
  /** 条目自己的术语释义（批改里的 [[词]] 点开要用） */
  glossary: Record<string, string>;
  /** 「遮住重做」的记录，旧的在前（见 Redo） */
  redos: Redo[];
}

/**
 * 一次「遮住重做」（2026-12-23）。存在**这道题自己的** `meta.redo` 数组里——
 * 和批改同一个单一来源，不另建表。
 *
 * **为什么要有**：答案集是只读的，看完示范改写就结束了；而她的短板是表达，
 * 表达只有重新说一遍才会长进。重做＝只留题目，把当时的回答、批改、示范改写都遮住，
 * 写完再对照。
 *
 * ⚠️ 它**不参与** `entryDone`、不进复习队列——是她想练才练的东西，别变成又一笔欠账。
 * ⚠️ 我（Claude）给某一版写点评时写进那一条的 `fb`：**先 GET 整份 meta 再合并**（meta 覆盖铁律）。
 */
export interface Redo {
  /** 哪天写的（本地日期 YYYY-MM-DD） */
  on: string;
  text: string;
  /** Claude 对这一版的点评；她开口要批才会有 */
  fb?: string;
}

/** 每道题只留最近几版：meta 是整列同步的，别让它无限长 */
export const REDO_KEEP = 5;

function metaOf(e: Entry): Record<string, unknown> {
  try {
    const m = e.meta ? JSON.parse(e.meta) : {};
    return m && typeof m === "object" ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 读出这道题的重做记录；形状不对的条目直接丢掉，不让一条坏数据弄崩整页 */
export function redosOf(e: Entry): Redo[] {
  const r = metaOf(e).redo;
  if (!Array.isArray(r)) return [];
  const out: Redo[] = [];
  for (const x of r as unknown[]) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (typeof o.on !== "string" || typeof o.text !== "string" || !o.text.trim()) continue;
    out.push(typeof o.fb === "string" && o.fb.trim() ? { on: o.on, text: o.text, fb: o.fb } : { on: o.on, text: o.text });
  }
  return out;
}

/** 追加一版重做，返回要并进 meta 的 patch（交给 patchEntry） */
export function redoPatch(e: Entry, text: string, today: string): { redo: Redo[] } {
  return { redo: [...redosOf(e), { on: today, text: text.trim() }].slice(-REDO_KEEP) };
}

/** 取第一处 `【批改 · X】`；X 只认 A / A- / B+ 这种字母档，别的写法一律当没打分 */
export function gradeOf(homework: string): string | null {
  const m = homework.match(/【批改\s*·\s*([^】]+)】/);
  if (!m) return null;
  const g = m[1].trim();
  return /^[A-D][+-]?$/.test(g) ? g : null;
}

/** 取 `【一句话心法】` 整节（到下一个【或文末为止），保留行内标记 */
export function maximOf(homework: string): string {
  const m = homework.match(/【一句话心法】([\s\S]*?)(?=\n*【|$)/);
  return m ? m[1].trim() : "";
}

/**
 * 收起状态下展示用的心法：去掉红字标记，保留粗体。
 * 批改里心法整句包着 `!!…!!`——在上千字的批改里它要靠红色跳出来；
 * 但答案集里心法本身就是主角，27 张卡连起来是一整墙红字（2026-12-22 线上实看到的）。
 * `!!!红粗!!!` 降成 `**粗**`，`!!红!!` 直接去掉标记。⚠️ 顺序：先三个再两个。
 */
export function plainMaxim(maxim: string): string {
  return maxim.replace(/!!!/g, "**").replace(/!!/g, "");
}

/** 所有被批改过的条目，新的在前（同一天的按 id 稳定排序） */
export function listAnswers(entries: Entry[]): Answer[] {
  const out: Answer[] = [];
  for (const e of entries) {
    const m = metaOf(e);
    const hw = typeof m.homework === "string" ? m.homework.trim() : "";
    if (!hw) continue;
    const g = m.glossary;
    out.push({
      entry: e,
      homework: hw,
      grade: gradeOf(hw),
      maxim: maximOf(hw),
      glossary: g && typeof g === "object" ? (g as Record<string, string>) : {},
      redos: redosOf(e),
    });
  }
  return out.sort(
    (a, b) =>
      (b.entry.entry_date ?? "").localeCompare(a.entry.entry_date ?? "") ||
      a.entry.id.localeCompare(b.entry.id),
  );
}
