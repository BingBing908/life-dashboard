import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { CARD, CARD_BTN, CARD_TITLE, PAGE, SUBCARD } from "@/lib/ui";
import { useSubPath } from "@/lib/hashRoute";
import { addDays, localDateOf, mondayOf, todayStr } from "@/lib/dates";
import {
  dayNumOf,
  getPeriodOn,
  latestDoneByItem,
  latestNoteByItem,
  listCheckStatus,
  listItems,
  matchesDay,
  setPeriodOn,
} from "@/modules/study-plan/data";
import { LINE_TARGETS } from "@/modules/study-plan/seed";
import {
  buildPlanLines,
  buildCodeLine,
  buildProjectLine,
  buildWeightLine,
  daysToAcceptance,
  type DaySnapshot,
  type LineCell,
} from "./fourLines";
import { isStaleStudyTodo, isStaleTodo, listTodos } from "@/modules/todo/data";
import { dayCalories, getCalTarget, getMeals, getWeightLog, setWeightEntry, type DayWeight } from "@/modules/supplement/data";
import { getCheckins, habitOnDay, listHabits } from "@/modules/habit-checkin/data";
import { listAllEntries } from "@/modules/study-log/data";
import { entryDone } from "@/modules/study-log/entryState";
import { CORE_BOARDS, getActiveBoards, inUse } from "@/modules/study-log/boards";
import { listExercises, nextExercise, passedOn } from "@/modules/study-log/code/exercise";
import { buildComeback, isAway, lastActiveBefore, tableTouches, type ComebackRow, type Touch } from "./comeback";
import { DORMANT_DAYS, DORMANT_LABEL, dormantKeys, type DormantKey } from "./dormant";
import {
  GOAL_LINES,
  defaultGoals,
  getGoals,
  saveGoals,
  setGoalsFolded,
  validWeight,
  weightTarget,
  type GoalLine,
  type Goals,
} from "./goals";

interface Props {
  onOpenModule: (id: string) => void;
}

interface Bar { done: number; total: number; isToday: boolean }
interface Stats {
  plan: { done: number; total: number };
  todo: { done: number; total: number; all: number };
  cal: { eaten: number; target: number; dinner: number };
  habit: { done: number; total: number };
  learn: { done: number; total: number };
  bars: (Bar | null)[];
  /** 四条线里的三条计划线（体重那格在渲染时算，见 fourLines.ts） */
  planLines: LineCell[];
  /** 回来模式的三件事；不在回来模式＝null（见 comeback.ts） */
  comeback: ComebackRow[] | null;
  /** 30 天以上没用、从总览收起的那几块（见 dormant.ts） */
  dormant: DormantKey[];
}

const DAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

/** 总览：今日各模块完成度（顶排，点进对应模块）+ 本周时间轴完成柱 + 最近七天体重趋势。
 *  2026-07-28 去掉了下面那排模块入口摘要卡（跟侧栏重复）。 */
// 体重目标、验收日原来写死在这儿和 seed.ts；2026-12-23 起她自己能改，见 goals.ts

/** 「这台设备上次算出来今天是回来模式」的渲染提示（值＝那天的日期）。
 *  ⚠️ 只用来决定数据读完之前画哪种骨架，免得先闪一下完整总览再换成三件事；
 *  **结论本身每次都从数据重算**（见 comeback.ts），这个 key 丢了、错了都不影响对错。 */
const COMEBACK_HINT_KEY = "pwt-comeback-day";
/** 同上，「上次算出来哪几块休眠」的骨架提示（逗号分隔的 DormantKey）。结论每次从数据重算 */
const DORMANT_HINT_KEY = "pwt-dormant";

/** 顶排剩几张卡就用几列（Tailwind 要看得见完整类名，所以写成表，别拼字符串）。
 *  5 张那档就是原来的写法；收起几张之后不换列数的话，剩下的会挤在左边留一大片空 */
const METRIC_COLS: Record<number, string> = {
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5",
};

/**
 * 回来模式的那张卡：隔了一阵没用再打开，总览只给这三件事（判据和取数都在 `comeback.ts`）。
 *
 * ⚠️ 文案刻意**不写「你 N 天没来了」**：复习页的「晚了 47 天」已经证明这种数字只会劝退，
 * 她停下来之后本来就在自责，首页不需要再报一次数。
 * ⚠️ 顶层组件，别挪进 DashboardShell 函数体里（全站那条规矩）。
 */
