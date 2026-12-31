import { addDays, localDateOf, mondayOf, todayStr } from "@/lib/dates";
import { dayCalories, getMeals, getWeightLog, listDrinks, listSnacks } from "../supplement/data";
import { isClassStart, listCheckStatus, listDeletedItems, listItems, slotStartOf, type PlanItem } from "../study-plan/data";
import { listDoneTodosEver, type Todo } from "../todo/data";
import { listAllEntries, type Entry } from "../study-log/data";
import { entryDone } from "../study-log/entryState";
import { isGraduated, isReviewable, reviewStage } from "../study-log/review";

/** 日日学里按天统计的学习板块（书籍/电影不是每日内容，不计） */
const LOG_BOARDS: [string, string][] = [
  ["code", "代码"],
  ["english", "英语"],
  ["chinese", "语文"],
  ["ai", "AI"],
  ["history", "历史"],
  ["finance", "商金"],
  ["pm", "PM"],
  ["fde", "FDE"],
  ["psych", "心理"],
  ["philo", "哲逻"],
  ["misc", "通识"],
];

/**
 * 小表格「数据源绑定」：按**表 id**把某张表的部分行接到其它模块的数据上，实现自动填。
 * - 靠表 id 绑定（不靠行名，改名不断）；数据不复制、每次打开实时算；用户手填的行照旧存 mini_table_rows。
 * - 新增绑定：给对应表 id 加一条即可（如将来的「学习表格」）。
 */
export interface TableSource {
  /** 标签列 id（行的「项目」列） */
  itemCol: string;
  /** 周一..周日 的列 id（顺序对应本周一到周日） */
  dayCols: string[];
  /** 这些「项目」行的日列自动填（其余行仍手填） */
  autoItems: string[];
  /** 算出 { [项目]: { [列id]: 值 } } */
  compute: (weekDates: string[]) => Promise<Record<string, Record<string, string>>>;
  /**
   * 月视图（2026-12-24）：每个自动行在 `dates` 里**每一天**的原始量（下标对齐 dates）。
   * 周小结、整月小结都由 `summarizeDays` 从这些天里纯算——一个月只读一遍库。
   * 没有这个函数的表不出「周｜月」切换。
   */
  daily?: (dates: string[]) => Promise<Record<string, DayStat[]>>;
  /** 月视图：每个自动行怎么汇总；没列在这里的行月视图不显示 */
  monthKinds?: Record<string, MonthKind>;
}

/** 某一行在某一天的原始量：n＝做了/记了几项，total＝当天一共几项（日日学），num＝一个读数（体重、热量），
 *  full＝这个读数是不是完整的一天（热量：三餐都算了热量才是；没给＝当作完整） */
export interface DayStat {
  n?: number;
  total?: number;
  num?: number | null;
  full?: boolean;
}

/**
 * 一行在月视图里怎么汇总：
 * · list ＝「4 天，9 项」（有几天做了、一共几项）
 * · days ＝「记了 5 天」
 * · ratio＝「看完 6/15」
 * · avg  ＝「日均 1705，记全 2 天，另 4 天只记了一部分」（**只平均记全的天**，见 summarizeDays）
 * · span ＝「66.2 → 65.4（-0.8）」（这段日子里第一次和最后一次的读数）
 */
export type MonthKind = "list" | "days" | "ratio" | "avg" | "span";

const DAY_COLS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/* ───── 时间轴周表的「某一天」：周视图和月视图共用（2026-12-24）─────
 * 周表把一天完成的条目拼成一格文字，月表只数个数——**判断只写在这一处**。
 * 这个项目里「同一套判断写两遍就会走偏」栽过好几次（课程/运动的分界就是为此抽的常量），
 * 加月视图时别图省事再抄一份 compute。 */
interface PlanCtx {
  items: PlanItem[];
  /** 已删掉的条目：只用来把挂在它们身上的完成记录算回去 */
  gone: PlanItem[];
  /** 做完过的待办，含已经从待办页清掉的 */
  todos: Todo[];
  logs: Entry[];
}

async function planCtx(): Promise<PlanCtx> {
  return {
    items: await listItems(),
    gone: await listDeletedItems(),
    todos: await listDoneTodosEver(),
    logs: await listAllEntries(),
  };
}

