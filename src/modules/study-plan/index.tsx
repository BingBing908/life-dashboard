import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type PlanState } from "@/components/DoneToggle";
import { Fireworks } from "@/components/Fireworks";
import { QuickAdd } from "@/components/QuickAdd";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { PAGE } from "@/lib/ui";
import { addDays, formatDateCn, mondayOf, todayStr } from "@/lib/dates";
import { useSubPath } from "@/lib/hashRoute";
import { type AppModule } from "../types";
import {
  applyPeriod,
  createItem,
  CYCLE_PHASES,
  cycleWeekOf,
  dayNumOf,
  editItemFrom,
  isEnded,
  spanFrom,
  getCycleStart,
  getPeriodOn,
  listAllItems,
  listChecks,
  listCheckStatus,
  listItems,
  listNotes,
  matchesDay,
  seedIfEmpty,
  setCheckStatus,
  setNote,
  toggleCheck,
  TRACKS,
  excludeItemDate,
  retireOrDeleteItem,
  updateItemUrl,
  type CheckStatus,
  type PlanItem,
  type Track,
} from "./data";
import {
  createTodo,
  isStaleStudyTodo,
  isStaleTodo,
  listTodos,
  todosOnDate,
  toggleTodo,
  type Todo,
} from "../todo/data";
import { getMeals } from "../supplement/data";
import { listAllEntries } from "../study-log/data";
import { todayStudySummary } from "../study-log/entryState";

import {
  DAY_NAMES,
  DOMAINS,
  type Domain,
  TRACK_STYLE,
  autoDomainKey,
  domainEndMin,
  domainItems,
  domainSlot,
  domainTimeLabel,
  nowMinutes,
  pickCheer,
  slotEndMin,
  slotStartMin,
  workWindowFromSchedule,
} from "./domains";
import { ItemRow, MiniBar, ThreeRowCard } from "./rows";

/**
 * ⚠️⚠️ **「原定计划不给删」那道锁 2026-09-22 拆掉了**（她原话：「为什么只有这一个是可以删掉的，
 * 我的预期应该是全部可灵活调整，也就是全部可以删」）。
 *
 * 原来靠 `isSeedItem`（SEED_IDS 确定性 id + SEED_KEYS 内容指纹）挡住种子条目的删除按钮，
 * 只放开自己加的「计划外」——**那道锁存在的唯一理由是「删除会把计划从模板里永久拿掉」**。
 * 现在时间轴的删除改成了「今天不做这个」（`excludeItemDate` 往 days 挂 `!今天`，
 * 重复规则和历史打卡全不动），误删模板这件事根本不会发生，锁自然没必要了。
 * 想找那两个集合的历史原因（经期换名踩坑、足弓重建成孤儿行）翻 git log 这一行。
 */

/** 两个视图，进 hash 子路径（当前＝无子段，见 lib/hashRoute.ts 的约定）：
 *  「当前」＝此刻该干什么——全天轴自动跟随时间 + 当前领域的卡片，进来就动手；
 *  「本周」＝七天的条目列表，给非今天的条目写说明、补勾过去的天。
 *  原来还有「今天」（全天紧凑清单）和「路线」两个视图：2026-09-20 起页面上就没有入口了
 *  （今天和日程周视图重合、路线搬去了日程页），2026-12-30 把代码删掉。
 *  旧网址 #/study-plan/today、/roadmap 现在落到「当前」。 */
const PLAN_TABS = ["current", "week"] as const;

type PlanTab = (typeof PLAN_TABS)[number];

function Card() {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [items, checks, cycleStart] = await Promise.all([
        listItems(),
        listChecks(todayStr()),
        getCycleStart(),
      ]);
      if (items.length === 0) {
        setText("点击进入，生成你的第一份周计划。");
        return;
      }
      const dayNum = dayNumOf(todayStr());
      const todays = items.filter((i) => matchesDay(i, dayNum, todayStr()));
      const done = todays.filter((i) => checks.has(i.id)).length;
      const week = cycleStart ? cycleWeekOf(cycleStart, todayStr()) : 1;
      setText(`今日 ${done}/${todays.length} 项 · 周期第 ${week} 周`);
    })().catch(() => setText("点击进入查看。"));
  }, []);

  return <p className="text-sm text-muted-foreground">{text ?? "加载中…"}</p>;
}

