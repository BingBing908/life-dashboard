import { getDb, newRecordFields, nowIso } from "@/lib/db";
import { todayStr } from "@/lib/dates";

/** 每日卡路里目标（存 app_settings，跨设备同步；默认 1400） */
export async function getCalTarget(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM app_settings WHERE key = 'cal_target'",
  );
  return rows[0] ? Number(rows[0].value) : 1400;
}

export async function setCalTarget(v: number): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('cal_target', $1, $2)
     ON CONFLICT(key) DO UPDATE SET value = $1, updated_at = $2`,
    [String(v), nowIso()],
  );
}

/** 体重记录：按日期存 app_settings（key `weight:<date>:am|pm`），无需迁移、跨设备同步。
 *  空腹(am)/睡前(pm) 两个；空腹用于减重趋势。 */
export interface DayWeight {
  am: number | null;
  pm: number | null;
}
export async function getWeightLog(): Promise<Record<string, DayWeight>> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>(
    "SELECT key, value FROM app_settings WHERE key LIKE 'weight:%'",
  );
  const m: Record<string, DayWeight> = {};
  for (const r of rows) {
    const [, date, slot] = r.key.split(":");
    if (!m[date]) m[date] = { am: null, pm: null };
    const v = r.value === "" ? null : Number(r.value);
    if (slot === "am") m[date].am = v;
    else if (slot === "pm") m[date].pm = v;
  }
  return m;
}
export async function setWeightEntry(date: string, slot: "am" | "pm", value: number | null): Promise<void> {
  const db = await getDb();
  const key = `weight:${date}:${slot}`;
  // 单调递增时间戳：防注入/其它设备的未来时间戳把这条盖回
  const prev = await db.select<{ updated_at: string }[]>(
    "SELECT updated_at FROM app_settings WHERE key = $1",
    [key],
  );
  const now = nowIso();
  const prevTs = prev[0]?.updated_at ?? "";
  const ts = now > prevTs ? now : new Date(Date.parse(prevTs) + 1000).toISOString();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
    [key, value == null ? "" : String(value), ts],
  );
}

/**
 * 补剂服用打卡（2026-07-29 Rosie 要求：「补剂给我改成可以点击是否已经吃了的」）。
 *
 * ⚠️ **复用 `app_settings`、零改库**——跟体重库同一套做法（`weight:<date>:am|pm`），
 * 她不用去 Supabase 跑 SQL，也自动跟着现有同步走。
 * key ＝ `supp:<日期>:<slot>:<补剂名>`，值 `"1"`＝已服用、`""`＝没吃。
 *
 * ⚠️ 为什么一个补剂一个 key、不把一天塞成一条 JSON：同步是"最后写入胜出"，
 * 整天一条的话两台设备当天各点几个、后同步的那台会把另一台的勾**整片盖掉**；
 * 拆到单个补剂，冲突只可能发生在同一颗药上。体重当初就是为这个拆的 am/pm。
 * 代价是行数多（一天约 5 行），但 app_settings 本来就是一堆小行，无所谓。
 *
 * ⚠️ 取消打卡写 `""` 而不是 DELETE：删了在别的设备上会被旧行重新"复活"
 * （同步没有墓碑），写空值才是干净的"已知没吃"。
 */
export type SuppSlot = "morning" | "noon" | "evening";

/** 某天已服用的补剂集合，元素形如 `"morning|维D"` */
export async function getSuppTaken(date: string): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>(
    "SELECT key, value FROM app_settings WHERE key LIKE $1",
    [`supp:${date}:%`],
  );
  const s = new Set<string>();
  for (const r of rows) {
    if (r.value !== "1") continue;
    // key = supp:<date>:<slot>:<name>，按冒号切是 4 段：[supp, 日期, slot, 名字]。
    // ⚠️ 这里原来判的是 ≥5 段、取第 4、5 段——条件永远不成立，打卡写进去了却从来读不回来
    //   （2026-07-29 上线起就是这样，2027-01-01 才查出来）。名字万一带冒号，后面几段接回去。
    const parts = r.key.split(":");
    if (parts.length >= 4) s.add(`${parts[2]}|${parts.slice(3).join(":")}`);
  }
  return s;
}

export async function setSuppTaken(
  date: string,
  slot: SuppSlot,
  name: string,
  taken: boolean,
): Promise<void> {
  const db = await getDb();
  const key = `supp:${date}:${slot}:${name}`;
  // 单调递增时间戳：防注入/其它设备的未来时间戳把这条盖回（同 setWeightEntry）
  const prev = await db.select<{ updated_at: string }[]>(
    "SELECT updated_at FROM app_settings WHERE key = $1",
    [key],
  );
  const now = nowIso();
  const prevTs = prev[0]?.updated_at ?? "";
  const ts = now > prevTs ? now : new Date(Date.parse(prevTs) + 1000).toISOString();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
    [key, taken ? "1" : "", ts],
  );
}

/**
 * 热量写库前取整。⚠️ 云端 `meal_log.calories`／`treat_log.calories` 是 integer：
 * 本地 SQLite 不挑，小数照存；可同步上传时那一行会被云端拒掉，而上传是整批发的 ⇒ **整张表都传不上去**。
 * 所以凡是往这两张表写热量的地方都先过这里。空的、不是数的一律当「没填」。
 */
function roundCal(v: number | null | undefined): number | null {
  if (v == null || !isFinite(v)) return null;
  const n = Math.round(v);
  // 超出 32 位整数的（手滑多按了几个零）同样会被云端拒掉、拖累整张表——当没填
  return Math.abs(n) > 2147483647 ? null : n;
}

export type DrinkSubtype = "奶茶" | "果茶" | "酸奶";

/** 零食品类。⚠️ 零食**复用 `treat_log`**（2026-07-28 定：不建新表、零改库，Rosie 不用去 Supabase 跑 SQL）：
 *  用 `kind` 区分 'drink'/'snack'，`subtype` 存品类。附带好处是 `dayCalories` 不用改——
 *  它按 `subtype IS NOT NULL` 汇总 treat_log，零食热量自动算进当日总摄入。
 *  代价是表名叫 treat_log 却装着零食，名不正言不顺；真嫌乱以后再拆表。 */
export const SNACK_SUBTYPES = ["坚果", "酸奶", "黑巧", "水果", "其他"] as const;
export type SnackSubtype = (typeof SNACK_SUBTYPES)[number];

export interface Drink {
  id: string;
  date: string;
  subtype: DrinkSubtype;
  brand: string | null;
  name: string | null;
  sugar: string | null;
  calories: number | null;
}

export interface Snack {
  id: string;
  date: string;
  subtype: SnackSubtype;
  name: string | null;
  calories: number | null;
}

/** 记一杯饮品 */
export async function logDrink(d: {
  subtype: DrinkSubtype;
  brand?: string;
  name?: string;
  sugar?: string;
  calories?: number | null;
  date?: string;
}): Promise<void> {
  const db = await getDb();
  const f = newRecordFields();
  await db.execute(
    `INSERT INTO treat_log (id, kind, date, subtype, brand, name, sugar, calories, created_at, updated_at, device_id)
     VALUES ($1, 'drink', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      f.id,
      d.date ?? todayStr(),
      d.subtype,
      d.brand ?? null,
      d.name ?? null,
      d.sugar ?? null,
      roundCal(d.calories),
      f.created_at,
      f.updated_at,
      f.device_id,
    ],
  );
}