/** 某一天各条线点了「已完成」的条目标题（工作＝当天 done_at 的待办） */
async function planDayTitles(ctx: PlanCtx, date: string): Promise<Record<string, string[]>> {
  const status = await listCheckStatus(date);
  /**
   * 某一类里当天点了「已完成」的条目标题。**已删的条目也算**（2026-12-24）：做过就是做过。
   * ⚠️ 已删的只在「同名的活条目当天没打」时才补进来——同一件事删了重建过的话，
   *    新旧两条可能同一天都有记录（10/27 的「睡前拉伸」就是），不去重会数成两项。
   */
  const pick = (match: (it: PlanItem) => boolean): string[] => {
    const hit = (it: PlanItem) => match(it) && status.get(it.id) === "done";
    const titles = ctx.items.filter(hit).map((it) => it.title);
    const seen = new Set(titles);
    for (const it of ctx.gone) {
      if (!hit(it) || seen.has(it.title)) continue;
      seen.add(it.title);
      titles.push(it.title);
    }
    return titles;
  };
  const done = (...tracks: string[]) => pick((it) => tracks.includes(it.track));
  /**
   * 课程 / 运动都是 `track='sport'`，靠**开始时间**分开（2026-10-19 她点名拆的，
   * 跟时间轴的 class / sport 两个域同一条界线）：18:30 开始的是课程（周一声乐、周三太极），
   * 其余带时间的都是运动。⚠️ 判据用共用的 `isClassStart`，**别在这里另写数字**——
   * 时间轴那边改了这边没跟就会出现「周表说上了课、时间轴说做了运动」。
   * 没有时间的 sport 条目（原来的「出门散步」）两行都不算，和 2027-01 之前一样。
   */
  const doneSport = (wantClass: boolean) =>
    pick((it) => {
      if (it.track !== "sport") return false;
      const s = slotStartOf(it.time_slot);
      return s >= 0 && isClassStart(s) === wantClass;
    });
  return {
    养生: done("wellness"),
    英语: done("english"),
    学习: done("cert", "ai"),
    课程: doneSport(true),
    运动: doneSport(false),
    阅读: done("reading"),
    工作: [...new Set(ctx.todos.filter((t) => t.done && localDateOf(t.done_at) === date).map((t) => t.title))],
  };
}

/** 某一天日日学各板块的「看完 / 总数」（只列当天有内容的板块） */
function logDayCounts(logs: Entry[], date: string): { label: string; done: number; total: number }[] {
  return LOG_BOARDS.map(([key, label]) => {
    const day = logs.filter((e) => e.entry_date === date && e.board === key && e.kind !== "note");
    return { label, done: day.filter(entryDone).length, total: day.length };
  }).filter((b) => b.total > 0);
}

/**
 * 月视图里的一格＝把一段日子汇总成一句。
 * ⚠️ 没有记录就返回空串（界面显示「—」），**不要返回「0 天」「0%」**——
 * 月视图是回头看做过什么，不是再列一遍没做的。
 */
export function summarizeDays(kind: MonthKind, days: DayStat[]): string {
  // 数字和它的单位之间用不换行空格：列窄的时候在逗号后面折行（「8 天，」/「12 项」），
  // 而不是把「项」单独甩到下一行。
  const nb = "\u00a0";
  if (kind === "list" || kind === "days") {
    const on = days.filter((d) => (d.n ?? 0) > 0);
    if (on.length === 0) return "";
    if (kind === "days") return `记了${nb}${on.length}${nb}天`;
    return `${on.length}${nb}天，${on.reduce((s, d) => s + (d.n ?? 0), 0)}${nb}项`;
  }
  if (kind === "ratio") {
    const total = days.reduce((s, d) => s + (d.total ?? 0), 0);
    if (total === 0) return "";
    const done = days.reduce((s, d) => s + (d.n ?? 0), 0);
    // 一条都没看时不写「0/9」——说清楚排了多少就够了
    return done > 0 ? `看完 ${done}/${total}` : `排了${nb}${total}${nb}条`;
  }
  if (kind === "avg") {
    /**
     * 日均热量**只平均记全的天**（2026-12-24 她定的）：原来只要有数就算一天，
     * 只记了早餐的 300 也进平均 ⇒ 10 月出现「日均 595」，看着像她一天只吃了六百卡。
     * 没记全的天不丢、也不进平均，单独说有几天；一天都没记全就不给日均。
     */
    const rec = days.filter((d) => typeof d.num === "number" && d.num > 0);
    if (rec.length === 0) return "";
    const full = rec.filter((d) => d.full !== false);
    const part = rec.length - full.length;
    if (full.length === 0) return `记了${nb}${rec.length}${nb}天，都只记了一部分`;
    const avg = Math.round(full.reduce((s, d) => s + (d.num ?? 0), 0) / full.length);
    return `日均${nb}${avg}，记全${nb}${full.length}${nb}天${part > 0 ? `，另${nb}${part}${nb}天只记了一部分` : ""}`;
  }
  const nums = days.map((d) => d.num).filter((v): v is number => typeof v === "number" && v > 0);
  if (nums.length === 0) return "";
  // span：这段日子里第一次和最后一次的读数（体重）
  if (nums.length === 1) return String(nums[0]);
  const diff = Math.round((nums[nums.length - 1] - nums[0]) * 100) / 100;
  return `${nums[0]} → ${nums[nums.length - 1]}（${diff > 0 ? "+" : ""}${diff === 0 ? "持平" : diff}）`;
}

