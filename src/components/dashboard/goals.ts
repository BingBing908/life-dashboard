/**
 * 「四条线」卡的目标：到哪天、每条线要到哪（2026-12-23 从写死改成她自己能改）。
 *
 * **为什么要有**：验收日原来写死在 `seed.ts`（`ACCEPTANCE_DATE = 2026-12-27`），体重目标写死在
 * 总览里（58）。日子一过，卡片就一直显示「距 12/27 还有 -3 天」，要换下一个目标只能找我改代码。
 * 一个目标到期之后本来就该有个地方接下一个。
 *
 * 存在 `app_settings`（零改库、跨设备同步，跟体重/卡路里目标同一套）：
 *   goal:date            下一个验收日（YYYY-MM-DD）
 *   goal:weight          体重目标（kg）
 *   goal:target:<线>     英语 / 代码 / 项目 那一格第三行的目标标签
 *   goal:folded          她在到期后点了「先收起来」——值是**当时的验收日**，所以定了新日期自动失效
 *
 * ⚠️ 没存过的一律落回 `seed.ts` 的默认值（`ACCEPTANCE_DATE` / `LINE_TARGETS`）——
 *   那两个常量现在只是**默认值**，别再当成「当前目标」直接读；要读当前目标走 `getGoals()`。
 * ⚠️ 体重那格的标签由数字生成（`weightTarget`），不单独存——存两份早晚一个 58 一个 56。
 * ⚠️ 日程页／时间轴里那段 `SEMESTER_TARGET` 长文字是 2026 下半年学期计划的原文，不跟着这里变。
 */
import { getDb, nowIso } from "@/lib/db";
import { ACCEPTANCE_DATE, LINE_TARGETS } from "@/modules/study-plan/seed";

export type GoalLine = "english" | "code" | "project";
export const GOAL_LINES: GoalLine[] = ["english", "code", "project"];
export const DEFAULT_WEIGHT_GOAL = 58;

export interface Goals {
  date: string;
  weight: number;
  targets: Record<GoalLine, string>;
  /** 到期后收成一行（只对当前这个 date 有效） */
  folded: boolean;
}

const seedTarget = (k: GoalLine) => LINE_TARGETS.find((l) => l.key === k)?.target ?? "";

export function defaultGoals(): Goals {
  return {
    date: ACCEPTANCE_DATE,
    weight: DEFAULT_WEIGHT_GOAL,
    targets: { english: seedTarget("english"), code: seedTarget("code"), project: seedTarget("project") },
    folded: false,
  };
}

/** 体重那格第三行的标签 */
export const weightTarget = (kg: number) => `≤${kg}kg 达标`;

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
/** 体重目标的合理范围；范围外的（手滑多敲一位）当没填 */
export const validWeight = (n: number) => Number.isFinite(n) && n >= 30 && n <= 200;

export async function getGoals(): Promise<Goals> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>(
    "SELECT key, value FROM app_settings WHERE key LIKE 'goal:%'",
  );
  const m = new Map(rows.map((r): [string, string] => [r.key, r.value ?? ""]));
  const g = defaultGoals();
  const d = m.get("goal:date") ?? "";
  if (isDate(d)) g.date = d;
  const w = Number(m.get("goal:weight"));
  if (m.has("goal:weight") && validWeight(w)) g.weight = w;
  for (const k of GOAL_LINES) {
    const t = (m.get(`goal:target:${k}`) ?? "").trim();
    if (t) g.targets[k] = t;
  }
  g.folded = m.get("goal:folded") === g.date;
  return g;
}

async function put(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
    [key, value, nowIso()],
  );
}

/** 定下一个目标。顺手把「收起来」清掉——收的是上一个目标 */
export async function saveGoals(g: Pick<Goals, "date" | "weight" | "targets">): Promise<void> {
  await put("goal:date", g.date);
  await put("goal:weight", String(g.weight));
  for (const k of GOAL_LINES) await put(`goal:target:${k}`, g.targets[k].trim());
  await put("goal:folded", "");
}

/** 到期后「先收起来」／「展开」：存的是被收起的那个验收日，空串＝没收 */
export async function setGoalsFolded(date: string | null): Promise<void> {
  await put("goal:folded", date ?? "");
}