/** 记一笔零食（同一张 treat_log，kind='snack'） */
export async function logSnack(s: {
  subtype: SnackSubtype;
  name?: string;
  calories?: number | null;
  date?: string;
}): Promise<void> {
  const db = await getDb();
  const f = newRecordFields();
  await db.execute(
    `INSERT INTO treat_log (id, kind, date, subtype, brand, name, sugar, calories, created_at, updated_at, device_id)
     VALUES ($1, 'snack', $2, $3, NULL, $4, NULL, $5, $6, $7, $8)`,
    [
      f.id,
      s.date ?? todayStr(),
      s.subtype,
      s.name ?? null,
      roundCal(s.calories),
      f.created_at,
      f.updated_at,
      f.device_id,
    ],
  );
}

/** 软删一条打卡——饮品和零食同一张表，所以共用 */
export async function deleteTreat(id: string): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute("UPDATE treat_log SET deleted_at = $1, updated_at = $1 WHERE id = $2", [ts, id]);
}

/** 更新某杯的热量（我在对话里算完，你填数） */
export async function setDrinkCalories(id: string, cal: number): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE treat_log SET calories = $1, updated_at = $2 WHERE id = $3", [
    roundCal(cal),
    nowIso(),
    id,
  ]);
}

/** 只取饮品。⚠️ 必须排掉 kind='snack'，否则零食会混进饮品列表和月历配色里；
 *  `kind IS NULL` 的老行（v7 时代只有奶茶）仍当饮品。 */
