import { daysBetween } from "@/lib/dates";
import type { DayWeight } from "@/modules/supplement/data";
import { planOnly, type Touch } from "./comeback";

/**
 * 「收起休眠模块」的数据层（2026-12-22）。
 *
 * **为什么要有**：回来模式只管回来的第一天。第二天的平常总览仍然是一排 0——
 * 打卡 0/10（停了四个月）、卡路里 0（两个月）、时间轴 0/13、空的体重曲线。
 * 这些 0 不是「今天没做」，是「这块早就不用了」，却每天摆在最上面。
 *
 * **做法**：某一块 30 天以上没留痕迹 ⇒ 从总览收起（顶排的数、本周柱、体重曲线），
 * 留一行「已收起：…  展开」。**用一次就自动回来**——判据是痕迹，不是开关。
 *
 * ⚠️ 只收总览上的展示，**模块本身哪儿都没动**：侧栏照常能进，数据一条没少。
 * ⚠️ 日日学和待办**永远不收**：那是她的主线，收了总览就空了；它们停了归回来模式管。
 * ⚠️ 和回来模式一样是只读推导，不存「哪些被收起了」（localStorage 那个只是骨架提示）。
 */
export const DORMANT_DAYS = 30;

export type DormantKey = "plan" | "habit" | "cal" | "weight";

export const DORMANT_LABEL: Record<DormantKey, string> = {
  plan: "时间轴",
  habit: "打卡",
  cal: "卡路里",
  weight: "体重",
};

/**
 * 每一块看哪几项痕迹（键必须是 comeback.ts 的 `tableTouches` 给得出来的，否则永远读不到）。
 *
 * ⚠️ 时间轴看的是 `planOnly(...)` 那两项，不是整张表：待办的笔记和「今天做不了」也存在这两张表里
 * （`item_id` 是待办的 id）。看整张表的话，她在待办页每写一句进度，时间轴就被当成「刚用过」，永远收不起来。
 */
const SOURCES: Record<Exclude<DormantKey, "weight">, string[]> = {
  plan: [planOnly("plan_checks"), planOnly("plan_notes")],
  habit: ["habit_checkins"],
  cal: ["meal_log", "treat_log"],
};

function latest(ds: (string | null | undefined)[]): string | null {
  let m: string | null = null;
  for (const d of ds) if (d && (!m || d > m)) m = d;
  return m;
}

/**
 * 哪几块休眠了。
 *
 * ⚠️ **从没用过（没有任何痕迹）不算休眠**：新装机一条记录都没有，不能一打开就全是收起的。
 * ⚠️ 用的是「截至今天」的痕迹（`upto`），不是「今天之前」——今天用了一次，刷新就该回来。
 */
export function dormantKeys(
  today: string,
  touches: Record<string, Touch>,
  weightLog: Record<string, DayWeight>,
): DormantKey[] {
  const last: Record<DormantKey, string | null> = {
    plan: latest(SOURCES.plan.map((t) => touches[t]?.upto)),
    habit: latest(SOURCES.habit.map((t) => touches[t]?.upto)),
    cal: latest(SOURCES.cal.map((t) => touches[t]?.upto)),
    // 体重存在 app_settings 的 weight:<日期>:<am|pm> 里，日期就是量的那天
    weight: latest(Object.keys(weightLog).filter((d) => d <= today && (weightLog[d]?.am != null || weightLog[d]?.pm != null))),
  };
  return (Object.keys(last) as DormantKey[]).filter((k) => {
    const d = last[k];
    return d != null && daysBetween(d, today) >= DORMANT_DAYS;
  });
}