function ComebackCard({ rows, onShowFull }: { rows: ComebackRow[]; onShowFull: () => void }) {
  const left = rows.filter((r) => r.state === "pending").length;
  return (
    <div className={cn("mb-6", CARD)}>
      <h2 className={CARD_TITLE}>{left === 0 ? "今天的都做完了" : "有一阵没来了"}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {left === 0 ? "这就算回来了。明天打开是平常的总览。" : "落下的不用补。今天只做这几件，做完就算回来了。"}
      </p>
      {/* 窄屏那一档显式 grid-cols-1（全站规矩：不写的话长标题会把 auto 轨道顶开） */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        {rows.map((r) => {
          const hash = r.hash;
          const body = (
            <>
              <div className="text-sm text-muted-foreground">{r.state === "done" ? `✓ ${r.label}` : r.label}</div>
              <div className={cn("mt-1 text-base font-medium", r.state !== "pending" && "text-muted-foreground")}>{r.text}</div>
              {r.sub && <div className="mt-0.5 text-xs text-muted-foreground">{r.sub}</div>}
            </>
          );
          // 跳转走 hash（同 openTable）：Tauri 桌面端也通用
          return r.state === "pending" && hash ? (
            // flex-col：<button> 被网格拉高后默认把内容垂直居中，三格的字就对不齐了
            <button key={r.key} onClick={() => { window.location.hash = hash; }} className={cn(CARD_BTN, "flex flex-col")}>
              {body}
            </button>
          ) : (
            <div key={r.key} className={SUBCARD}>
              {body}
            </div>
          );
        })}
      </div>
      <button onClick={onShowFull} className="mt-4 text-sm text-primary hover:underline">
        看完整总览 →
      </button>
    </div>
  );
}

/**
 * 「定下一个目标」的小表单（2026-12-23）：到哪天、三条线各到哪、体重到多少。
 * ⚠️ 顶层组件（一排输入框，嵌进 DashboardShell 会每敲一字失焦）。
 * ⚠️ 草稿型：初值只取一次，所以调用方必须等 goals 读完才渲染它。
 * ⚠️ 上一个目标已经过期时日期框留空——预填一个过期日期等于让她先删再填。
 */
function GoalEditor({
  goals,
  today,
  onSave,
  onCancel,
}: {
  goals: Goals;
  today: string;
  onSave: (g: Pick<Goals, "date" | "weight" | "targets">) => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(goals.date > today ? goals.date : "");
  const [weight, setWeight] = useState(String(goals.weight));
  const [targets, setTargets] = useState<Record<GoalLine, string>>(goals.targets);
  const w = Number(weight);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date) && date > today;
  const ok = dateOk && validWeight(w) && GOAL_LINES.every((k) => targets[k].trim());
  const field = "h-8 w-full rounded-md border bg-card px-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/40";
  const label = "mb-1 block text-xs text-muted-foreground";
  return (
    <div className={cn("mb-3", SUBCARD)}>
      {/* 两排：日期和体重是短的，放一排；三条线的目标是一句话，各占三分之一才放得下
          （第一版五个挤一排，线上实看一句十几个字的目标只露出前七个字） */}
      <div className="mb-2 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[11rem_9rem]">
        <label>
          <span className={label}>到哪天</span>
          <input type="date" min={addDays(today, 1)} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
        </label>
        <label>
          <span className={label}>体重　到多少 kg</span>
          <input type="number" step="0.5" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} className={field} />
        </label>
      </div>
      <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-3">
        {GOAL_LINES.map((k) => (
          <label key={k}>
            <span className={label}>{LINE_TARGETS.find((l) => l.key === k)?.name ?? k}　到那天要到哪</span>
            <input value={targets[k]} onChange={(e) => setTargets((t) => ({ ...t, [k]: e.target.value }))} className={field} />
          </label>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          onClick={() => onSave({ date, weight: w, targets })}
          disabled={!ok}
          className="shrink-0 rounded-md bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-40"
        >
          定了
        </button>
        <button onClick={onCancel} className="shrink-0 rounded-md border bg-card px-3 py-1 text-xs hover:bg-accent">
          取消
        </button>
        <span className="text-xs text-muted-foreground">{dateOk ? "只换这张卡和体重曲线上的目标，记录都不动" : "日期要选今天之后的一天"}</span>
      </div>
    </div>
  );
}

export function DashboardShell({ onOpenModule }: Props) {
  // 总览的三档显示，都是换页级的状态 ⇒ 进 hash，刷新不丢：
  //   #/dashboard       默认：回来模式时只有三件事；平常＝总览，休眠的几块收着
  //   #/dashboard/full  回来模式下点「看完整总览」＝**平常的总览**（休眠的照样收着）
  //   #/dashboard/all   再点「展开」＝什么都不收
  // ⚠️ full 不能顺手把休眠的也摊开（第一版就是这么写的）：回来第一天点开看到的又是一排 0，
  //    而且「收起之后长什么样」在回来模式那天根本看不到。
  const [sub, nav] = useSubPath("dashboard");
  const all = sub[0] === "all";
  const full = all || sub[0] === "full";
  const [comebackHint] = useState(() => {
    try {
      return localStorage.getItem(COMEBACK_HINT_KEY) === todayStr();
    } catch {
      return false;
    }
  });
  const [dormantHint] = useState<DormantKey[]>(() => {
    try {
      return (localStorage.getItem(DORMANT_HINT_KEY) ?? "").split(",").filter((k) => k in DORMANT_LABEL) as DormantKey[];
    } catch {
      return [];
    }
  });
  const [periodOn, setPeriodState] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [weightLog, setWeightLog] = useState<Record<string, DayWeight>>({});
  // 四条线的目标（到哪天、各到哪）。null＝还没读完：这期间不显示倒计时，免得先闪一下默认的旧日期
  const [goals, setGoals] = useState<Goals | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const today = todayStr();
  const yesterday = addDays(today, -1);
  // 两格：前晚睡前（**昨天**的 pm）· 今晨空腹（今天的 am），跟饮食页同一个口径
  // （2026-07-29 Rosie 要求统一）。这两个数的差＝一夜的变化。
  // ⚠️ 故意不做「今晚睡前」那一格：她睡前不开界面，睡前体重本来就是**第二天早上
  // 当「前晚」一起补**的。所以两格就够，加第三格反而是多余的入口。
  const [wLastPm, setWLastPm] = useState("");
  const [wAm, setWAm] = useState("");
  /** 下面那一大批读库有没有失败（失败时各格一直是「…」，得有一句话说明不是还在读） */
  const [loadFailed, setLoadFailed] = useState(false);

  /**
   * 隔夜开着：`today` 是渲染时算的，没有东西触发渲染它就一直停在昨天。
   * 每分钟、以及窗口回到前台时看一眼，日期翻了就重渲染一次 ⇒ 下面那个 effect（依赖 `today`）跟着重读。
   * ⚠️ 不能只靠「她下一次点什么」来触发：那一次往往正是在体重框里打字，重读会把框里的值换成新一天的，
   *   刚打的第一个字就没了。
   */
  const [, setDayTick] = useState(0);
  useEffect(() => {
    const check = () => {
      if (todayStr() !== today) setDayTick((n) => n + 1);
    };
    const timer = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [today]);

  // 依赖 today：日期翻了整批重读（原来是 []，隔夜开着的页面上「今天」的数、两格体重都还是昨天的）。
  // 这里面**只有读**（和两条 localStorage 的骨架提示），重跑没有副作用。
  useEffect(() => {
    // 重跑时上一轮可能还没读完：它晚到的结果不能盖掉这一轮的
    let alive = true;
    setLoadFailed(false);
    getPeriodOn()
      .then((v) => {
        if (alive) setPeriodState(v);
      })
      .catch(() => {});
    getGoals()
      .then((v) => {
        if (alive) setGoals(v);
      })
      .catch(() => {
        if (alive) setGoals(defaultGoals());
      });
    getWeightLog().then((w) => {
      if (!alive) return;
      setWeightLog(w);
      setWLastPm(w[yesterday]?.pm != null ? String(w[yesterday].pm) : "");
      setWAm(w[today]?.am != null ? String(w[today].am) : "");
    }).catch(() => {});
    (async () => {
      const tNum = dayNumOf(today);
      const [items, todos, meals, calTarget, eaten, habits, checkins, entries, latestDone, latestNote] =
        await Promise.all([
          listItems(),
          listTodos(),
          getMeals(today),
          getCalTarget(),
          dayCalories(today),
          listHabits(),
          getCheckins(8),
          listAllEntries(),
          latestDoneByItem(),
          latestNoteByItem(),
        ]);
      const todayCheck = await listCheckStatus(today);
      const todayPlan = items.filter((i) => matchesDay(i, tNum, today));
      const planDone = todayPlan.filter((i) => todayCheck.get(i.id) === "done").length;

      // ⚠️ 顶排的「待办」只数**今天该做的**（标了今天、或过期没做的），不是全部待办；
      // 全部条数放在副标题里，免得跟待办页看到的总数对不上（2026-07-28 Rosie 反馈）。
      // ⚠️⚠️ 已完成的只算**今天**完成的（按 done_at 分流，跟待办页和时间轴工作域同一条规则）。
      // 原来只判 `due_date <= today`，于是**历史上**标过「今天」又做完的待办永远留在这个
      // 分母里、还算作已完成——攒了十几条之后每天一睁眼就显示「11/11 今天要做」，
      // 看着像全做完了，实际今天一件没动（2026-07-29 Rosie 截图发现）。
      const todayTodos = todos.filter(
        (t) => t.due_date && t.due_date <= today && (!t.done || localDateOf(t.done_at) === today) && !isStaleStudyTodo(t, today) && !isStaleTodo(t, today) && t.source !== "study",
      );
      const todoDone = todayTodos.filter((t) => t.done).length;
      // 「全部」同待办页「全部」那个框：正在进行的。学习影子和放久了的（isStaleTodo）都不算
      const todoAll = todos.filter((t) => !t.done && t.source !== "study" && !isStaleTodo(t, today)).length;

      // 晚餐可吃 = 目标 − 今天已吃的一切（三餐+饮品+零食）+ 晚餐自己。
      // `eaten` 来自 dayCalories，本就含饮品零食；这里必须跟饮食页同一个算法，
      // 否则两处「晚餐还能吃」对不上（2026-07-28 一起修）。
      const dn = meals.晚.calories ?? 0;

      const todayHabits = habits.filter((h) => habitOnDay(h, tNum));
      const habitDone = todayHabits.filter((h) => checkins.get(h.id)?.has(today)).length;

      // 收起来的板块不催（boards.ts）。代码题不挂日期：过了的那天才有 entry_date，
      // 所以工作日还没写的时候，分母要替「今天这一道」补 1
      const active = await getActiveBoards().catch(() => new Set(CORE_BOARDS));
      const todayEntries = inUse(entries, active).filter((e) => e.entry_date === today && e.kind !== "note");
      const exs = listExercises(entries);
      const codeOwed = tNum <= 5 && passedOn(exs, today) === 0 && nextExercise(exs) ? 1 : 0;
      const learnDone = todayEntries.filter(entryDone).length;

      const weekMon = mondayOf(today);
      const bars: (Bar | null)[] = [];
      // 「四条线」的本周推进天数复用这同一个循环的打卡快照，别为它再查一遍库
      const week: DaySnapshot[] = [];
      for (let d = 0; d < 7; d++) {
        const date = addDays(weekMon, d);
        if (date > today) {
          bars.push(null);
          continue;
        }
        const cs = await listCheckStatus(date);
        week.push({ date, dayNum: d + 1, status: cs });
        const dayItems = items.filter((i) => matchesDay(i, d + 1, date));
        const done = dayItems.filter((i) => cs.get(i.id) === "done").length;
        bars.push({ done, total: dayItems.length, isToday: date === today });
      }

      // 回来模式：隔了一阵没留痕迹 ⇒ 总览只给三件事。算不出来就当没有，别连累整个总览
      // 各表最后留痕：回来模式和「收起休眠模块」共用这一次查询
      let touches: Record<string, Touch> = {};
      try {
        touches = await tableTouches(today);
      } catch {
        touches = {};
      }
      let dormant: DormantKey[] = [];
      try {
        dormant = dormantKeys(today, touches, await getWeightLog());
      } catch {
        dormant = [];
      }
      // 这一轮已经作废（日期又翻了、或页面卸载了）：别拿过期的结论去写提示和画面
      if (!alive) return;
      try {
        if (dormant.length) localStorage.setItem(DORMANT_HINT_KEY, dormant.join(","));
        else localStorage.removeItem(DORMANT_HINT_KEY);
      } catch {
        // 同下：写不了只是少一个骨架提示
      }

      let comeback: ComebackRow[] | null = null;
      try {
        const last = lastActiveBefore(today, entries, todos, touches);
        if (isAway(last, today)) comeback = buildComeback(entries, todos, today, entryDone, active);
      } catch {
        comeback = null;
      }
      try {
        if (comeback) localStorage.setItem(COMEBACK_HINT_KEY, today);
        else localStorage.removeItem(COMEBACK_HINT_KEY);
      } catch {
        // 隐私模式写不了 localStorage：只是少一个骨架提示
      }

      setStats({
        comeback,
        dormant,
        plan: { done: planDone, total: todayPlan.length },
        todo: { done: todoDone, total: todayTodos.length, all: todoAll },
        cal: { eaten, target: calTarget, dinner: calTarget - (eaten - dn) },
        habit: { done: habitDone, total: todayHabits.length },
        learn: { done: learnDone, total: todayEntries.length + codeOwed },
        bars,
        // 顺序＝代码 → 项目 → 英语 → 体重（体重在渲染时另算）。前两条的数据源是日日学的
        // code 板块和项目台账（entries 这里本来就取了），不是时间轴。
        planLines: [
          buildCodeLine(entries, today),
          buildProjectLine(entries, today),
          ...buildPlanLines(items, week, latestDone, latestNote, today, entries),
        ],
      });
    })().catch(() => {
      if (alive) setLoadFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [today, yesterday]);

  async function togglePeriod() {
    const next = !periodOn;
    setPeriodState(next);
    await setPeriodOn(next);
  }

  /** 存一格体重。date 可以是昨天（「前晚睡前」写的就是昨天的 pm） */
  async function saveWeight(date: string, slot: "am" | "pm", str: string) {
    const v = str.trim() === "" ? null : Number(str);
    if (v != null && !isFinite(v)) return;
    await setWeightEntry(date, slot, v);
    setWeightLog((prev) => ({
      ...prev,
      [date]: {
        am: slot === "am" ? v : prev[date]?.am ?? null,
        pm: slot === "pm" ? v : prev[date]?.pm ?? null,
      },
    }));
  }

  /** 跳到小表格的某张表（走 hash，Tauri 桌面端也通用；别写成 github.io 的完整网址） */
  function openTable(tableId: string) {
    window.location.hash = `/mini-table/${tableId}`;
  }
  const openPlanWeekTable = () => openTable("tbl-plan-week");

  // 空腹体重：只取**最近 7 天**（Rosie 要求，全历史挤在一起看不清曲线）。
  // x 按「第几天」定位而不是按第几个点，所以没记的那天会留空档、曲线不会被拉直。
  const wDays = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const wPts = wDays
    .map((d, i) => ({ d, i, v: weightLog[d]?.am ?? null }))
    .filter((p): p is { d: string; i: number; v: number } => p.v != null);

  // 「四条线」体重那格用的是**全历史最近一次**空腹体重，不是上面曲线的七天窗口——
  // 曲线只画最近七天（她要的），但「离目标还差多少」不该因为她八天没记就变成空白。
  const lastAm = (() => {
    const ds = Object.keys(weightLog).filter((d) => weightLog[d]?.am != null).sort();
    return ds.length ? (weightLog[ds[ds.length - 1]].am as number) : null;
  })();

  const g = goals ?? defaultGoals();
  const weightGoal = g.weight;
  const goalMd = g.date.slice(5).replace("-", "/");
  /** 距验收日还有几天；负数＝已经过了 */
  const daysLeft = daysToAcceptance(today, g.date);
  const smallBtn = "shrink-0 rounded-md border px-2.5 py-1 text-xs transition-colors hover:bg-accent";
  const primaryBtn = "shrink-0 rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground";

  async function saveGoal(next: Pick<Goals, "date" | "weight" | "targets">) {
    setGoals({ ...next, folded: false });
    setEditingGoal(false);
    await saveGoals(next);
  }
  async function foldGoal(on: boolean) {
    setGoals({ ...g, folded: on });
    await setGoalsFolded(on ? g.date : null);
  }

  const s = stats;
  const cb = s?.comeback ?? null;
  // 只显示三件事、把下面整页收起来：数据读完前按上次的提示猜，读完后以算出来的为准
  const focus = (s ? !!cb : comebackHint) && !full;
  // 休眠的几块：只有 `#/dashboard/all` 才全部摊开
  const dormant = s ? s.dormant : dormantHint;
  const hidden = new Set<DormantKey>(all ? [] : dormant);
  // 柱状图按条数画：全周最忙那天的条数当满格，各天之间才可比
  const weekDone = s ? s.bars.reduce((n, b) => n + (b?.done ?? 0), 0) : 0;
  const weekTotal = s ? s.bars.reduce((n, b) => n + (b?.total ?? 0), 0) : 0;
  const barMax = Math.max(1, ...(s?.bars ?? []).map((b) => b?.total ?? 0));
  // ⚠️ 顶排顺序＝**按她每天真实的使用频率排**，不按模块注册顺序（2026-07-30 Rosie 指定：
  // 日日学 → 待办 → 时间轴 → 打卡 → 卡路里）。来自第 5 课用户访谈那次自查：她答「每天真在
  // 用的是日日学和待办，时间轴也用到」——那三个都是「看完就有动作」的决策型数字，所以排前面；
  // 卡路里/打卡是状态型、偶尔看，排后面。改顺序就改这个数组，别去动网格。
  // key 为 null＝永远不收（日日学、待办是主线）；其余按 dormant.ts 的判据可能被收起
  // 顶排里被收起了几张（体重不在顶排，不算）
  const hiddenMetrics = (["plan", "habit", "cal"] as DormantKey[]).filter((k) => hidden.has(k)).length;
  const metrics: { key: DormantKey | null; label: string; value: string; sub: string; id: string }[] = s
    ? [
        { key: null, label: "日日学", value: `${s.learn.done}/${s.learn.total}`, sub: "今天看完", id: "study-log" },
        {
          key: null,
          label: "待办",
          value: `${s.todo.done}/${s.todo.total}`,
          sub: `今天要做${s.todo.all > s.todo.total ? ` · 未完成共 ${s.todo.all}` : ""}`,
          id: "todo",
        },
        { key: "plan", label: "时间轴", value: `${s.plan.done}/${s.plan.total}`, sub: "今日已完成", id: "study-plan" },
        { key: "habit", label: "打卡", value: `${s.habit.done}/${s.habit.total}`, sub: "今日习惯", id: "todo" },
        {
          key: "cal",
          label: "卡路里",
          value: `${s.cal.eaten}`,
          sub: `目标 ${s.cal.target} · 晚餐${s.cal.dinner < 0 ? `超${-s.cal.dinner}` : `可吃 ${s.cal.dinner}`}`,
          id: "supplement",
        },
      ]
    : [];

  return (
    <div className={PAGE}>
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-2xl font-semibold">总览</h1>
        <span className="text-sm text-muted-foreground">{todayStr()}</span>
        <button
          onClick={togglePeriod}
          title="经期模式：自动隐藏腹部相关训练、暂停所有保健品（全应用生效）"
          className={cn(
            "ml-auto rounded-full border px-3 py-1 text-sm transition-colors",
            periodOn ? "border-pink-300 bg-pink-50 text-pink-700" : "text-muted-foreground hover:bg-accent",
          )}
        >
          🩸 经期{periodOn ? "中 · 已避开腹部 + 停保健品" : "模式"}
        </button>
      </div>

      {loadFailed && <p className="mb-4 text-sm text-muted-foreground">没读出来，刷新试试。</p>}

      {cb && !full && <ComebackCard rows={cb} onShowFull={() => nav(["full"])} />}
      {/* 往回退一档：all → full（回来模式）或默认；full → 三件事 */}
      {all && dormant.length > 0 ? (
        <button onClick={() => nav(cb ? ["full"] : [])} className="mb-4 block text-sm text-primary hover:underline">
          ← 收起 {DORMANT_DAYS} 天没用的
        </button>
      ) : full && cb ? (
        <button onClick={() => nav([])} className="mb-4 block text-sm text-primary hover:underline">
          ← 只看今天的三件事
        </button>
      ) : null}

      {/* 回来模式下，下面这些（顶排五个数、本周柱、体重、四条线）整段收起——
          它们此刻只会显示一排 0。数据都还在，点「看完整总览」原样出来。 */}
      {!focus && (
        <>
      {/* 今日各模块完成度 */}
      <div className={cn("grid gap-3", hidden.size > 0 ? "mb-2" : "mb-6", METRIC_COLS[5 - hiddenMetrics] ?? METRIC_COLS[5])}>
        {s
          ? metrics.filter((m) => m.key === null || !hidden.has(m.key)).map((m) => (
              <button
                key={m.label}
                onClick={() => onOpenModule(m.id)}
                className={CARD_BTN}
              >
                <div className="text-sm text-muted-foreground">{m.label}</div>
                <div className="mt-1 text-2xl font-medium">{m.value}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{m.sub}</div>
              </button>
            ))
          : Array.from({ length: 5 - hiddenMetrics }).map((_, i) => (
              <div key={i} className={CARD}>
                <div className="text-sm text-muted-foreground">…</div>
                <div className="mt-1 text-2xl font-medium">—</div>
              </div>
            ))}
      </div>

      {/* 收起的那几块留一行字：知道它们还在、怎么找回来。用一次就自动回来，不用来这儿点 */}
      {hidden.size > 0 && (
        <p className="mb-6 text-xs text-muted-foreground">
          {DORMANT_DAYS} 天以上没用的先收起了：{dormant.map((k) => DORMANT_LABEL[k]).join(" · ")}。用一次就自动回来。{" "}
          <button onClick={() => nav(["all"])} className="text-primary hover:underline">
            展开
          </button>
        </p>
      )}

      {/* 本周时间轴完成：柱子按「条数」画（不是按比例），左侧带刻度，一眼看出总量和完成了多少 */}
      {!hidden.has("plan") && (
      <div className={cn("mb-6", CARD)}>
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-medium">本周时间轴完成</h2>
          {s && (
            <span className="text-xs text-muted-foreground">
              本周已完成 <b className="text-foreground">{weekDone}</b> / {weekTotal} 项
            </span>
          )}
          <button onClick={openPlanWeekTable} className="ml-auto text-xs text-primary hover:underline">
            本周复盘 →
          </button>
        </div>
        {/* 灰底＝当天该做的总条数，蓝色＝已完成；柱高统一按 barMax 换算，所以各天之间可比 */}
        <div className="flex gap-2" style={{ height: 96 }}>
          <div className="flex w-6 shrink-0 flex-col justify-between py-0.5 text-right text-[10px] text-muted-foreground">
            <span>{barMax}</span>
            <span>{Math.round(barMax / 2)}</span>
            <span>0</span>
          </div>
          <div className="flex flex-1 items-end justify-between gap-2">
            {(s?.bars ?? Array.from({ length: 7 }, () => null)).map((b, i) => (
              <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1" style={{ height: "100%" }}>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {b ? `${b.done}/${b.total}` : ""}
                </span>
                <div className="relative flex w-full flex-1 items-end">
                  {b && (
                    <div
                      className="w-full rounded-t bg-muted"
                      style={{ height: `${(b.total / barMax) * 100}%` }}
                      title={`${DAY_LABELS[i]}：该做 ${b.total} 项，完成 ${b.done} 项`}
                    >
                      <div
                        className={cn(
                          "absolute bottom-0 w-full rounded-t",
                          b.isToday ? "bg-primary" : "bg-primary/50",
                        )}
                        style={{ height: `${(b.done / barMax) * 100}%` }}
                      />
                    </div>
                  )}
                </div>
                <span className={cn("text-[11px]", b?.isToday ? "font-medium text-primary" : "text-muted-foreground")}>
                  {DAY_LABELS[i]}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      )}

      {/* 体重趋势（空腹体重，朝 12/27 目标线） */}
      {!hidden.has("weight") && (
      <div className={cn("mb-6", CARD)}>
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-medium">最近七天体重趋势</h2>
          <span className="text-xs text-muted-foreground">
            目标{daysLeft >= 0 ? ` ${goalMd}` : ""} ≤ {weightGoal}kg
          </span>
          {/* 口径跟饮食页统一（2026-07-29）：前晚睡前 → 今晨空腹，这两个数的差＝一夜的变化。
              只有两格是对的：她睡前不开界面，睡前体重第二天早上当「前晚」一起补。 */}
          <label className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
            前晚睡前
            <input type="number" step="0.1" value={wLastPm} onChange={(e) => setWLastPm(e.target.value)}
              onBlur={(e) => saveWeight(yesterday, "pm", e.target.value)}
              className="h-7 w-16 rounded-md border bg-transparent px-2 text-sm" /> kg
          </label>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            今晨空腹
            <input type="number" step="0.1" value={wAm} onChange={(e) => setWAm(e.target.value)}
              onBlur={(e) => saveWeight(today, "am", e.target.value)}
              className="h-7 w-16 rounded-md border bg-transparent px-2 text-sm" /> kg
          </label>
        </div>
        {wPts.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">最近七天还没记空腹体重，记两天就有曲线了。</p>
        ) : (
          (() => {
            const W = 640, H = 130, padX = 26, padY = 20;
            const vals = wPts.map((p) => p.v);
            // 纵轴只按这七天的实测值取范围（不再把 58 目标塞进来压平曲线），
            // 目标线在范围内才画——否则 3 公斤的差距会让 0.3 公斤的日间波动看不见。
            const lo = Math.min(...vals), hi = Math.max(...vals);
            const span = Math.max(1, hi - lo);
            const yMin = lo - span * 0.35;
            const yMax = hi + span * 0.35;
            const x = (dayIdx: number) => padX + (dayIdx * (W - padX * 2)) / 6;
            const y = (v: number) => H - padY - ((v - yMin) / (yMax - yMin)) * (H - padY * 2);
            const line = wPts
              .map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`)
              .join(" ");
            const goalInRange = weightGoal >= yMin && weightGoal <= yMax;
            const last = wPts[wPts.length - 1];
            const first = wPts[0];
            const delta = wPts.length > 1 ? last.v - first.v : 0;
            return (
              <div>
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 130 }} preserveAspectRatio="none">
                  {goalInRange && (
                    <line x1={padX} y1={y(weightGoal)} x2={W - padX} y2={y(weightGoal)}
                      stroke="#1D9E75" strokeWidth={1} strokeDasharray="4 4" />
                  )}
                  <path d={line} fill="none" stroke="#378ADD" strokeWidth={2}
                    strokeLinecap="round" strokeLinejoin="round" />
                  {wPts.map((p) => (
                    <circle key={p.d} cx={x(p.i)} cy={y(p.v)} r={3} fill="#378ADD" />
                  ))}
                </svg>
                <div className="flex justify-between text-[10px] tabular-nums text-muted-foreground">
                  {wDays.map((d) => (
                    <span key={d} className={cn("flex-1 text-center", d === today && "font-medium text-primary")}>
                      {d.slice(5).replace("-", "/")}
                    </span>
                  ))}
                </div>
                <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                  <span>
                    最新 <b className="text-foreground">{last.v}kg</b>
                    {last.v > weightGoal ? `（离目标 ${(last.v - weightGoal).toFixed(1)}）` : "（已达标 🎉）"}
                  </span>
                  {wPts.length > 1 && (
                    <span>
                      七天{delta <= 0 ? "掉了 " : "涨了 "}
                      <b className={delta <= 0 ? "text-emerald-600" : "text-amber-600"}>
                        {Math.abs(delta).toFixed(1)}kg
                      </b>
                    </span>
                  )}
                  {!goalInRange && <span>目标线 {weightGoal}kg 不在这七天的范围内</span>}
                </div>
              </div>
            );
          })()
        )}
      </div>
      )}

      {/* ───────── 四条线（页面最下，2026-07-30 加） ─────────
          整页由此读出一条缩放递进：顶排＝**今天**做了没有 → 本周柱＝**这周**漏了什么
          → 这里＝**到验收日**能不能到。原来缺的正是最后这一层。
          ⚠️ 为什么没有进度条/百分比、每一格的数据从哪来，全在 `fourLines.ts` 顶部注释里。 */}
      {/* 目标到期（2026-12-23）：过了验收日不再倒数成负数，给两个出口——定下一个／先收起来。
          收起来＝整张卡缩成一行；定了新日期自动展开（goal:folded 记的是被收起的那个日期）。 */}
      {goals && daysLeft < 0 && goals.folded && !editingGoal ? (
        <div className={cn("mb-6 flex flex-wrap items-center gap-x-3 gap-y-1.5", CARD)}>
          <h2 className="text-sm font-medium">四条线</h2>
          <span className="min-w-[8rem] flex-1 text-xs text-muted-foreground">{goalMd} 的目标到期了，先收着。</span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <button onClick={() => setEditingGoal(true)} className={primaryBtn}>
              定下一个目标
            </button>
            <button onClick={() => void foldGoal(false)} className={smallBtn}>
              展开
            </button>
          </span>
        </div>
      ) : (
      <div className={cn("mb-6", CARD)}>
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2 className="text-sm font-medium">四条线</h2>
          {goals &&
            (daysLeft > 0 ? (
              <span className="text-xs text-muted-foreground">
                距 {goalMd} 还有 <b className="text-foreground">{daysLeft}</b> 天
              </span>
            ) : daysLeft === 0 ? (
              <span className="text-xs text-foreground">今天就是 {goalMd}，定的日子到了</span>
            ) : (
              <span className="text-xs text-foreground">{goalMd} 的目标到期了</span>
            ))}
          {goals &&
            !editingGoal &&
            (daysLeft < 0 ? (
              <>
                <button onClick={() => setEditingGoal(true)} className={primaryBtn}>
                  定下一个目标
                </button>
                <button onClick={() => void foldGoal(true)} className={smallBtn}>
                  先收起来
                </button>
              </>
            ) : (
              <button onClick={() => setEditingGoal(true)} className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                改目标
              </button>
            ))}
          <span className="ml-auto text-xs text-muted-foreground">
            点一格进去看
          </span>
        </div>
        {editingGoal && goals && <GoalEditor goals={goals} today={today} onSave={(n) => void saveGoal(n)} onCancel={() => setEditingGoal(false)} />}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {s
            ? [...s.planLines, buildWeightLine(lastAm, weightGoal)].map((l) => (
                <button
                  key={l.key}
                  onClick={() => onOpenModule(l.moduleId)}
                  // 暂停的线整格压暗：既不消失（她说的是"暂时"停），也不抢注意力
                  className={cn(CARD_BTN, "flex flex-col gap-1", l.paused && "opacity-55")}
                >
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-sm font-medium">{l.name}</span>
                    {l.warn && (
                      <span className="text-xs text-amber-600" title="这条线断了">
                        ⚠
                      </span>
                    )}
                  </div>
                  {/* 进度指针：她自己写的那句话，原样显示、不解析 */}
                  <div
                    className={cn("text-base", l.pointer ? "text-foreground" : "text-muted-foreground")}
                    title={l.pointerFrom ?? undefined}
                  >
                    {l.pointer ?? "还没有进度记录"}
                  </div>
                  <div className={cn("text-xs", l.warn ? "text-amber-600" : "text-muted-foreground")}>
                    {l.status}
                  </div>
                  {/* 第三行的目标走 goals（她自己定的），不直接用 fourLines 带出来的 seed 默认值 */}
                  <div className="mt-auto pt-1 text-xs text-muted-foreground">
                    {l.key === "weight" ? weightTarget(weightGoal) : g.targets[l.key]}
                  </div>
                </button>
              ))
            : Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className={cn(CARD, "text-sm text-muted-foreground")}>
                  …
                </div>
              ))}
        </div>
      </div>
      )}

        </>
      )}

      {/* 原来这儿有一排「模块入口摘要卡」（时间轴/待办/饮食/日日学/小表格），
          2026-07-28 Rosie 要求删除：左边侧栏已经能进各模块，顶排完成度卡也能点进去，
          这排纯属重复，还把总览拉得很长。各模块的 `Card` 组件因此在总览里不再被用到
          （registry 里仍保留，将来做仪表盘自定义布局时可以复用）。 */}
    </div>
  );
}