export async function listDrinks(sinceDate: string): Promise<Drink[]> {
  const db = await getDb();
  return db.select<Drink[]>(
    `SELECT id, date, subtype, brand, name, sugar, calories
     FROM treat_log
      WHERE deleted_at IS NULL AND subtype IS NOT NULL
        AND (kind IS NULL OR kind <> 'snack') AND date >= $1
      ORDER BY date DESC, created_at DESC`,
    [sinceDate],
  );
}

export async function listSnacks(sinceDate: string): Promise<Snack[]> {
  const db = await getDb();
  return db.select<Snack[]>(
    `SELECT id, date, subtype, name, calories
     FROM treat_log
      WHERE deleted_at IS NULL AND kind = 'snack' AND date >= $1
      ORDER BY date DESC, created_at DESC`,
    [sinceDate],
  );
}

// ---------- 三餐记录 ----------

export type MealKey = "早" | "午" | "晚";

export interface Meal {
  meal: MealKey;
  content: string | null;
  calories: number | null;
}

export async function getMeals(date: string): Promise<Record<MealKey, Meal>> {
  const db = await getDb();
  const rows = await db.select<{ meal: MealKey; content: string | null; calories: number | null }[]>(
    "SELECT meal, content, calories FROM meal_log WHERE date = $1 AND deleted_at IS NULL",
    [date],
  );
  const base: Record<MealKey, Meal> = {
    早: { meal: "早", content: null, calories: null },
    午: { meal: "午", content: null, calories: null },
    晚: { meal: "晚", content: null, calories: null },
  };
  for (const r of rows) base[r.meal] = { meal: r.meal, content: r.content, calories: r.calories };
  return base;
}

/**
 * upsert 某天某餐（内容/热量任一改动都存）。
 *
 * ⚠️ **查已有行不带 `deleted_at IS NULL`**（同 `study-plan/data.ts` 的 `setCheckStatus`）：
 * 本地有 `UNIQUE(date, meal)`，那天那餐只要有过一行——哪怕是软删的——再 INSERT 就撞唯一约束、这一餐存不进去。
 * 所以命中就 UPDATE 原来那行，顺手把 `deleted_at` 清掉让它活过来。
 */
export async function setMeal(
  date: string,
  meal: MealKey,
  content: string,
  calories: number | null,
): Promise<void> {
  const db = await getDb();
  const existing = await db.select<{ id: string }[]>(
    "SELECT id FROM meal_log WHERE date = $1 AND meal = $2",
    [date, meal],
  );
  const ts = nowIso();
  const cal = roundCal(calories);
  if (existing[0]) {
    await db.execute(
      "UPDATE meal_log SET content = $1, calories = $2, deleted_at = NULL, updated_at = $3 WHERE id = $4",
      [content || null, cal, ts, existing[0].id],
    );
  } else {
    const f = newRecordFields();
    await db.execute(
      `INSERT INTO meal_log (id, date, meal, content, calories, created_at, updated_at, device_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [f.id, date, meal, content || null, cal, f.created_at, f.updated_at, f.device_id],
    );
  }
}

/** 某天总热量（三餐 + 饮品 + 零食）。零食也在 treat_log 里且带 subtype，所以这句不用改就涵盖了 */
export async function dayCalories(date: string): Promise<number> {
  const db = await getDb();
  const meals = await db.select<{ c: number | null }[]>(
    "SELECT calories AS c FROM meal_log WHERE date = $1 AND deleted_at IS NULL",
    [date],
  );
  const drinks = await db.select<{ c: number | null }[]>(
    "SELECT calories AS c FROM treat_log WHERE date = $1 AND deleted_at IS NULL AND subtype IS NOT NULL",
    [date],
  );
  return [...meals, ...drinks].reduce((sum, r) => sum + (r.c ?? 0), 0);
}