export const TABLE_SOURCES: Record<string, TableSource> = {
  // 三餐表格：早/午/晚 + 总卡路里 来自饮食（meal_log）；空腹/睡前体重手填
  "tbl-meals-week": {
    itemCol: "item",
    dayCols: DAY_COLS,
    autoItems: ["空腹体重", "早餐", "午餐", "晚餐", "零食/饮品", "总摄入卡路里", "睡前体重"],
    async compute(weekDates) {
      const res: Record<string, Record<string, string>> = {
        空腹体重: {},
        早餐: {},
        午餐: {},
        晚餐: {},
        "零食/饮品": {},
        总摄入卡路里: {},
        睡前体重: {},
      };
      const weights = await getWeightLog();
      // 一次取够整周，再按天分组（别在循环里每天查一次库）
      const drinks = await listDrinks(weekDates[0]);
      const snacks = await listSnacks(weekDates[0]);
      for (let i = 0; i < 7; i++) {
        const date = weekDates[i];
        const col = DAY_COLS[i];
        const meals = await getMeals(date);
        const total = await dayCalories(date);
        res.早餐[col] = meals.早.content ?? "";
        res.午餐[col] = meals.午.content ?? "";
        res.晚餐[col] = meals.晚.content ?? "";
        // 「零食/饮品」＝当天的饮品和零食摘要 + 合计热量（总摄入那行已含它们，这行是拆开看）
        const dd = drinks.filter((d) => d.date === date);
        const ss = snacks.filter((s) => s.date === date);
        const parts = [
          ...dd.map((d) => [d.brand, d.name].filter(Boolean).join("") || d.subtype),
          ...ss.map((s) => s.name || s.subtype),
        ];
        const kcal = [...dd, ...ss].reduce((sum, r) => sum + (r.calories ?? 0), 0);
        res["零食/饮品"][col] = parts.length
          ? `${parts.join("、")}${kcal ? ` ${kcal}` : ""}`
          : "";
        res.总摄入卡路里[col] = total ? String(total) : "";
        res.空腹体重[col] = weights[date]?.am != null ? String(weights[date].am) : "";
        res.睡前体重[col] = weights[date]?.pm != null ? String(weights[date].pm) : "";
      }
      return res;
    },
    monthKinds: {
      空腹体重: "span", 早餐: "days", 午餐: "days", 晚餐: "days", "零食/饮品": "list", 总摄入卡路里: "avg", 睡前体重: "span",
    },
    async daily(dates) {
      const res: Record<string, DayStat[]> = {
        空腹体重: [], 早餐: [], 午餐: [], 晚餐: [], "零食/饮品": [], 总摄入卡路里: [], 睡前体重: [],
      };
      const weights = await getWeightLog();
      // listDrinks/listSnacks 是「从某天起」，月末之后的在下面按天过滤掉
      const drinks = await listDrinks(dates[0]);
      const snacks = await listSnacks(dates[0]);
      const has = (s: string | null) => ((s ?? "").trim() ? 1 : 0);
      for (const date of dates) {
        const meals = await getMeals(date);
        const total = await dayCalories(date);
        res.早餐.push({ n: has(meals.早.content) });
        res.午餐.push({ n: has(meals.午.content) });
        res.晚餐.push({ n: has(meals.晚.content) });
        res["零食/饮品"].push({
          n: drinks.filter((d) => d.date === date).length + snacks.filter((s) => s.date === date).length,
        });
        // full＝三餐都算了热量。只写了吃什么、热量还没算的那一餐不算——总数里没有它
        res.总摄入卡路里.push({
          num: total || null,
          full: [meals.早, meals.午, meals.晚].every((m) => (m.calories ?? 0) > 0),
        });
        res.空腹体重.push({ num: weights[date]?.am ?? null });
        res.睡前体重.push({ num: weights[date]?.pm ?? null });
      }
      return res;
    },
  },
  // 时间轴周表：六条线 = 当天时间轴里点了「已完成」的条目（运动表格已并入这里）
  // 养生/英语/学习/运动/阅读 走 plan_checks；工作走 todos（当天 done_at）；
  // 日日学走 study_entries（当天各板块「看完/总数」，条目太多、列不下标题，给计数）
  "tbl-plan-week": {
    itemCol: "item",
    dayCols: DAY_COLS,
    autoItems: ["养生", "英语", "工作", "学习", "课程", "运动", "阅读", "日日学"],
    monthKinds: {
      养生: "list", 英语: "list", 日日学: "ratio", 工作: "list", 学习: "list", 课程: "list", 运动: "list", 阅读: "list",
    },
    async compute(weekDates) {
      const ctx = await planCtx();
      const res: Record<string, Record<string, string>> = {
        养生: {}, 英语: {}, 工作: {}, 学习: {}, 课程: {}, 运动: {}, 阅读: {}, 日日学: {},
      };
      for (let i = 0; i < 7; i++) {
        const date = weekDates[i];
        const col = DAY_COLS[i];
        const titles = await planDayTitles(ctx, date);
        for (const k of Object.keys(titles)) res[k][col] = titles[k].join("、");
        res.日日学[col] = logDayCounts(ctx.logs, date)
          .map((b) => `${b.label}${b.done}/${b.total}`)
          .join(" ");
      }
      return res;
    },
    async daily(dates) {
      const ctx = await planCtx();
      const res: Record<string, DayStat[]> = {
        养生: [], 英语: [], 工作: [], 学习: [], 课程: [], 运动: [], 阅读: [], 日日学: [],
      };
      for (const date of dates) {
        const titles = await planDayTitles(ctx, date);
        for (const k of Object.keys(titles)) res[k].push({ n: titles[k].length });
        const boards = logDayCounts(ctx.logs, date);
        res.日日学.push({
          n: boards.reduce((s, b) => s + b.done, 0),
          total: boards.reduce((s, b) => s + b.total, 0),
        });
      }
      return res;
    },
  },
};

