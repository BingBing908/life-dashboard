import { getDb, newRecordFields, nowIso } from "@/lib/db";
import { addDays, localDateOf } from "@/lib/dates";

/** 四象限：iu=重要紧急 in=重要不紧急 nu=紧急不重要 nn=不紧急不重要 */
export type Quadrant = "iu" | "in" | "nu" | "nn";

export const QUADRANTS: { key: Quadrant; name: string }[] = [
  { key: "iu", name: "重要紧急" },
  { key: "in", name: "重要不紧急" },
  { key: "nu", name: "紧急不重要" },
  { key: "nn", name: "不紧急不重要" },
];

export interface Todo {
  id: string;
  title: string;
  /** G1 格式（2026-09-19）第二行小字：要做什么、怎么做（可空；「我做了什么」在 plan_notes，不在这） */
  detail: string | null;
  /** 'study'＝日程/时间轴学习行同步来的：只在 due_date 当天出现、不顺延（2026-09-20
   *  Rosie：「第二天有第二天的学习任务」）；NULL＝手动建的，逾期照常顺延回待做 */
  source: string | null;
  done: number;
  done_at: string | null;
  quadrant: Quadrant;
  due_date: string | null;
  sort_order: number;
  created_at: string;
  /** 最后一次被改动的时间（改名／换象限／标今天／改期／「还要做」都会刷新）——`isStaleTodo` 靠它判断放了多久 */
  updated_at?: string | null;
}

/** 未完成在前（按 sort_order），已完成在后（最近完成的在前） */
export async function listTodos(): Promise<Todo[]> {
  const db = await getDb();
  return db.select<Todo[]>(
    `SELECT id, title, detail, source, done, done_at, quadrant, due_date, sort_order, created_at, updated_at
     FROM todos WHERE deleted_at IS NULL
     ORDER BY done, CASE WHEN done = 0 THEN sort_order ELSE 0 END, done_at DESC`,
  );
}

/**
 * 做完过的待办，**连清掉的一起**（周表、月表的「工作」行用）。
 * 「清除已完成」只是把它们从待办页收走，那天干过的活不该跟着从周复盘里消失——
 * 和时间轴条目的口径一样：做过就是做过（见 mini-table/sources.ts 的 `ctx.gone`）。
 */
export async function listDoneTodosEver(): Promise<Todo[]> {
  const db = await getDb();
  return db.select<Todo[]>(
    `SELECT id, title, detail, source, done, done_at, quadrant, due_date, sort_order, created_at, updated_at
     FROM todos WHERE done = 1 AND done_at IS NOT NULL
     ORDER BY done_at`,
  );
}

/** 改第二行小字（空串存 NULL） */
export async function updateTodoDetail(id: string, detail: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE todos SET detail = $1, updated_at = $2 WHERE id = $3", [
    detail.trim() || null,
    nowIso(),
    id,
  ]);
}

