import { getDb } from "@/lib/db";
import { addDays, daysBetween, localDateOf } from "@/lib/dates";
import type { Board, Entry } from "@/modules/study-log/data";
import { inUse } from "@/modules/study-log/boards";
import { listExercises, nextExercise } from "@/modules/study-log/code/exercise";
import { reviewQueue } from "@/modules/study-log/review";
import { QUADRANTS, STALE_TODO_DAYS, isStaleTodo, type Todo } from "@/modules/todo/data";

/**
 * 「回来模式」的数据层（2026-12-22）。
 *
 * **为什么要有**：这个站只为「满状态」设计。10 月她打了 110 次卡，说明状态好时它好用；
 * 但 11 月一停，再打开就是五个 0、38 条复习每条挂着「晚了 47 天」、十几条未读——
 * 回来比不回来贵，于是就不回来了。缺的不是功能，是**停了之后怎么回来**。
 *
 * **做法**：隔了一阵没用再打开，总览只给三件事（一道代码题 / 今天这批复习 / 一件待办），
 * 别的全部收到「看完整总览」后面。做完这三件就算回来了。
 * 配套的另一半在 `study-log/review.ts` 的 `reviewQueue`：复习每天封顶、其余顺延——
 * 那一半**不随回来模式开关**（债要好几天才还得完，而回来模式只管第一天）。
 *
 * ⚠️ 全部是**只读推导**，不往任何表里写「我在回来模式」这种状态：
 * 判据＝她留下的痕迹的日期，痕迹变了结论自然跟着变，不会有状态忘了清。
 */

/** 上次有痕迹的那天到今天，隔了这么多天才算「离开过」。
 *  ⚠️ 是 4 不是 3：周五用完、周一再开是 3，那是正常的周末，不该每个周一都进回来模式。 */
export const COMEBACK_GAP_DAYS = 4;

/** 「她动过」的表：只收**每一行都是她亲手产生**的表，看 updated_at。
 *  ⚠️ 别把 plan_items / habits / mini_tables 加进来——那些有播种和我直接改云端的写入；
 *  study_entries 也不能看 updated_at（我注入、重排日期都会动它），日日学改看 meta 里的日期。 */
const ACTIVITY_TABLES = ["plan_checks", "plan_notes", "meal_log", "habit_checkins", "treat_log", "notes"];

/**
 * 这两张表里**不全是时间轴的行**：待办的「实际做了什么」和「今天做不了」也借它们存（`item_id` 是待办的 id）。
 * 所以 `tableTouches` 给它们各多出一份「只算时间轴条目」的痕迹，键是 `planOnly(表名)`：
 *  · 回来模式照旧看整张表——在待办页写了一句笔记，当然算她来过；
 *  · 「时间轴休眠了没有」（dormant.ts）只看这一份——否则她天天在待办页记进度，
 *    一次没打开过的时间轴就永远不算休眠，总览上一直挂着一排 0。
 */
const PLAN_ITEM_TABLES = ["plan_checks", "plan_notes"];

/** `tableTouches` 结果里「这张表里属于时间轴条目的那部分」的键 */
export function planOnly(table: string): string {
  return `${table}#plan`;
}

/** 这几类不算「日日学的一条」：书架是收藏，项目台账是她自己写的，代码题另有自己的一行 */
const NOT_DAILY = new Set(["book", "movie", "project", "code"]);