/** 本周一~周日的日期（供 compute 用） */
export function currentWeekDates(): string[] {
  return weekDatesOf(mondayOf(todayStr()));
}

/* ───── 周表回看（2026-09-20 Rosie：「小表格要能看到生成之后的每一周」）─────
 * 自动周表（三餐/时间轴周表）按任选的周一重算；第 1 周＝2026-09-21 那周（她定的：下周作为正式第一周
 * 「就把这周当作第一周」），之前的周只显示日期不编号。 */
export const WEEK1_MON = "2026-09-21";

export function weekDatesOf(mon: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

/** 第几周（第 1 周＝WEEK1_MON 那周；更早返回 0 或负数，界面不显示编号） */
export function weekNoOf(mon: string): number {
  return Math.round((Date.parse(mon) - Date.parse(WEEK1_MON)) / (7 * 86400000)) + 1;
}

/* ══════════════════════════ 清单型表格（2026-08-21 加） ══════════════════════════
 *
 * Rosie 要一张「学习表格」：三列＝英语谚语 / 语文成语 / 古诗，点格子弹出释义，
 * 目的是「一眼看出来都学了什么」，且**每次更新自动新增**。
 *
 * ⚠️⚠️ **为什么必须另开一套机制，不能加一条 `TABLE_SOURCES`**：
 *   ① `TableDetail` 只渲染 `mini_table_rows` 里**真实存在的行**，`TABLE_SOURCES` 只是
 *      **覆盖已有行的格子值**。要「自动新增行」就得定期往库里写行 ⇒ 引入同步和重复风险
 *      （种子重复那个坑的同一类问题）。这里的数据源已经在 `study_entries` 里了，
 *      **再复制一份进 mini_table_rows 违反「不复制数据」**。
 *   ② 现有单元格只有四种编辑器，**没有「点开看详情」这种形态**。
 *
 * ⚠️ **而且它本质不是「表格」，是三个并排的清单**：第 3 条谚语和第 3 首古诗之间
 *   没有任何关系，而表格的「行」隐含「这一行的格子相关」。三列长度也不同
 *   （古诗 7 / 成语 6 / 谚语 5）。所以清单型表：**只读、行数＝最长那列、格子各自独立**。
 *
 * 好处：**零落库、零同步、自动增长**——每天注入新内容后，打开就多几行。
 */

/** 清单型表格的一个格子：正面显示 text（+ 可选 badge/tag），点开显示 detail */
export interface ListCell {
  text: string;
  detail: string;
  /** 右上角小徽标，这里用来放复习进度（如 `3/5`、`✓`） */
  badge?: string;
  /** 学的那天，显示在弹窗里 */
  date?: string;
  /**
   * 分类小标签，显示在格子里（不只弹窗）。古诗用它标流派。
   * ⚠️ 刻意也显示在**格子**上而不是只在弹窗里：Rosie 要它的目的是
   * 「一眼看出偏了哪派」，藏进弹窗就得点开七次才数得出来。
   */
  tag?: string;
}

export interface ListSource {
  columns: { id: string; name: string; hint?: string }[];
  /** 说明行（表头下面那句话） */
  note?: string;
  compute: () => Promise<Record<string, ListCell[]>>;
}

/** 复习进度徽标：毕业＝✓，否则 `已过/5`；不进复习队列的内容不给徽标 */
function revBadge(e: Entry): string | undefined {
  if (!isReviewable(e)) return undefined;
  if (isGraduated(e)) return "✓";
  return `${reviewStage(e)}/5`;
}

/** 标题里 `·` 之后那截（「成语 · 青出于蓝」→「青出于蓝」）；没有 `·` 就用整个标题 */
function afterDot(title: string): string {
  const i = title.indexOf("·");
  return i >= 0 ? title.slice(i + 1).trim() : title.trim();
}

/**
 * 古诗标题末尾那对全角括号里的流派（「…《武陵春·风住尘香花已尽》（婉约）」→「婉约」）。
 * ⚠️ 注入古诗时标题**一定要带这个后缀**，流派轮换规则（别连着同一派）就靠它能被看见。
 * 复合的（「田园·山水」「豪放·哲理」「边塞·经典」）只取第一段＝主流派，
 * 否则同一派会因为后缀不同被当成两派、数不出偏斜。
 */
function poemGenre(title: string): string | undefined {
  const m = title.match(/（([^（）]+)）\s*$/);
  if (!m) return undefined;
  return m[1].split(/[·・]/)[0].trim() || undefined;
}

/** 「背诗 Day 6 · 李清照《武陵春·风住尘香花已尽》（婉约）」→「李清照《武陵春…》」 */
function poemName(title: string): string {
  return afterDot(title).replace(/（[^（）]+）\s*$/, "").trim();
}

/**
 * 单词表的表 id。它**不在 `LIST_SOURCES` 里**——形态不是「几列并排的清单」，
 * 而是一片散铺的词（单击看释义、双击标熟），由 `WordTable.tsx` 单独渲染。
 * 放在这里只是为了让 `index.tsx` 和磁贴都能认出它、不用各写一个字符串。
 */
export const WORD_TABLE_ID = "tbl-words";

export const LIST_SOURCES: Record<string, ListSource> = {
  "tbl-learned": {
    note: "点任意一格看释义。内容实时来自日日学，每天更新后自动多出几行，不用手填。徽标＝复习进度（✓＝五次全过已毕业）；古诗后面的小标签＝流派，用来看有没有偏在某一派。",
    columns: [
      { id: "proverb_en", name: "英语谚语", hint: "点开看中文释义" },
      { id: "idiom", name: "语文成语", hint: "点开看意思/出处/例句" },
      { id: "poem", name: "古诗", hint: "点开看原诗和白话 · 标签＝流派" },
      { id: "term", name: "AI 术语卡", hint: "点开看解释" },
    ],
    async compute() {
      const all = await listAllEntries();
      // 都按 entry_date 升序＝学习顺序，新学的排在最下面（跟「每次更新新增进表格」一致）
      // ⚠️ Entry 的 entry_date / title / body 都是 `string | null`，一律兜住空值
      const dateKey = (e: Entry) => e.entry_date ?? "";
      const pick = (board: string, kind: string): Entry[] =>
        all
          .filter((e) => e.board === board && e.kind === kind)
          .sort((a, b) => (dateKey(a) < dateKey(b) ? -1 : dateKey(a) > dateKey(b) ? 1 : 0));
      const cell = (e: Entry, text: string): ListCell => ({
        text,
        detail: e.body ?? "",
        badge: revBadge(e),
        date: e.entry_date ?? undefined,
      });

      return {
        // 英语谚语：正面给英文那句（body 第一行），弹窗给全文（含中文释义）
        proverb_en: pick("english", "谚语").map((e) =>
          cell(e, (e.body ?? "").split("\n")[0].trim() || afterDot(e.title ?? "")),
        ),
        idiom: pick("chinese", "成语").map((e) => cell(e, afterDot(e.title ?? ""))),
        poem: pick("chinese", "古诗").map((e) => ({
          ...cell(e, poemName(e.title ?? "")),
          tag: poemGenre(e.title ?? ""),
        })),
        // AI 术语卡：标题形如「术语卡 · MCP（模型上下文协议）＝ AI 的 USB 接口」
        term: pick("ai", "术语卡").map((e) => cell(e, afterDot(e.title ?? ""))),
      };
    },
  },
};