export async function createTodo(
  title: string,
  quadrant: Quadrant,
  dueDate: string | null,
  sortOrder: number,
): Promise<Todo> {
  const db = await getDb();
  const f = newRecordFields();
  await db.execute(
    `INSERT INTO todos (id, title, quadrant, due_date, sort_order, created_at, updated_at, device_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [f.id, title, quadrant, dueDate, sortOrder, f.created_at, f.updated_at, f.device_id],
  );
  return {
    id: f.id,
    title,
    detail: null,
    source: null,
    done: 0,
    done_at: null,
    quadrant,
    due_date: dueDate,
    sort_order: sortOrder,
    created_at: f.created_at,
    updated_at: f.updated_at,
  };
}

/** 同名同天的待办已存在（未删）就不再建——日程/时间轴的学习行反复保存曾把待办滚成雪球
 *  （2026-09-20：新概念学习 ×3）。同步型创建一律走这个（source 标来源），
 *  手动添加仍走 createTodo（重名由她自己负责）。 */
export async function createTodoIfMissing(
  title: string,
  quadrant: Quadrant,
  dueDate: string | null,
  sortOrder: number,
  source: string | null = null,
): Promise<void> {
  const db = await getDb();
  const rows = await db.select<{ id: string }[]>(
    "SELECT id FROM todos WHERE title = $1 AND due_date = $2 AND deleted_at IS NULL LIMIT 1",
    [title, dueDate],
  );
  if (rows.length > 0) return;
  const f = newRecordFields();
  await db.execute(
    `INSERT INTO todos (id, title, source, quadrant, due_date, sort_order, created_at, updated_at, device_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [f.id, title, source, quadrant, dueDate, sortOrder, f.created_at, f.updated_at, f.device_id],
  );
}

/** 过期的学习类待办（不顺延）：昨天的学习任务不进今天的任何视图，今天有今天的 */
export function isStaleStudyTodo(t: Todo, today: string): boolean {
  return t.source === "study" && !t.done && !!t.due_date && t.due_date < today;
}

/** 多少天没动算「放久了」 */
export const STALE_TODO_DAYS = 30;

/**
 * 放久了的待办（2026-12-23）：没做完、且 `STALE_TODO_DAYS` 天以上没人碰过。
 *
 * **为什么要有**：12/23 查到 6 条在列的待办里 4 条是 7–8 月建的、9/20 之后再没动过。
 * 它们天天排在列表最上面，真正在做的两条反而被淹掉；回来模式的「做一件待办」也是从这份清单里挑。
 * 放久了的不删、不催，只是**从「正在进行」里挪出去**，收到待办页顶上一行，等她逐条发落
 * （还要做／改到某天／不做了）。和「收起休眠模块」同一个思路。
 *
 * 「最后动它」＝ `updated_at` 和 `due_date` 里更晚的那个：
 *  · 排到将来某天的不算放久了（日子还没到）；
 *  · 到期那天起再放 30 天才算——否则提前两个月排好的事，到日子当天就被判成陈年旧账。
 *
 * ⚠️⚠️ **这是「今天要做」口径的一部分**：待办页、总览顶排、时间轴工作域、日程周视图、回来模式
 *   五处都要一起滤（都挂在 `!isStaleStudyTodo(...)` 旁边）。漏一处就是「待办页说今天 0 件、
 *   总览说今天 2 件」。新增一个读待办的地方时记得带上它。
 * ⚠️ 只看 todos 这一行自己的 `updated_at`：给它写「实际做了什么」、点「今天做不了」
 *   存在 plan_notes / plan_checks 里，**不会**刷新它。一条天天记进度却始终没做完的待办
 *   30 天后也会被收起来——她点一下「还要做」就回来，不值得为此把三张表连起来算。
 * ⚠️ Claude 直接 PATCH 云端 todos 时会刷新 `updated_at` ⇒ 等于替她点了「还要做」。
 */
export function isStaleTodo(t: Todo, today: string): boolean {
  if (t.done || t.source === "study") return false;
  // 按本地日期算（updated_at 是 UTC，直接切前 10 位会早一天）；updated_at 是空串时退回 created_at
  const touched = localDateOf(t.updated_at || t.created_at);
  const last = t.due_date && t.due_date > touched ? t.due_date : touched;
  return last !== "" && last <= addDays(today, -STALE_TODO_DAYS);
}

/** 「还要做」：只刷新 updated_at，别的不动 ⇒ 这条回到正在进行的列表，30 天内不再被收起 */
export async function touchTodo(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE todos SET updated_at = $1 WHERE id = $2", [nowIso(), id]);
}

/**
 * 某一天的「工作」块该显示哪些待办——**按天归属，不是只给今天看**
 * （2026-10-13 Rosie：「昨天被创建的工作昨天还在日程和时间轴里，但今天就看不到了，
 * 且在本周的时间轴里消失了，其实应该保留已完成状态并可在日程表被看见已完成来着」）。
 *
 * 原来日程周视图只给今天那一列塞待办、其余六天一律空数组，所以周一做完的工作在周一那格
 * 永远是空的——干过的活在日历上不留痕，跟她「一段时间属于一个区块」的用法冲突。
 *
 * 归属规则：
 * · 已完成 ⇒ 落在**完成那天**（`done_at` 的日期），历史格子里留痕、带删除线；
 * · 未完成 + 今天 ⇒ 今天要做的（`due_date <= 今天`，含逾期顺延过来的）；
 * · 未完成 + 将来某天 ⇒ `due_date` 正好是那天才显示（提前安排的活）。
 * 过去的天刻意不显示未完成项：那天没做成就是没做成，不该在历史格子里装作"还要做"。
 *
 * ⚠️ 学习类的过滤（`source==='study'`／同名计划条目）留给调用方——那是各页面的显示口径，
 * 这里只管"哪天的事"。
 *
 * `hasWorkBlock`＝那一天的日程里有没有「工作」块（工作日都有；周末只有排了加班才有）。
 * **没有的那天只认明确排在那天的、或那天做完的**，逾期顺延过来的不算——周六打开不该被周五没做完的活堆一列。
 * ⚠️ 这条周末规矩只写在这里：时间轴「当前」的工作域、时间轴「本周」、日程周视图三处都传这个参数，
 *   别在各自页面里再写一遍过滤（2027-01-01 之前「本周」漏了，周五顺延的会列在周六底下）。
 */
export function todosOnDate(todos: Todo[], date: string, today: string, hasWorkBlock = true): Todo[] {
  return todos.filter((t) => {
    if (t.done) return localDateOf(t.done_at) === date;
    if (date === today) return !!t.due_date && (hasWorkBlock ? t.due_date <= today : t.due_date === today);
    return date > today && t.due_date === date;
  });
}

export async function toggleTodo(id: string, done: boolean): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute(
    "UPDATE todos SET done = $1, done_at = $2, updated_at = $3 WHERE id = $4",
    [done ? 1 : 0, done ? ts : null, ts, id],
  );
}

/** 设置/清除到期日（送进今天 = 设为今天的日期；移回待办 = null） */
export async function setTodoDueDate(id: string, dueDate: string | null): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE todos SET due_date = $1, updated_at = $2 WHERE id = $3",
    [dueDate, nowIso(), id],
  );
}

export async function updateTodoTitle(id: string, title: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE todos SET title = $1, updated_at = $2 WHERE id = $3",
    [title, nowIso(), id],
  );
}

export async function setTodoQuadrant(id: string, quadrant: Quadrant): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE todos SET quadrant = $1, updated_at = $2 WHERE id = $3",
    [quadrant, nowIso(), id],
  );
}

export async function deleteTodo(id: string): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute(
    "UPDATE todos SET deleted_at = $1, updated_at = $1 WHERE id = $2",
    [ts, id],
  );
}

/** 清除所有已完成（软删除） */
export async function clearDone(): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute(
    "UPDATE todos SET deleted_at = $1, updated_at = $1 WHERE done = 1 AND deleted_at IS NULL",
    [ts],
  );
}

/** 统计某个日期区间内完成的待办数（done_at 落在区间内，含已软删除的） */
export async function countDoneBetween(startIso: string, endIso: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ n: number }[]>(
    "SELECT COUNT(*) AS n FROM todos WHERE done = 1 AND done_at >= $1 AND done_at < $2",
    [startIso, endIso],
  );
  return rows[0]?.n ?? 0;
}