function Page() {
  const [items, setItems] = useState<PlanItem[]>([]);
  const [checkMap, setCheckMap] = useState<Map<string, CheckStatus>>(new Map());
  const [cycleStart, setCycleStart] = useState<string | null>(null);
  // tab 进 URL（#/study-plan/week；**当前＝无子段**，是默认视图）
  // ——在任意 tab 里刷新都不再被弹回默认
  const [sub, navSub] = useSubPath("study-plan");
  const tab: PlanTab = (PLAN_TABS as readonly string[]).includes(sub[0])
    ? (sub[0] as PlanTab)
    : "current";
  const setTab = useCallback(
    (t: PlanTab) => navSub(t === "current" ? [] : [t]),
    [navSub],
  );
  const [newDay, setNewDay] = useState("*");
  const [newTrack, setNewTrack] = useState<Track>("sport");
  const [newTime, setNewTime] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newUrl, setNewUrl] = useState("");

  const today = todayStr();
  const todayNum = dayNumOf(today);

  const [periodOn, setPeriodState] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [todos, setTodos] = useState<Todo[]>([]);
  const [selected, setSelected] = useState<string | null>(null); // 今天视图手动查看的领域
  const [yChecks, setYChecks] = useState<Set<string>>(new Set()); // 昨天的打卡（睡前拉伸可次日补勾）

  const yesterday = addDays(today, -1);
  // 本周一~日日期（一周视图 + 补卡用）
  const [frames, setFrames] = useState<PlanItem[]>([]);
  const [mealTexts, setMealTexts] = useState<Record<string, string>>({});
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(today), i));
  // 本周各天的打卡状态（补卡：可改「今天及以前」任意一天）
  const [weekChecks, setWeekChecks] = useState<Record<string, Map<string, CheckStatus>>>({});
  /** 日日学块的「今天进展」几行字（自动统计，见 study-log 的 todayStudySummary） */
  const [studyLines, setStudyLines] = useState<string[]>([]);
  /** 本周**已经过去的天**各自的笔记（日期 → 条目 id → 笔记），「本周」视图只读显示。今天的在上面的 `notes` 里 */
  const [weekNotes, setWeekNotes] = useState<Record<string, Record<string, string>>>({});
  /** 有哪一样没读出来（读失败和「今天真的没有安排」要分得开）。页头下面给一行小字 */
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
    const fail = () => setLoadFailed(true);
    // ⚠️ 别直接 setItems(seedIfEmpty 的返回值)：它是会话级缓存的单例 Promise（StrictMode 防双跑），
    // 拿到的是本会话**第一次**读库的列表——她在日程页改完切回来会看到幽灵旧数据（2026-09-20 实锤）。
    // 播种自愈归它，数据必须现查。
    seedIfEmpty()
      .then(() => listItems())
      .then(setItems)
      .catch(fail);
    // 全天轴（2026-09-20 J3 改版）：骨架条目 + 今天的三餐内容（饮食模块互通，只读展示）
    listAllItems().then((all) => setFrames(all.filter((i) => i.track === "frame"))).catch(fail);
    getMeals(today)
      .then((m) =>
        setMealTexts({
          早餐: m.早.content ?? "",
          午餐: m.午.content ?? "",
          晚餐: m.晚.content ?? "",
        }),
      )
      .catch(fail);
    listCheckStatus(today).then(setCheckMap).catch(fail);
    getCycleStart().then(setCycleStart).catch(fail);
    getPeriodOn().then(setPeriodState).catch(fail);
    listNotes(today).then((m) => setNotes(Object.fromEntries(m))).catch(fail);
    listTodos().then(setTodos).catch(fail);
    listChecks(yesterday).then(setYChecks).catch(fail);
    // 日日学块的「今天进展」：读日日学条目、算今天标完了哪些组（逻辑在 study-log，这里只调用）
    listAllEntries()
      .then((es) => setStudyLines(todayStudySummary(es, today)))
      .catch(() => setStudyLines([]));
    // 载入本周「今天及以前」各天的打卡状态，供一周视图补卡；已过的天顺带读那天的笔记（只读显示）
    (async () => {
      const wk: Record<string, Map<string, CheckStatus>> = {};
      const wn: Record<string, Record<string, string>> = {};
      for (const d of weekDates) {
        if (d <= today) wk[d] = await listCheckStatus(d);
        if (d < today) wn[d] = Object.fromEntries(await listNotes(d));
      }
      setWeekChecks(wk);
      setWeekNotes(wn);
    })().catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, yesterday]);

  // 补卡：改某天某条目的打卡状态（写对应日期，并更新本地）
  async function setStatusForDate(item: PlanItem, date: string, next: CheckStatus | null) {
    setWeekChecks((prev) => {
      const m = new Map(prev[date] ?? []);
      if (next === null) m.delete(item.id);
      else m.set(item.id, next);
      return { ...prev, [date]: m };
    });
    if (date === today) {
      setCheckMap((prev) => {
        const m = new Map(prev);
        if (next === null) m.delete(item.id);
        else m.set(item.id, next);
        return m;
      });
    }
    await setCheckStatus(item.id, date, next);
  }

  // 经期开关打开时：隐藏 skip 项、把 swap 项换成经期版
  const shown = items
    .map((i) => applyPeriod(i, periodOn))
    .filter((i): i is PlanItem => i !== null);


  const week = cycleStart ? cycleWeekOf(cycleStart, today) : 1;
  const todays = shown.filter((i) => matchesDay(i, todayNum, today));
  const doneCount = todays.filter((i) => checkMap.get(i.id) === "done").length;

  // 待做(pending)排上面，已决定(done/skip)沉到下面；同组保持原顺序
  const stateOf = (id: string): PlanState => checkMap.get(id) ?? "pending";
  const pendingFirst = (list: PlanItem[]) =>
    [...list].sort(
      (a, b) => Number(stateOf(a.id) !== "pending") - Number(stateOf(b.id) !== "pending"),
    );

  // 今天视图：按当前时间自动定位的领域（可手动切换查看）
  // 周末（周六/日）不上班，隐藏「工作」域，时间轴只走周末该有的
  const isWeekend = todayNum === 6 || todayNum === 7;
  /** 标题跟任一学习计划条目同名的待办不算工作（来历见下面 `workTodos` 上方那段注释）。域列表要先用，所以定义在这里 */
  const studyTitles = new Set(
    items.filter((i) => i.track === "english" || i.track === "ai" || i.track === "cert").map((i) => i.title),
  );
  /**
   * 工作待办（滤掉学习类、放久了的）全集。哪天显示哪几条交给 `todosOnDate`——「当前」的工作域和「本周」共用。
   * ⚠️ 必须定义在 `overtimeNoBlock` 之前：下面的 `todaysWorkTodos()` 是函数声明、会被提前，
   *   周末那一行在渲染中途就调它；这个 const 要是还在后面，周末一打开就是「初始化之前访问」整页白屏。
   */
  const workTodos = todos.filter(
    (t) => !isStaleStudyTodo(t, today) && !isStaleTodo(t, today) && t.source !== "study" && !studyTitles.has(t.title),
  );
  /** 某一天的日程里有没有「工作」块（工作日都有；周末只有她自己在日程页给那一天加了才有） */
  const hasWorkBlockOn = (dayNum: number, date: string) =>
    frames.some((f) => f.title === "工作" && matchesDay(f, dayNum, date));
  const hasWorkBlock = hasWorkBlockOn(todayNum, today);
  /**
   * 周末加班（2026-12-31 她：「周末确实不应该有工作区，但不能不兼容工作，因为我周末有可能会加班」）。
   * 周末平时不出工作域；这两种情况才出：
   *  ① 日程里这一天排了「工作」块 ⇒ 排了的那半天照常出，时段读那个块，和工作日完全一样；
   *  ② 没排块，但有明确排在今天、或今天做完的待办 ⇒ 只出一个工作域，**不带钟点**、排在轴的最上面、
   *     不参与「自动跟随」（没有时段可判，硬给一个会在备餐时把她拽到工作上）。
   * 口径和日程周视图的 `looseTodos` 一致：没有工作块的日子，周五没做完顺延过来的不算加班。
   */
  const overtimeNoBlock = isWeekend && !hasWorkBlock && todaysWorkTodos().length > 0;
  const dayDomains = DOMAINS.filter((d) => {
    if (d.weekendOnly && !isWeekend) return false;
    if (!(d.weekdaysOnly && isWeekend)) return true;
    if (d.source !== "todo") return false; // 日日学等：周末照旧不出
    return hasWorkBlock ? workWindowFromSchedule(d, frames, todayNum, today) !== null : overtimeNoBlock && d.key === "work";
  }).map((d) =>
    overtimeNoBlock && d.source === "todo" ? { ...d, start: 0, end: undefined, time: "加班", timeLabel: "今天有待办" } : d,
  );
  // ⚠️ 今天一条都没有的 plan 域不上轴（否则工作日会冒出两个空「学习」跟上午的工作撞一起）
  const liveDomains = dayDomains.filter((d) => d.source !== "plan" || domainItems(d, todays).length > 0);
  /**
   * ⚠️⚠️ 这份列表**不能是空的**——下面的 `active` 默认它至少有一项。
   * 周末没有工作域（weekdaysOnly），数据还没读出来的那一帧 `todays` 是空的 ⇒ 所有 plan 域都被上一行滤掉
   * ⇒ 列表为空 ⇒ 整页白屏（2026-12-31 把日期拨到周末才查出来；工作日有工作域垫着所以一直没露）。
   * 空的时候先拿当天第一个域垫着，数据到了自然换掉。
   */
  const domains = (liveDomains.length > 0 ? liveDomains : dayDomains.slice(0, 1))
    // ⚠️ 工作域的时段从**日程**读（单一来源，见 workWindowFromSchedule 的注释）。
    //    在这里一次性覆盖掉 start/end/timeLabel，下游（轴排序 / 红线定位 / 时段文字）全部不用改。
    .map((d) => {
      const w = workWindowFromSchedule(d, frames, todayNum, today);
      if (!w) return d;
      const f = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
      return { ...d, start: w.s, end: w.e, time: f(w.s), timeLabel: `${f(w.s)}–${f(w.e)}` };
    });
  const autoKey = autoDomainKey(domains, items, todayNum);
  const activeKey = selected ?? autoKey;
  const active = domains.find((d) => d.key === activeKey) ?? domains.find((d) => d.key === autoKey)!;

  /** 全天轴（2026-09-20 Rosie 选 J3 迷你卡轴 + 要求「把全天的日程盖上去」）：
   *  领域卡（可点，进右侧大卡）+ 骨架卡（三餐/通勤/日日学/家务等，背景信息）按时间混排。
   *  工作日/周末自动不同——骨架和条目本来就带 days。「缓冲」不放（5 分钟填缝是噪音）。
   *  三餐卡显示饮食模块填的内容（早餐｜茶叶蛋+豆浆），点三餐跳饮食页、点日日学跳日日学。
   *
   *  骨架里的「工作」：**只有被工作域拿去当时段的那一块不放**（工作域卡已经代表它了，见 `workedByDomain`），
   *  其余的照常是一张骨架卡——晚餐后那块 17:20–17:45 就是这样（`workWindowFromSchedule` 的注释写明了
   *  「后面那一小块以独立骨架卡的形式显示」）。⚠️ 2027-01-01 之前这里把标题是「工作」的一律滤掉，
   *  那是只有上下午各一块时写的；晚餐后那块加进来之后它就从轴上整个消失了，17:20 之后红线落在空档里。 */
  const workWindows = domains
    .map((d) => workWindowFromSchedule(d, frames, todayNum, today))
    .filter((w): w is { s: number; e: number } => w !== null);
  /** 这块「工作」骨架是不是已经由某个工作域代表了（时段对得上），或者没写钟点、轴上没处放 */
  const workedByDomain = (f: PlanItem) => {
    const s = slotStartMin(f);
    const e = slotEndMin(f);
    return !(s > 0 && e > s) || workWindows.some((w) => w.s === s && w.e === e);
  };
  const axisRows: (
    | { kind: "domain"; key: string; start: number; end: number; d: Domain }
    | { kind: "frame"; key: string; start: number; end: number; it: PlanItem; label: string; jump?: string }
  )[] = [
    ...domains.map((d) => {
      let s = Infinity;
      for (const it of domainItems(d, todays)) {
        const v = slotStartMin(it);
        if (v > 0) s = Math.min(s, v);
      }
      return { kind: "domain" as const, key: `d-${d.key}`, start: s === Infinity ? d.start : s, end: domainEndMin(d, todays), d };
    }),
    ...frames
      .filter((f) => matchesDay(f, todayNum, today) && f.title !== "缓冲" && !(f.title === "工作" && workedByDomain(f)))
      .map((f) => ({
        kind: "frame" as const,
        key: `f-${f.id}`,
        start: slotStartMin(f),
        end: slotEndMin(f) > 0 ? slotEndMin(f) : slotStartMin(f),
        it: f,
        label: mealTexts[f.title] ? `${f.title}｜${mealTexts[f.title]}` : f.title,
        jump: f.title.includes("餐") ? "#/supplement" : f.title === "日日学" ? "#/study-log" : undefined,
      })),
  ].sort((a, b) => a.start - b.start);
  /**
   * 红虚线＝此刻。**画在正在进行的那一块内部，按此刻在该时段里的比例定位**
   * （2026-09-22 Rosie 第三次返工，原话：「我要的效果应该是红线现在正在工作框里靠下的位置，
   * 因为快要 12 点了但是还没到十二点」）。
   *
   * 走过的两版都不对，别再回去：
   *  ① 最早按「已经开始」判 ⇒ 10:25 时工作已开始，线画到工作**下面**，像是工作过去了；
   *  ② 改按「已经结束」判 ⇒ 线画到工作**上面**，还是在框外，看不出「已经进行了多久」。
   * 现在：`nowIn` = 此刻落在哪一块的 [start, end) 里，`nowPct` = 在这块里的百分比，
   * 渲染时在那一行内部叠一条 absolute 的线（父容器加 relative）。
   * 落在两块之间的空档（如 12:00–12:05 那 5 分钟）没有进行中的块，才退回用 `gapIdx`
   * 画在上一块之后的行间线。
   */
  const nowM = nowMinutes();
  const nowIn = axisRows.findIndex((r) => r.end > r.start && nowM >= r.start && nowM < r.end);
  const nowPct =
    nowIn >= 0 ? ((nowM - axisRows[nowIn].start) / (axisRows[nowIn].end - axisRows[nowIn].start)) * 100 : 0;
  const gapIdx = nowIn >= 0 ? -1 : axisRows.reduce((acc, r, i) => (r.end <= nowM ? i : acc), -1);
  /**
   * 计划里所有学习类条目的标题（英语/AI/认证）——**工作域的兜底过滤用**。
   *
   * ⚠️ 2026-09-22 Rosie：「工作的类目应该是待办里的工作且今天，不该包含学习」。
   * 截图里「新概念学习／口语跟读／单词背诵」跑进了工作栏。根因有两层：
   *  ① 它们是 9/20 在日程里写英语三行时 `createTodoIfMissing` 顺手建的复印件（现在已改引用模式，不再建）；
   *  ② 本该被 `t.source === "study"` 挡住，但**云端 todos 表还没加 source 列**（她那句 ALTER 还没跑），
   *     同步下来 source 恒为空 ⇒ 过滤形同不存在。
   * 所以这里再加一道**按标题**的兜底：标题跟任一学习计划条目同名的待办，不进工作域。
   * 待办页 `isStudyShadow` 用的是同一个思路，别只改一处。（`studyTitles`、`workTodos` 的定义在上面域列表之前。）
   */
  /**
   * 工作域「今天该露面」的待办：未完成的（due≤今天，含逾期）+ **今天**完成的。
   * 今天以前就完成的不算——那些归待办页的「历史已完成」。
   *
   * ⚠️ 抽成函数是因为**列表和进度必须用同一个判断**：原先进度那边只过滤了
   * `due_date <= today`，把历史上所有标过「今天」且早已做完的待办算进了分母，
   * 于是出现「右边列表空的，左轴却显示工作 10/10」（2026-07-29 Rosie 发现）。
   * 跟 domainItems 同一个教训：同一套判断写两遍就会走偏。
   *
   * 「哪天的事」和「今天没有工作块时逾期顺延的不算」（见上面「周末加班」）都在 `todosOnDate` 里，
   * 和下面「本周」视图、日程周视图是同一个函数。
   * ⚠️ 后面那道 `due_date` 过滤是这个域原来就有的口径，没动：今天做完、但从没标过哪天做的待办不进工作域
   *   （总览顶排的「待办 x/y」也是这么数的，两处要一致）。「本周」和日程会把它列在今天，这里不列。
   */
  function todaysWorkTodos(): Todo[] {
    return todosOnDate(workTodos, today, today, hasWorkBlock)
      .filter((t) => !!t.due_date && t.due_date <= today)
      .sort((a, b) => Number(!!a.done) - Number(!!b.done)); // 今天完成的沉到最下，不消失
  }

  const planCards = active.source === "plan" ? pendingFirst(domainItems(active, todays)) : [];
  const todoCards = active.source === "todo" ? todaysWorkTodos() : [];

  /** 每个领域今天的完成度（左侧时间轴的迷你进度条 + 「今天」清单的分组角标） */
  function domainProgress(d: Domain): { done: number; total: number } {
    if (d.source === "todo") {
      const list = todaysWorkTodos();
      return { done: list.filter((t) => t.done).length, total: list.length };
    }
    const list = domainItems(d, todays);
    return { done: list.filter((i) => stateOf(i.id) === "done").length, total: list.length };
  }

  // 「当前」右侧按三态分栏。⚠️ 三态要分清（Rosie 要求）：
  // 今日计划(pending) / 已完成(done) / 未完成(skip)——skip 不能跟「还没做」混在一起，那是主动决定今天不做。
  const curPending = planCards.filter((i) => stateOf(i.id) === "pending");
  const curDone = planCards.filter((i) => stateOf(i.id) === "done");
  const curSkip = planCards.filter((i) => stateOf(i.id) === "skip");
  // 工作域来自待办，没有 skip 概念
  const todoPending = todoCards.filter((t) => !t.done);
  const todoDone = todoCards.filter((t) => t.done);

  // ---- 「今日计划」清空时的庆祝 ----
  const pendingLeft = active.source === "todo" ? todoPending.length : curPending.length;
  const skipLeft = active.source === "todo" ? 0 : curSkip.length;
  const decidedTotal = active.source === "todo" ? todoCards.length : planCards.length;
  const [cheer, setCheer] = useState<{ fire: boolean; text: string } | null>(null);
  // 记上一次的待做数**和当时是哪个领域**：只在「同一个领域里从 >0 变成 0」时触发。
  // 不带 key 比对的话，从有待做的领域切到已清空的领域也会误放烟花。
  const prevPending = useRef<{ key: string; n: number } | null>(null);
  useEffect(() => {
    const prev = prevPending.current;
    prevPending.current = { key: activeKey, n: pendingLeft };
    if (!prev || prev.key !== activeKey) return; // 刚切领域，不算「刚做完」
    if (prev.n === 0 || pendingLeft !== 0 || decidedTotal === 0) return;
    // ⚠️ 文案必须说**这一个领域**（2026-07-30 修）：触发条件只是当前领域的待做清空，一天有六七个领域，
    // 原来那句「今日计划都处理完了 🎉」是在骗人——Rosie 今天 2/12 就撞上了。要改成全天级请连触发条件一起改，
    // 别只改文案（她 2026-07-30 明确选了「保持领域级，只把文案改对」）。
    setCheer(
      skipLeft === 0
        ? { fire: true, text: `${active.name}都做完了 🎉` }
        : { fire: false, text: pickCheer() },
    );
  }, [activeKey, active.name, pendingLeft, skipLeft, decidedTotal]);
  // 鼓励语几秒后自己消失；烟花那条由 Fireworks 播完回调来关
  useEffect(() => {
    if (!cheer || cheer.fire) return;
    const t = window.setTimeout(() => setCheer(null), 6000);
    return () => window.clearTimeout(t);
  }, [cheer]);

  // 「今天没勾=没完成」，唯一例外是睡前拉伸：昨天该做却没打勾的，今早还能补一勾
  const graceItems = items.filter(
    (i) =>
      i.title.includes("睡前拉伸") &&
      matchesDay(i, dayNumOf(yesterday), yesterday) &&
      !yChecks.has(i.id),
  );

  async function checkGraceYesterday(item: PlanItem) {
    await toggleCheck(item.id, yesterday);
    setYChecks((prev) => new Set(prev).add(item.id));
  }

  // 只用 id ⇒ 参数收窄成 Pick，工作域的 todo 也能借它写 skip（plan_checks 按 id+日期存，不挑表）
  async function setStatus(item: Pick<PlanItem, "id">, next: CheckStatus | null) {
    setCheckMap((prev) => {
      const m = new Map(prev);
      if (next === null) m.delete(item.id);
      else m.set(item.id, next);
      return m;
    });
    await setCheckStatus(item.id, today, next);
  }

  async function toggleWork(t: Todo) {
    // done_at 要一起填：上面的 todaysWorkTodos 靠它认「今天做完的」，只翻 done 的话这条会当场从列表里消失
    setTodos((ts) =>
      ts.map((x) => (x.id === t.id ? { ...x, done: x.done ? 0 : 1, done_at: x.done ? null : new Date().toISOString() } : x)),
    );
    await toggleTodo(t.id, !t.done);
  }

  // 在「工作」域加一条 → 建一条今天·重要紧急待办（待办↔工作双向）
  async function addWorkTodo(title: string) {
    const order = Math.max(0, ...todos.map((x) => x.sort_order)) + 1;
    const t = await createTodo(title, "iu", today, order);
    setTodos((ts) => [...ts, t]);
  }

  /**
   * 在某个领域临时加一条（自己练的/临时做的）。
   * ⚠️ 2026-09-22 起 days 用 **`@今天`＝只记今天**，不再用 `String(dayNumOf(today))`（那是"以后每个周X"、
   * 会每周重复冒出来）。同「时间轴里的调整默认只作用于当天」这条规矩——
   * 想让某件事每周都做，去日程页加，那里才是排模板的地方。
   *
   * ⚠️ 时段写**这个域今天的起止**（`domainSlot`），不能留空：条目靠开始时间归域，没有钟点的条目
   *   在带 `timeMin` 的域里哪个都收不到——加完就看不见，页头分母却多 1（2027-01-01 修）。
   */
  async function addExtra(d: Domain, title: string) {
    const track = d.tracks?.[0];
    if (!track) return;
    const order = Math.max(0, ...items.map((i) => i.sort_order)) + 1;
    // 只活今天（valid_to 也写今天）：不写的话隔天再碰它，会拆出一条永远排不上的死行
    const item = await createItem(
      { track, days: `@${today}`, time_slot: domainSlot(d, todays), title, valid_from: today, valid_to: today },
      order,
    );
    setItems((its) => [...its, item]);
  }

  function saveNote(id: string, v: string) {
    setNotes((s) => ({ ...s, [id]: v }));
    setNote(id, today, v);
  }

  /**
   * 页面上的条目是套过经期的（`shown`：经期开着时 swap 的条目标题、说明换成了经期版）。
   * **交给 `editItemFrom`／`createItem` 的必须是没套过的原始那条**——它是把整条和改动合并后写库的，
   * 传套过的进去，改一下时段就把经期文案写成了正式的标题和说明。
   */
  const rawOf = (item: PlanItem): PlanItem => items.find((x) => x.id === item.id) ?? item;
  /**
   * 经期开着、这条是「换成别的」的（`swap`）：她看到的、正在改的是经期版，
   * 所以标题和说明的改动写进 `period_title`／`period_detail`，平时的内容不动（2027-01-02 她定的）。
   * 时段是两边共用的，照常改。
   */
  const forPeriod = (raw: PlanItem, c: { title?: string; detail?: string | null }) =>
    periodOn && raw.period_action === "swap"
      ? { ...(c.title !== undefined ? { period_title: c.title } : {}), ...(c.detail !== undefined ? { period_detail: c.detail } : {}) }
      : c;

  /** 编辑后整表现查——editItemFrom 会给历史条目封存+另起新行（id 变了），本地打补丁跟不上 */
  /** ⚠️ 今天的勾和笔记也一起重读：拆行时它们跟到了新 id 上，页面还按旧 id 记着的话，
   *  这条会当场变回「没做」、笔记框变空——她在空框里再打字，就把刚迁过去的那条笔记盖掉了 */
  async function refreshItems() {
    const [its, cm, nm] = await Promise.all([listItems(), listCheckStatus(today), listNotes(today)]);
    setItems(its);
    setCheckMap(cm);
    setNotes(Object.fromEntries(nm));
    setWeekChecks((prev) => (today in prev ? { ...prev, [today]: cm } : prev));
  }

  /** 所有编辑走 editItemFrom（2026-09-20 铁律「默认变更只变当天以及以后」）：
   *  历史条目＝旧行封存到昨天+新内容今天另起一行，过去的学习痕迹原样保留 */
  async function handleRename(item: PlanItem, title: string) {
    const raw = rawOf(item);
    await editItemFrom(raw, forPeriod(raw, { title }), today);
    await refreshItems();
  }

  /**
   * 时间轴里的删除＝**今天不做这个**，不动以后（2026-09-22 她点名：「如果我在时间轴里做调整，
   * 默认为当日的调整，不影响后一天或后一周等时间，仅调整当天」）。
   * 走 `excludeItemDate`：往 days 挂 `!今天`，重复规则和昨天的打卡全不动，明天照旧出现。
   * 只有**本来就只属于今天**的条目（`@今天` 建的临时项）才真删——给它挂排除会留一条
   * `@今天!今天` 的自我矛盾空壳。
   */
  async function handleDelete(item: PlanItem, date: string = today) {
    // 「本周」视图里删的是那一天的格子 ⇒ 排除的必须是**那一天**，不能硬写今天
    const onlyThat = (item.days ?? "").split("!")[0].trim() === `@${date}`;
    if (onlyThat) await retireOrDeleteItem(item, date);
    else await excludeItemDate(item, date);
    await refreshItems();
  }

  async function handleSetUrl(id: string, url: string) {
    setItems((its) => its.map((i) => (i.id === id ? { ...i, url: url || null } : i)));
    await updateItemUrl(id, url);
  }

  /** 标题多行拆分（2026-09-20 她定的连贯流程：时间轴只放空框架、内容去日日学写）：
   *  第一行改在原条目上（只改今天起），后面每行各成一条新条目（同时段同 track 同 days），
   *  英语/学习的新行照规矩同步一条今天·重要紧急待办。 */
  async function handleRenameMulti(item: PlanItem, text: string) {
    const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
    if (lines.length === 0) return;
    const [first, ...rest] = lines;
    // 已经结束的旧行（「本周」里前几天的格子）：没有「以后」可改，也别从它身上再拆新条目
    if (isEnded(item, today)) return;
    // 「改没改」比的是她看到的那个标题（经期开着时是经期版）；写库用原始条目（见 rawOf）
    const raw = rawOf(item);
    if (first !== item.title) await editItemFrom(raw, forPeriod(raw, { title: first }), today);
    let order = Math.max(0, ...items.map((x) => x.sort_order));
    for (const ln of rest) {
      await createItem({ track: raw.track, days: raw.days, time_slot: raw.time_slot, title: ln, ...spanFrom(raw, today) }, ++order);
      // 学习行不再复印进待办（2026-09-20 重构）：待办页「今日学习」直接引用 plan_items
    }
    await refreshItems();
  }

  // 2026-09-20 起计划卡的详解/时间也可就地改（她按自己的思路学，内容她说了算）——同样只改今天起
  async function handleSetDetail(item: PlanItem, detail: string) {
    const raw = rawOf(item);
    await editItemFrom(raw, forPeriod(raw, { detail: detail || null }), today);
    await refreshItems();
  }
  async function handleSetSlot(item: PlanItem, slot: string) {
    await editItemFrom(rawOf(item), { time_slot: slot.trim() || null }, today);
    await refreshItems();
  }

  async function handleCreate() {
    const title = newTitle.trim();
    if (!title) return;
    const maxOrder = Math.max(0, ...items.map((i) => i.sort_order));
    const item = await createItem(
      {
        track: newTrack,
        days: newDay,
        time_slot: newTime.trim() || null,
        title,
        url: newUrl.trim() || null,
      },
      maxOrder + 1,
    );
    setItems((its) => [...its, item]);
    setNewTitle("");
    setNewUrl("");
  }

  /** 领域内条目的「我做了什么」提示语 */
  function placeholderFor(active: Domain, track?: Track): string {
    if (active.source === "todo") return "我具体做了什么？";
    if (track === "reading") return "看到哪本书的哪里？如：《她对此感到厌烦》第3章";
    if (track === "english") return "今天做了什么？如：刷完001";
    return "看了哪个视频 / 做了什么？";
  }

  return (
    <div className={PAGE}>
      {/* 头部一行（2026-09-20 Rosie：日期/现在/今日进度/适应周提示挪到一行、居右；tab 已撤） */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">时间轴</h1>
        {/* 当前 / 本周 两档。⚠️ 2026-09-22 把「本周」加回来（9/20 撤 tab 时连它一起撤了），
            起因：「我发现我没办法写今天以外其他计划的详细信息」——备注（detail）挂在条目上、
            每周共享，但只有这里能给非今天的条目写。「今天」和「路线」不恢复：前者与日程周视图重合，
            后者已搬去日程页的 tab。 */}
        <div className="flex gap-1">
          {(["current", "week"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                "rounded-full px-3 py-0.5 text-sm transition-colors",
                tab === t ? "bg-primary text-primary-foreground" : "border text-muted-foreground hover:bg-accent",
              )}
            >
              {t === "current" ? "当前" : "本周"}
            </button>
          ))}
        </div>
        {periodOn && (
          <span className="rounded-full border border-pink-300 bg-pink-50 px-3 py-0.5 text-sm text-pink-700">
            🩸 经期中 · 已避开腹部
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <span className="text-sm text-muted-foreground">{formatDateCn(today)}</span>
          {/* 「现在」药丸收进蓝色系（她说红色太跳）；轴上的红虚线保留做定位 */}
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F1FB] px-2.5 py-0.5 text-xs text-[#185FA5]"
            title="按当前时间自动定位到该做的领域"
          >
            <span className="size-1.5 rounded-full bg-[#2E7CD6]" />
            现在 {String(Math.floor(nowMinutes() / 60)).padStart(2, "0")}:
            {String(nowMinutes() % 60).padStart(2, "0")} · 自动跟随
          </span>
          <span className="flex items-center gap-2 text-sm">
            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary transition-all"
                style={{ width: todays.length ? `${(doneCount / todays.length) * 100}%` : 0 }}
              />
            </span>
            <span className="text-muted-foreground">
              今日 <b className="font-medium text-foreground">{doneCount}</b>/{todays.length}
            </span>
          </span>
          <span className="rounded-full bg-accent px-3 py-0.5 text-sm font-medium text-accent-foreground">
            周期第 {week} 周
          </span>
          <span className="text-sm text-muted-foreground">{CYCLE_PHASES[(week - 1) % 4]}</span>
        </span>
      </div>

      {loadFailed && <p className="mb-3 text-sm text-muted-foreground">没读出来，刷新试试。</p>}

      {tab === "current" ? (
        <>
          {selected && selected !== autoKey && (
            <div className="mb-3">
              <button className="text-sm text-primary hover:underline" onClick={() => setSelected(null)}>
                ← 回到此刻
              </button>
            </div>
          )}

          {/* 睡前拉伸次日补勾：其余任务过了今天不再补，只有它有宽限 */}
          {graceItems.map((i) => (
            <div
              key={i.id}
              className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5"
            >
              <span className="text-sm text-teal-800">
                昨晚的「{i.title}」还没打勾——现在补也算昨天完成
              </span>
              <Button
                size="sm"
                variant="outline"
                className="ml-auto shrink-0"
                onClick={() => checkGraceYesterday(i)}
              >
                补勾昨天
              </Button>
            </div>
          ))}

          {/* ⚠️ 窄屏（<md）竖排，而且用 order 把**内容排到全天轴前面**：
              手机上先看见「现在该干什么」，全天轴退到下面当参考。
              横排时左轨 176px 死宽不折，360px 的手机上右栏只剩 ~100px、一行一个字。 */}
          <div className="flex flex-col gap-4 md:flex-row md:gap-6">
            {/* 左：全天轴（J3 迷你卡，2026-09-20 Rosie 选定）：领域卡可点、骨架卡是背景，
                按时间混排铺满一天；红虚线=现在（她点名要保留）。 */}
            <div className="order-2 w-full shrink-0 md:order-1 md:w-44 lg:w-52">
              <div className="flex flex-col gap-2">
                {axisRows.map((row, idx) => (
                  <div key={row.key} className={idx === nowIn ? "relative" : undefined}>
                    {row.kind === "domain" ? (
                      (() => {
                        const d = row.d;
                        const isActive = d.key === activeKey;
                        const p = domainProgress(d);
                        const allDone = p.total > 0 && p.done === p.total;
                        return (
                          <button
                            onClick={() => setSelected(d.key)}
                            className="w-full rounded-xl border bg-card px-3 py-2 text-left transition-all hover:border-primary/50"
                            style={
                              isActive
                                ? { borderColor: d.color, boxShadow: `0 0 0 1.5px ${d.color}`, background: d.tint }
                                : undefined
                            }
                            title={`${d.name} ${p.done}/${p.total}`}
                          >
                            <span className="flex items-baseline gap-1.5">
                              <span
                                className="text-[15px]"
                                style={{ color: isActive ? d.textc : undefined, fontWeight: isActive ? 600 : 500 }}
                              >
                                {d.name}
                              </span>
                              <span className="text-[11px] tabular-nums text-muted-foreground">
                                {p.done}/{p.total}
                              </span>
                              {allDone && <span className="text-[11px] text-emerald-600">✓</span>}
                              {/* 「现在」文字撤了（2026-09-20 Rosie：位置怎么摆都别扭，红虚线足够判断） */}
                            </span>
                            <span className="block text-xs tabular-nums text-muted-foreground">
                              {domainTimeLabel(d, todays)}
                            </span>
                            <MiniBar done={p.done} total={p.total} color={d.color} />
                          </button>
                        );
                      })()
                    ) : (
                      <div
                        onClick={row.jump ? () => (window.location.hash = row.jump!) : undefined}
                        title={row.jump ? "点击打开对应模块" : undefined}
                        className={cn(
                          "rounded-xl bg-muted/50 px-3 py-1.5",
                          row.jump && "cursor-pointer transition-colors hover:bg-muted",
                        )}
                      >
                        <span className="block truncate text-[13px] text-muted-foreground">{row.label}</span>
                        <span className="block text-[11px] tabular-nums text-muted-foreground/70">
                          {row.it.time_slot}
                        </span>
                      </div>
                    )}
                    {/* 进行中的那一块：线叠在块内部、按比例定位（pointer-events-none 才不挡点击） */}
                    {idx === nowIn && (
                      <div
                        className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-red-400"
                        style={{ top: `${nowPct}%` }}
                      />
                    )}
                    {/* 两块之间的空档：退回画在上一块之后 */}
                    {idx === gapIdx && <div className="mt-2 border-t-2 border-dashed border-red-400" />}
                  </div>
                ))}
              </div>
            </div>

            {/* 右：当前领域内容（大卡片，含详细解释） */}
            <div className="order-1 min-w-0 flex-1 md:order-2 md:border-l md:pl-6">
              {/* 窄屏的领域切换条：手机上全天轴被挪到了内容下方，这里给一排横向可滚的 chip
                  ——手机 app 的标准做法（顶部分类条），比滚到页底去点轴卡快得多。
                  `-mx-4 px-4` 让它贴着屏幕边滚，也是 app 的惯例。 */}
              <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 md:hidden">
                {domains.map((d) => {
                  const p = domainProgress(d);
                  const on = d.key === activeKey;
                  return (
                    <button
                      key={d.key}
                      onClick={() => setSelected(d.key)}
                      className="shrink-0 touch-manipulation rounded-full border px-3 py-1.5 text-[13px]"
                      style={
                        on
                          ? { borderColor: d.color, background: d.tint, color: d.textc, fontWeight: 600 }
                          : undefined
                      }
                    >
                      {d.name}
                      <span className="ml-1 text-[11px] tabular-nums opacity-70">
                        {p.done}/{p.total}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mb-4 flex items-baseline gap-2">
                <span className="text-xl font-semibold" style={{ color: active.textc }}>
                  {active.name}
                </span>
                <span className="text-sm text-muted-foreground">
                  {active.source === "todo" ? "今天要做的（来自待办）" : ""}
                </span>
              </div>
              {/* 日日学块的详细内容＝**自动**填今天在日日学里的进展，不用她手填
                  （2026-09-22 她点名；口径和格式见 study-log 的 todayStudySummary）。
                  昨天欠的今天补完了会出现「09/21 语文 4/4」这样一行。 */}
              {active.key === "daily" && (
                <div className="mb-3 rounded-lg border bg-muted/40 px-3 py-2">
                  <p className="text-xs text-muted-foreground">今天的日日学进展（自动统计）</p>
                  {studyLines.length > 0 ? (
                    <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm tabular-nums">
                      {studyLines.map((l) => (
                        <li key={l} className="text-foreground/85">{l}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">今天还没标完任何一条——去日日学里看内容，标过的会自动出现在这里。</p>
                  )}
                </div>
              )}
              {/* 加一行（工作域＝加待办，计划域＝加计划外）始终在最上 */}
              <div className="mb-3">
                {active.source === "todo" && (
                  <QuickAdd placeholder="加一件今天的工作（→ 待办·重要紧急）" cta="加" onAdd={addWorkTodo} />
                )}
                {active.source === "plan" && active.tracks && (
                  <QuickAdd
                    placeholder={`临时加一条（只记今天，不会每周重复；记进「${active.name}」）`}
                    cta="新增"
                    variant="outline"
                    onAdd={(title) => addExtra(active, title)}
                  />
                )}
              </div>

              {/* 清空这一段时的反馈：全做完＝烟花+🎉，有未完成＝一句鼓励（不放烟花） */}
              {cheer && (
                <div
                  className={cn(
                    "mb-3 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm",
                    cheer.fire
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-sky-200 bg-sky-50 text-sky-800",
                  )}
                >
                  <span>{cheer.text}</span>
                  <button
                    onClick={() => setCheer(null)}
                    className="ml-auto shrink-0 text-xs opacity-60 hover:opacity-100"
                    title="关掉"
                  >
                    ✕
                  </button>
                </div>
              )}
              {cheer?.fire && <Fireworks onDone={() => setCheer(null)} />}

              {/* 单栏，按状态排序（2026-07-29 Rosie 定稿）：
                  待做在上、已完成和未完成沉到底下，**卡片保持原样大小不压缩、不折叠**，
                  只是整张卡换个底色（完成=绿 / 未完成=黄）。
                  ⚠️ 原来那版分成左右两栏，八成时间右栏是空的、白占半个屏幕；
                  全标完之后又反过来主次颠倒。单栏 + 换色沉底两个问题一起没了。 */}
              <div>
                <div>
                  <div className="mb-2 flex items-center gap-2 border-b pb-1.5 text-sm">
                    <span className="font-medium">今日计划</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {active.source === "todo"
                        ? `${todoPending.length} 待做 · ${todoDone.length} 已完成`
                        : `${curPending.length} 待做 · ${curDone.length} 已完成 · ${curSkip.length} 未完成`}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {active.source === "plan" &&
                      [...curPending, ...curDone, ...curSkip].map((i) => (
                        <ThreeRowCard
                          key={i.id}
                          title={i.title}
                          timeSlot={i.time_slot}
                          detail={i.detail}
                          url={i.url}
                          state={stateOf(i.id)}
                          noteRequired={active.noteRequired}
                          notePlaceholder={placeholderFor(active, i.track)}
                          noteVal={notes[i.id] ?? ""}
                          onNote={(v) => saveNote(i.id, v)}
                          onDone={() => setStatus(i, "done")}
                          onSkip={() => setStatus(i, "skip")}
                          onClear={() => setStatus(i, null)}
                          onDelete={() => handleDelete(i)}
                          onSetUrl={(v) => handleSetUrl(i.id, v)}
                          onEditTitle={(v) => handleRenameMulti(i, v)}
                          onEditDetail={(v) => handleSetDetail(i, v)}
                          onEditSlot={(v) => handleSetSlot(i, v)}
                          // 清掉钟点之后还留在这个域里的才让清（否则它从这一页消失，见 ThreeRowCard 的说明）
                          slotClearable={domainItems(active, [{ ...i, time_slot: null }]).length > 0}
                        />
                      ))}
                    {active.source === "todo" &&
                      [...todoPending, ...todoDone].map((t) => (
                        <ThreeRowCard
                          key={t.id}
                          title={t.title}
                          detail={null}
                          url={null}
                          state={t.done ? "done" : stateOf(t.id)}
                          noteRequired={active.noteRequired}
                          notePlaceholder={placeholderFor(active)}
                          noteVal={notes[t.id] ?? ""}
                          onNote={(v) => saveNote(t.id, v)}
                          onDone={() => {
                            if (stateOf(t.id) === "skip") void setStatus({ id: t.id }, null);
                            toggleWork(t);
                          }}
                          // 待办也能标「今天做不了」（2026-09-20 Rosie：未完成点不了不合理）——
                          // 借 plan_checks 存 skip（按 id+日期），明天自动回待做，零改表
                          onSkip={() => setStatus({ id: t.id }, "skip")}
                          onClear={() => (t.done ? toggleWork(t) : void setStatus({ id: t.id }, null))}
                        />
                      ))}
                    {(active.source === "todo" ? todoCards.length : planCards.length) === 0 && (
                      <p className="py-8 text-sm text-muted-foreground">
                        {active.source === "todo"
                          ? "今天没有工作待办——上面加一条，或去待办把要做的点进今天。"
                          : "这个时段今天没有安排。"}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="mt-4 space-y-6">
          <p className="text-xs text-muted-foreground">
            点条目下面那行灰字就能写说明——说明跟着条目走，所以「每周这一天」的活动写一次、每周那天都看得到（占位里写了影响范围）。
            「今天及以前」的天都能补勾（漏打卡了倒回来补），将来的天不能勾；垃圾桶＝那一天不做这个，不动其它天。
          </p>
          {[1, 2, 3, 4, 5, 6, 7].map((d) => {
            const dayItems = shown.filter((i) => matchesDay(i, d, weekDates[d - 1]));
            const dateD = weekDates[d - 1];
            const canBackfill = dateD <= today; // 今天及以前可勾/补卡
            const dayState = weekChecks[dateD] ?? new Map<string, CheckStatus>();
            return (
              <section key={d}>
                <h2
                  className={cn(
                    "mb-1.5 flex items-baseline gap-2 text-sm font-semibold",
                    d === todayNum ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {DAY_NAMES[d]}
                  <span className="text-xs font-normal text-muted-foreground/70">{dateD.slice(5)}</span>
                  {d === todayNum && "（今天）"}
                </h2>
                <div className="space-y-1.5">
                  {dayItems.map((item) => (
                    <ItemRow
                      key={`${d}-${item.id}`}
                      item={item}
                      withCheck={canBackfill}
                      noteGate={dateD === today}
                      state={dayState.get(item.id) ?? "pending"}
                      // 笔记按「条目 + 日期」存：今天的可写；已过的天只读显示**那一天**的（saveNote 只会写今天）
                      noteReadOnly={dateD < today}
                      noteVal={(dateD === today ? notes[item.id] : weekNotes[dateD]?.[item.id]) ?? ""}
                      onNote={(v) => saveNote(item.id, v)}
                      onDone={() => setStatusForDate(item, dateD, "done")}
                      onSkip={() => setStatusForDate(item, dateD, "skip")}
                      onClear={() => setStatusForDate(item, dateD, null)}
                      onRename={(v) => handleRename(item, v)}
                      onDelete={() => handleDelete(item, dateD)}
                      onSetDetail={(v) => handleSetDetail(item, v)}
                    />
                  ))}
                  {/* 那天的工作待办（2026-10-13 她：「在本周的时间轴里消失了」）。
                      只读一行——工作的勾在待办页和「当前」里打，这里只是让干过的活在本周留下痕迹。
                      哪天显示哪条走 todosOnDate（和日程周视图、「当前」的工作域同一个口径）：
                      那天没有工作块（周末没排加班）就只列明确排在那天的、或那天做完的。 */}
                  {todosOnDate(workTodos, dateD, today, hasWorkBlockOn(d, dateD)).map((t) => (
                    <div
                      key={`${d}-todo-${t.id}`}
                      className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-2.5 text-sm"
                    >
                      <span className="w-28 shrink-0 text-muted-foreground">工作</span>
                      <span className={cn("min-w-0 flex-1 truncate", t.done && "text-muted-foreground line-through")}>
                        {t.title}
                      </span>
                      {t.done ? (
                        <span className="shrink-0 text-xs text-emerald-600">✓ 已完成</span>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">待做</span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          {/* 新增条目 */}
          <section className="rounded-lg border bg-muted/30 p-3">
            <p className="mb-2 text-sm font-medium">添加条目</p>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={newDay} onValueChange={(v) => setNewDay(v ?? "*")}>
                <SelectTrigger className="w-24">
                  <SelectValue>
                    {(v) => (v === "*" ? "每天" : DAY_NAMES[Number(v)])}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="*">每天</SelectItem>
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {DAY_NAMES[d]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={newTrack} onValueChange={(v) => setNewTrack(v as Track)}>
                <SelectTrigger className="w-28">
                  <SelectValue>
                    {(v) => TRACKS.find((t) => t.key === v)?.name ?? "线路"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {TRACKS.map((t) => (
                    <SelectItem key={t.key} value={t.key}>
                      <span className={cn("mr-1 inline-block size-2 rounded-full", TRACK_STYLE[t.key].dot)} />
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                placeholder="19:00–19:40"
                className="w-32"
              />
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreate()}
                placeholder="做什么？"
                className="min-w-40 flex-1"
              />
              <Input
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="视频链接（可选）"
                className="w-48"
              />
              <Button onClick={handleCreate}>
                <Plus className="size-4" /> 添加
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const studyPlanModule: AppModule = {
  manifest: {
    id: "study-plan",
    name: "时间轴",
    icon: CalendarCheck,
    description: "一天的时间轴：养生/英语/工作/学习/运动/阅读",
    defaultSize: { w: 2, h: 1 },
  },
  Card,
  Page,
};

export default studyPlanModule;