function metaOf(e: Entry): Record<string, unknown> {
  try {
    const m = e.meta ? JSON.parse(e.meta) : {};
    return m && typeof m === "object" ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** ISO 时间戳 → 本地日期（她在东八区，直接切前 10 位会把早上 8 点前的算到前一天） */
function localDate(iso: string | null | undefined): string | null {
  return localDateOf(iso) || null;
}

/** 日日学条目里她留下的日期：哪天看完的、哪几天复习过、哪几天重做过答案集里的题 */
function studyDates(e: Entry): string[] {
  const m = metaOf(e);
  const out: string[] = [];
  if (typeof m.doneOn === "string") out.push(m.doneOn);
  if (typeof m.reviewedAt === "string") out.push(m.reviewedAt);
  if (Array.isArray(m.revs)) {
    for (const r of m.revs as unknown[]) {
      if (typeof r === "string") out.push(r);
      else if (r && typeof r === "object" && typeof (r as { d?: unknown }).d === "string") out.push((r as { d: string }).d);
    }
  }
  // 「遮住重做」（meta.redo）也是她亲手留下的——不读它的话，她重做了三道题总览还当她没来
  if (Array.isArray(m.redo)) {
    for (const r of m.redo as unknown[]) {
      if (r && typeof r === "object" && typeof (r as { on?: unknown }).on === "string") out.push((r as { on: string }).on);
    }
  }
  // 代码题跑过（不管过没过）、项目台账动过：都是她亲手留下的
  const code = m.code as { at?: unknown } | undefined;
  if (code && typeof code.at === "string") out.push(code.at);
  const nce = m.work as { at?: unknown } | undefined;
  if (nce && typeof nce.at === "string") out.push(nce.at);
  if (typeof m.touchedOn === "string") out.push(m.touchedOn);
  return out.filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).map((d) => d.slice(0, 10));
}

/** 一张表最后留痕的本地日期：`before`＝今天之前，`upto`＝截至今天（含今天） */
export interface Touch {
  before: string | null;
  upto: string | null;
}

/**
 * 各张「她动过」的表最后留痕是哪天。回来模式用 `before`，收起休眠模块（dormant.ts）用 `upto`——
 * **两处共用这一次查询，别各查各的**。
 *
 * ⚠️ 上界卡在「明天 0 点」：云端有一批 `updated_at=2027-01-01` 的旧墓碑行，不卡的话 MAX 永远是 2027。
 *
 * 结果里除了每张表一项，`plan_checks`／`plan_notes` 还各有一项 `planOnly(表名)`：只算 `item_id` 是时间轴条目的行
 * （见 `PLAN_ITEM_TABLES`）。它是整张表那一项的子集，日期不会更晚，所以 `lastActiveBefore` 把所有项一起取最大值时
 * 结论不受影响——**回来模式的口径没变**。
 */
export async function tableTouches(today: string): Promise<Record<string, Touch>> {
  // 本地今天/明天 0 点对应的 UTC 时刻；库里的时间戳都是 toISOString() 的 Z 结尾格式，字符串可比
  const startIso = new Date(`${today}T00:00:00`).toISOString();
  const endIso = new Date(`${addDays(today, 1)}T00:00:00`).toISOString();
  const out: Record<string, Touch> = {};
  const db = await getDb();
  const touchOf = async (table: string, extra: string): Promise<Touch> => {
    const r = await db.select<{ a: string | null; b: string | null }[]>(
      `SELECT MAX(CASE WHEN updated_at < $1 THEN updated_at END) AS a, MAX(updated_at) AS b
       FROM ${table} WHERE deleted_at IS NULL AND updated_at < $2${extra}`,
      [startIso, endIso],
    );
    return { before: localDate(r[0]?.a), upto: localDate(r[0]?.b) };
  };
  for (const t of ACTIVITY_TABLES) {
    try {
      out[t] = await touchOf(t, "");
    } catch {
      // 某张表读不了（老库缺表）就当它没有痕迹，别让整个总览跟着挂
    }
  }
  for (const t of PLAN_ITEM_TABLES) {
    try {
      // 已经删掉的时间轴条目也算：打过的勾是既成事实。待办的 id 不在 plan_items 里，自然被排除
      out[planOnly(t)] = await touchOf(t, " AND item_id IN (SELECT id FROM plan_items)");
    } catch {
      // 同上。这一项缺了，时间轴只是不会被收起（dormant.ts：没有痕迹不算休眠），不会误收
    }
  }
  return out;
}

/**
 * **今天之前**她最后一次留下痕迹是哪天；从没用过返回 null。
 *
 * ⚠️ 刻意只看今天之前：今天做了第一件事之后，这个值不变 ⇒ 回来模式**整天都在**，
 * 不会点完一件事刷新一下三件事就没了。明天再开，它变成今天 ⇒ 自动回到平常的总览。
 */
export function lastActiveBefore(
  today: string,
  entries: Entry[],
  todos: Todo[],
  touches: Record<string, Touch>,
): string | null {
  const dates: (string | null)[] = Object.values(touches).map((t) => t.before);
  for (const t of todos) {
    dates.push(localDate(t.done_at));
    // 同步型待办（source 非空）是代码建的，不算她动过
    if (!t.source) dates.push(localDate(t.created_at));
  }
  for (const e of entries) dates.push(...studyDates(e));
  let last: string | null = null;
  for (const d of dates) if (d && d < today && (!last || d > last)) last = d;
  return last;
}

export function isAway(last: string | null, today: string): boolean {
  return last != null && daysBetween(last, today) >= COMEBACK_GAP_DAYS;
}

export interface ComebackRow {
  key: "learn" | "review" | "todo";
  label: string;
  /** done＝今天这件做过了；pending＝等她做；none＝今天没有这一项 */
  state: "done" | "pending" | "none";
  text: string;
  sub: string;
  /** 点了去哪（hash，不带 #）；done / none 不可点 */
  hash: string | null;
}

/**
 * 今天的三件事。全是空的（没东西可做、也什么都没做）返回 null ⇒ 调用方照常显示总览。
 *
 * 每一行做过之后变成 ✓ 而不是换下一条——三件事必须是**做得完的**，
 * 否则看完一条又冒出一条，跟原来那个没有尽头的列表是一回事。
 */
export function buildComeback(
  entries: Entry[],
  todos: Todo[],
  today: string,
  isDone: (e: Entry) => boolean,
  active: Set<Board>,
): ComebackRow[] | null {
  // 收起来的板块不出现在三件事里（见 study-log/boards.ts）
  const used = inUse(entries, active);
  const daily = used.filter((e) => e.kind !== "note" && !NOT_DAILY.has(e.board) && !!e.entry_date);

  // ① 2026-12-30 起第一件事是**写一道代码**（按顺序的下一道，不挂日期、永远不会逾期）。
  //    题目全过了或还没同步下来，才退回「看一条日日学」：今天的优先，没有就给最近一条没看的。
  // ⚠️ 同一天里**要动手写的作业排最后**（meta.exercise）：回来第一件事该是读一条，
  //    不是做一套题——第一版线上实看，挑出来的正好是新概念那套练习。
  const isExercise = (e: Entry) => (metaOf(e).exercise === true ? 1 : 0);
  const readToday = daily.filter((e) => metaOf(e).doneOn === today).length;
  const next = daily
    .filter((e) => (e.entry_date as string) <= today && !isDone(e))
    .sort(
      (a, b) =>
        (b.entry_date as string).localeCompare(a.entry_date as string) ||
        isExercise(a) - isExercise(b) ||
        a.sort_order - b.sort_order,
    )[0];
  const exs = listExercises(entries);
  const codeToday = exs.filter((x) => x.passed && metaOf(x.entry).doneOn === today).length;
  const nextCode = nextExercise(exs);
  const learn: ComebackRow =
    codeToday > 0
      ? { key: "learn", label: "代码", state: "done", text: `今天写过了 ${codeToday} 道`, sub: "", hash: null }
      : nextCode
        ? { key: "learn", label: "写一道代码", state: "pending", text: nextCode.entry.title ?? "（无标题）", sub: nextCode.work ? "接着上次的写" : "十几分钟", hash: `/study-log/code/${nextCode.entry.id}` }
        : readToday > 0
      ? { key: "learn", label: "日日学", state: "done", text: `今天看完了 ${readToday} 条`, sub: "", hash: null }
      : next
        ? { key: "learn", label: "看一条日日学", state: "pending", text: next.title ?? "（无标题）", sub: next.kind ?? "", hash: `/study-log/${next.board}` }
        : { key: "learn", label: "日日学", state: "none", text: "没有没看的内容", sub: "", hash: null };

  // ② 复习：数字来自 reviewQueue（封顶之后的），别在这儿另数一遍到期条数
  const q = reviewQueue(used, today);
  const later = q.deferred > 0 ? `攒下的另外 ${q.deferred} 条已经排到后面，今天不用管` : "";
  const review: ComebackRow =
    q.shown.length > 0
      ? { key: "review", label: "复习", state: "pending", text: `${q.shown.length} 条`, sub: later, hash: "/study-log/review" }
      : q.passedToday > 0
        ? { key: "review", label: "复习", state: "done", text: `今天复习了 ${q.passedToday} 条`, sub: later, hash: null }
        : { key: "review", label: "复习", state: "none", text: "今天没有到期的", sub: "", hash: null };

  // ③ 一件待办：标了今天/已过期的优先，再按四象限顺序
  const mine = todos.filter((t) => t.source !== "study");
  const doneToday = mine.filter((t) => t.done && localDate(t.done_at) === today).length;
  const rank = (t: Todo) => (t.due_date && t.due_date <= today ? 0 : 1) * 10 + QUADRANTS.findIndex((x) => x.key === t.quadrant);
  // 放久了的（isStaleTodo）不拿来当「今天做一件」——回来第一天递给她一条五个月前的旧账，等于劝退。
  // 但如果手上只剩这种，就把「分一下」本身当成那件事：三个按钮点完就算。
  const staleN = mine.filter((t) => isStaleTodo(t, today)).length;
  const top = mine.filter((t) => !t.done && !isStaleTodo(t, today)).sort((a, b) => rank(a) - rank(b) || a.sort_order - b.sort_order)[0];
  const todo: ComebackRow =
    doneToday > 0
      ? { key: "todo", label: "待办", state: "done", text: `今天做完了 ${doneToday} 件`, sub: "", hash: null }
      : top
        ? {
            key: "todo",
            label: "做一件待办",
            state: "pending",
            text: top.title,
            sub: top.due_date && top.due_date <= today ? "标了今天" : (QUADRANTS.find((x) => x.key === top.quadrant)?.name ?? ""),
            hash: "/todo",
          }
        : staleN > 0
          ? { key: "todo", label: "待办", state: "pending", text: "分一下放久了的待办", sub: `${staleN} 条放了 ${STALE_TODO_DAYS} 天以上：还要做／改天／不做了`, hash: "/todo" }
          : { key: "todo", label: "待办", state: "none", text: "没有待办", sub: "", hash: null };

  const rows = [learn, review, todo];
  return rows.some((r) => r.state !== "none") ? rows : null;
}
