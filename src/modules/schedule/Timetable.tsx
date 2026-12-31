import { useState } from "react";
import { CalendarRange, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { addDays, todayStr } from "@/lib/dates";
import { dayNumOf, matchesDay, type CheckStatus, type PlanItem } from "../study-plan/data";
import { todosOnDate, type Todo } from "../todo/data";

/**
 * 「日程」＝一周全览，F1 竖排周历（2026-09-19 Rosie 选定）：
 * 七列＝七天、纵向＝时间（06:00–22:30），块的位置＝几点、块的高度＝多长，名字直接写在块里。
 *
 * ⚠️ 2026-09-19 起**没有硬编码的作息骨架了**：骨架＝ plan_items 里 track='frame' 的条目
 * （种子 v25 播入，和其他计划一样可编辑、走同步——Rosie 的要求「都调用同一种模块」）。
 * 改作息直接在这页点块编辑，不用改代码。
 *
 * 今天的「工作」块里同步显示今天的待办（一个时间段＝一段，段里装多个条目——她点名要的，
 * 同时间轴表格版一个思路）。待办在这里只读，增删改去待办模块。
 *
 * 颜色（2026-09-19 Rosie 三调，见 BLOCK_STYLE）：三档蓝，学习（AI+英语）最深、
 * 运动养生居中、作息骨架最浅。她先嫌深蓝跳（#378ADD 撤了）、又嫌最浅档隐身（各加深一档）——
 * 再调色时保持「三档、层次靠深浅」这个骨架，动具体色值就行。
 */

/** 版块默认名（占位条目标题）：块里有细项时这些行自动隐藏。新锁定的版块名加进来即可 */
const PLACEHOLDER_TITLES = new Set(["学习", "英语", "日日学"]);

const DAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const AXIS_START = 360; // 06:00
const AXIS_END = 1350; // 22:30（平时画到这里；这一周有更晚的块就跟着拉长，见 axisEnd）
const PX_PER_MIN = 1.15; // 一分钟几像素：1.15 ⇒ 全天约 1139px。09-19 Rosie 要求整体文字放大，
// 字大了行就高（15px × 1.3 ≈ 20px/行），晨间合并块 4 行要 ~80px（75min），比例跟着提

function parseSlot(s: string | null): { from: number; to: number } | null {
  const m = (s ?? "").match(/(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return { from: Number(m[1]) * 60 + Number(m[2]), to: Number(m[3]) * 60 + Number(m[4]) };
}
function fmt(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
const y = (min: number) => (min - AXIS_START) * PX_PER_MIN;

interface Part {
  label: string;
  item?: PlanItem;
  /** 待办条目专用：完成态直接来自 todos 表，不走 plan_checks */
  todoDone?: boolean;
}
interface Block {
  from: number;
  to: number;
  kind: "frame" | "study" | "english" | "plan";
  /** 合并分组键（track 级，reading 并入 wellness）：同组且间隔≤30min 的条目合成一个大块。
   *  这是 Rosie 的容器模型（2026-09-20）：「一段时间属于一个区块，里面我填不同的内容」——
   *  早上 06:10–07:25 是一个运动块、周末上午是一个学习块，块内小段是填充物不是独立块。 */
  grp?: string;
  parts: Part[];
}

/** 列太窄放不下长标题：砍掉括号里的说明（「英语（新概念整块：…）」→「英语」），悬停看全称。
 *  短标题不砍——「八段锦（武当版）」的版本信息她要看（09-19 的示意图里写着两版并列）。 */
function shortTitle(t: string): string {
  return t.length <= 10 ? t : t.replace(/[（(].*$/, "");
}

function buildDay(
  dayNum: number,
  date: string,
  items: PlanItem[],
  /** 过滤掉学习类之后的全部待办；这一天显示哪几条在下面找到「工作」块之后再算 */
  workTodos: Todo[],
  today: string,
  meals: Record<string, string>,
): { blocks: Block[]; noTime: PlanItem[]; looseTodos: Todo[] } {
  const blocks: Block[] = [];
  const noTime: PlanItem[] = [];
  const plans: Block[] = [];
  // 日日学是**独立版块**（2026-09-20 她点名「怎么跟学习又重叠了」）：先找出它今天的时段，
  // 落在这个时段里的学习条目归日日学的组，时段外的「学习」即使只隔 5 分钟也不粘连
  let dailyFrom = -1;
  let dailyTo = -1;
  for (const it of items) {
    if (it.title !== "日日学" || !matchesDay(it, dayNum, date)) continue;
    const p = parseSlot(it.time_slot);
    if (p) {
      dailyFrom = p.from;
      dailyTo = p.to;
    }
  }
  for (const it of items) {
    if (!matchesDay(it, dayNum, date)) continue;
    const p = parseSlot(it.time_slot);
    if (!p) {
      if (it.track !== "frame") noTime.push(it);
      continue;
    }
    const kind =
      it.track === "frame" ? "frame" : it.track === "english" ? "english" : it.track === "ai" || it.track === "cert" ? "study" : "plan";
    // 三餐互通（2026-09-20）：饮食里填了就显示「早餐｜茶叶蛋+豆浆」，没填就还是「早餐」
    const label =
      kind === "frame" && meals[it.title] ? `${it.title}｜${meals[it.title]}` : shortTitle(it.title);
    // 分组键按 track（阅读并入养生——晚间泡脚+阅读+拉伸是同一个养生块）；
    // 英语和学习同色不同组：周末英语块 09:40 结束、学习块 09:45 开始，不能焊成一坨；
    // 日日学时段内的学习条目单独成「daily」组（同色），和外面的学习块永不合并
    let grp = it.track === "reading" ? "wellness" : (it.track as string);
    if ((it.track === "ai" || it.track === "cert") && dailyTo > 0 && p.from < dailyTo && p.to > dailyFrom) {
      grp = "daily";
    }
    const block: Block = { ...p, kind, grp, parts: [{ label, item: it }] };
    if (kind === "frame") blocks.push(block);
    else plans.push(block);
  }
  // 今天的待办装进第一个「工作」块——一个时间段＝一段，段里装多个条目（Rosie 要的联动）
  const work = blocks.find((b) => b.parts[0]?.label === "工作");
  // 这一天该显示的待办。有没有「工作」块会影响收哪些（没有的那天不收逾期顺延的）——
  // 这条规矩在 todosOnDate 里，和时间轴共用，别在这儿另写一遍过滤
  const todosForDay = todosOnDate(workTodos, date, today, !!work);
  if (work) work.parts.push(...todosForDay.map((t) => ({ label: t.title, todoDone: t.done === 1 })));
  /**
   * 这天没有「工作」块（周末）时待办没处装，原来就整个不显示（2026-12-24 修）。
   * 现在挂到这一列底下，和没写钟点的计划放一起。⚠️ **只收两种**：明确排在这一天的（`due_date` 正好是这天）、
   * 这一天做完的。逾期顺延过来的不收——工作域是 weekdaysOnly，周六打开不该被周五没做完的活堆一列。
   */
  const looseTodos = work ? [] : todosForDay;

  plans.sort((a, b) => a.from - b.from || a.to - b.to);
  /** ⚠️ 合并规则（2026-09-20 Rosie 容器模型定稿）：**同组（grp）且间隔≤30min 合成一个块**，
   *  块内一项一行。这让 06:10–07:25 的晨间养生（揉腹/逼毒→隔 30min→八段锦）是一个完整块，
   *  同时段重叠的英语三件套也是一个块；而英语↔学习（不同组）、运动↔养生（不同组）
   *  即使只隔几分钟也各自成块——组的边界就是她说的「区块」边界。 */
  for (const b of plans) {
    const prev = blocks[blocks.length - 1];
    if (prev && prev.grp && prev.grp === b.grp && b.from <= prev.to + 30) {
      prev.to = Math.max(prev.to, b.to);
      prev.parts.push(...b.parts);
    } else {
      blocks.push(b);
    }
  }
  /** 占位规则（2026-09-20 Rosie：「什么都不写就显示英语，写了详细项目就显示详细项目」）：
   *  「学习/英语/日日学」是版块的默认名（占位条目）——块里有别的项目时占位行隐藏，
   *  块空着时占位行独自撑名字。占位条目本身照常可打卡（当天没细项就勾它）。 */
  for (const b of blocks) {
    if (b.parts.length <= 1) continue;
    const detail = b.parts.filter((p) => !(p.item && PLACEHOLDER_TITLES.has(p.item.title)));
    if (detail.length > 0 && detail.length < b.parts.length) b.parts = detail;
  }
  // 骨架先画、计划后画：偶有重叠时计划块盖在骨架上面（DOM 顺序即层级）
  blocks.sort((a, b) => (a.kind === "frame" ? 0 : 1) - (b.kind === "frame" ? 0 : 1) || a.from - b.from);
  return { blocks, noTime, looseTodos };
}

// 09-19 Rosie：「浅蓝过于浅了，搞稍微深色一点」——三档各加深一档，层次关系不变
const BLOCK_STYLE: Record<Block["kind"], string> = {
  study: "bg-[#6FA7E4] text-[#04264A]",
  english: "bg-[#6FA7E4] text-[#04264A]", // 和学习同色（她定的三档蓝），但合并分组分开、各自成块
  plan: "bg-[#A6CBF1] text-[#0C447C]",
  // 骨架＝最浅档。⚠️ 它铺在白色列上，不描边就快看不见了——border 别删
  frame: "bg-[#D5E7F7] text-[#4F7EAD] border border-[#BBD7EF]",
};

export function Timetable({
  weekStart,
  items,
  weekChecks,
  weekMeals,
  workTodos,
  onSelect,
  onAddAt,
}: {
  /** 要画的那一周的周一（2026-12-24 起由日程页传入：本周或下一周）。
   *  ⚠️ 「今天」的高亮一律按 `d.date === today` 判，别按周几——否则下一周里同一个周几也会亮。 */
  weekStart: string;
  items: PlanItem[];
  weekChecks: Record<string, Map<string, CheckStatus>>;
  /** date → { 早餐/午餐/晚餐 → 饮食里填的内容 }，三餐块显示用 */
  weekMeals: Record<string, Record<string, string>>;
  /** 过滤掉学习类之后的**全部**待办；哪天显示哪条由 todosOnDate 按天算（见它的注释） */
  workTodos: Todo[];
  /** 把块里的计划条目交给日程页的编辑区（待办条目不在内，去待办模块改）。
   *  day＝null ⇒ 编辑整条（一周同款一起变，双击触发）；
   *  day＝1..7 ⇒ 只改那一天（单击块出 🖊 再点触发，编辑区负责拆分）。 */
  onSelect: (items: PlanItem[], day: number | null) => void;
  /** 双击某天的空白处 ⇒ 唤醒顶部添加面板并预填（那一天 + 按点击高度猜的整刻时间） */
  onAddAt: (dayNum: number, slot: string) => void;
}) {
  // 单击选中的块（`${date}-${k}`）：右上角出 🖊，点 🖊 只改这一天
  const [active, setActive] = useState<string | null>(null);
  const today = todayStr();
  const mon = weekStart;
  // 只用来给窄屏的「一次看一天」选个默认的周几；高亮今天看日期，不看它
  const todayNum = dayNumOf(today);


  /**
   * 窄屏（手机）＝**一次只看一天**，上面给一条星期选择条。
   *
   * ⚠️ 七列硬挤进 375px ＝ 每列 47px，块里的字全被 truncate 吃光，等于什么都看不见。
   * 这不是「挤一点」而是「不可用」，所以换一套渲染：列的算法不动，只渲染选中那天。
   * 分界取 768（md）：iPhone 竖屏走单日，iPad 竖屏 768 起仍是整周——
   * 「一周全览」本来就是这页的意义，宽度够就别拆。
   */
  const narrow = useMediaQuery("(max-width: 767px)");
  const [pickDay, setPickDay] = useState(todayNum);
  /**
   * ⚠️ 触屏上**没有 hover**，所以块上那个写着完整时间段的 `title` tooltip 根本看不到
   * ——手机和 iPad 上就只能靠块的高度猜它几点到几点（2026-10-27 Rosie 点名要修）。
   * 判据用 `(hover: none)` 而不是宽度：iPad 横屏有 1024px 宽，但照样没有鼠标。
   */
  const touch = useMediaQuery("(hover: none)");

  const days = DAY_NAMES.map((name, i) => {
    const dayNum = i + 1;
    const date = addDays(mon, i);
    return {
      name,
      dayNum,
      date,
      ...buildDay(dayNum, date, items, workTodos, today, weekMeals[date] ?? {}),
      checks: weekChecks[date],
    };
  });
  const shown = narrow ? days.filter((d) => d.dayNum === pickDay) : days;

  /**
   * 轴画到几点。平时 22:30；这一周里有更晚的块（2027-01 调作息的过渡期，睡前那几项排到 23:50）
   * 就跟着拉长，取整到半小时。⚠️ 按整周算而不是按 `shown`：窄屏一次只看一天，
   * 切换星期时整块高度不该跟着跳。
   */
  const axisEnd = Math.min(
    1440,
    Math.max(AXIS_END, ...days.flatMap((d) => d.blocks.map((b) => Math.ceil(b.to / 30) * 30))),
  );
  const hourMarks = [420, 540, 660, 780, 900, 1020, 1140, 1260, 1380].filter((h) => h < axisEnd); // 每两小时

  /**
   * 左侧时间列上要标哪些刻度。
   * 鼠标端＝固定的每两小时（有 tooltip 就够了）；
   * 触屏端＝**当前显示的每一个块的起点和终点**，这样任意一块的时间段都能从左边读出来。
   * ⚠️ 要去重：七天视图里很多块时间相同（三餐、通勤），而且挨太近的标签会叠在一起。
   *    12px 的字约占 14px 高，`PX_PER_MIN`＝1.15 ⇒ 相隔 13 分钟以上才留。
   */
  const timeMarks = (() => {
    if (!touch) return hourMarks;
    const mins = new Set<number>();
    for (const d of shown) for (const b of d.blocks) mins.add(b.from), mins.add(b.to);
    const out: number[] = [];
    for (const m of [...mins].sort((a, z) => a - z)) {
      if (out.length === 0 || m - out[out.length - 1] >= 13) out.push(m);
    }
    return out.length > 0 ? out : hourMarks;
  })();

  return (
    <div>
      {/* 窄屏的星期选择条（宽屏不显示，那时七列全在） */}
      {narrow && (
        <div className="mb-2 flex gap-1">
          {days.map((d) => (
            <button
              key={d.dayNum}
              onClick={() => setPickDay(d.dayNum)}
              className={cn(
                "min-w-0 flex-1 touch-manipulation rounded-lg px-1 py-2 text-[13px] leading-tight transition-colors",
                d.dayNum === pickDay
                  ? "bg-primary text-primary-foreground"
                  : d.date === today
                    ? "bg-[#E6F1FB] text-[#185FA5]"
                    : "text-muted-foreground hover:bg-accent",
              )}
            >
              <div>{d.name.slice(1)}</div>
              <div className="text-[11px] opacity-70">{d.date.slice(8)}</div>
            </button>
          ))}
        </div>
      )}
      {/* 表头：星期 + 日期，今天高亮。窄屏不要——上面的选择条已经写了同样的信息，
          手机上每一行垂直空间都金贵 */}
      <div className={cn("flex", narrow && "hidden")}>
        <div className="w-11 shrink-0" />
        {shown.map((d) => (
          <div key={d.dayNum} className="min-w-0 flex-1 px-0.5 pb-2 text-center">
            <span
              className={cn(
                "inline-block rounded-full px-3 py-1 text-[15px] font-medium",
                d.date === today ? "bg-primary text-primary-foreground" : "text-foreground",
              )}
            >
              {d.name}
            </span>
            <div className="text-[12px] text-muted-foreground">{d.date.slice(5).replace("-", "/")}</div>
          </div>
        ))}
      </div>

      {/* 周历主体：左时间轴 + 七列 */}
      <div className="relative flex" style={{ height: y(axisEnd) }}>
        {hourMarks.map((h) => (
          <div
            key={h}
            className="pointer-events-none absolute left-11 right-0 border-t border-border/60"
            style={{ top: y(h) }}
          />
        ))}
        <div className="relative w-11 shrink-0">
          {timeMarks.map((h) => (
            <span
              key={h}
              className={cn(
                "absolute right-1.5 tabular-nums text-muted-foreground",
                // 触屏下刻度密得多，字小一号才塞得进 44px 的时间列
                touch ? "text-[10.5px]" : "text-[12px]",
              )}
              style={{ top: y(h) - 8 }}
            >
              {fmt(h)}
            </span>
          ))}
        </div>
        {shown.map((d) => (
          <div
            key={d.dayNum}
            title="双击空白处＝在这个时间加新日程"
            onDoubleClick={(e) => {
              // 只处理列空白：块自己的双击已 stopPropagation。按点击高度换算成 15 分钟整刻，默认给 1 小时
              const rect = e.currentTarget.getBoundingClientRect();
              const min = AXIS_START + Math.round((e.clientY - rect.top) / PX_PER_MIN / 15) * 15;
              onAddAt(d.dayNum, `${fmt(Math.max(AXIS_START, min))}–${fmt(Math.min(min + 60, axisEnd))}`);
            }}
            className={cn(
              "relative min-w-0 flex-1 touch-manipulation border-l border-border/60",
              d.date === today && "bg-[#F3F8FE]",
            )}
          >
            {d.blocks.map((b, k) => {
              const h = Math.max(8, y(b.to) - y(b.from));
              const stOf = (p: Part) => (p.item ? d.checks?.get(p.item.id) : undefined);
              const allDone =
                b.parts.some((p) => p.item) && b.parts.every((p) => !p.item || stOf(p) === "done");
              const tip =
                `${fmt(b.from)}–${fmt(b.to)} ` +
                b.parts
                  .map((p) => (p.item?.title ?? p.label) + (stOf(p) === "skip" ? "（今天做不了）" : ""))
                  .join(" / ") +
                " · 双击改整条 · 单击出🖊只改这天";
              const editable = b.parts.filter((p) => p.item).map((p) => p.item!);
              // 带日期：切到另一周时，上一周点亮的那个块不会在同一位置继续亮着
              const blockKey = `${d.date}-${k}`;
              return (
                <div
                  key={k}
                  title={tip}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (editable.length > 0) setActive(active === blockKey ? null : blockKey);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation(); // 别冒泡到列的「双击空白加日程」
                    if (editable.length > 0) onSelect(editable, null);
                  }}
                  className={cn(
                    "absolute inset-x-0.5 cursor-pointer touch-manipulation select-none overflow-hidden rounded-lg px-2 py-0.5 text-[15px] leading-[1.3]",
                    BLOCK_STYLE[b.kind],
                    allDone && "opacity-60",
                  )}
                  style={{ top: y(b.from), height: h }}
                >
                  {/* 单击块之后出的两个编辑入口。
                      ⚠️ 「改整条」以前**只有双击**能触发——触屏上双击既难点准、又会被
                      Safari 当成双击缩放（已用 touch-manipulation 关掉），等于手机上根本改不了整条。
                      所以这里补一个按钮：双击保留给鼠标，手指走按钮。 */}
                  {active === blockKey && editable.length > 0 && (
                    <div className="absolute right-1 top-1 flex gap-1">
                      <button
                        title={`只改${d.name}这一天`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActive(null);
                          onSelect(editable, d.dayNum);
                        }}
                        className="touch-manipulation rounded-md bg-white/85 p-1.5 text-[#185FA5] shadow-sm"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        title="改整条（每周都变）"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActive(null);
                          onSelect(editable, null);
                        }}
                        className="touch-manipulation rounded-md bg-white/85 p-1.5 text-[#185FA5] shadow-sm"
                      >
                        <CalendarRange className="size-4" />
                      </button>
                    </div>
                  )}
                  {/* 一项一行（2026-09-19 Rosie：「区块里的每一项都单开一行」）；标题里的手动换行
                      （编辑区 Ctrl+Enter）也各占一行；放不下的行被 overflow 裁掉，悬停 tooltip 里有全部 */}
                  {/* 状态样式（2026-09-20 Rosie 定）：已完成＝字上绿杠；今天做不了＝红×＋红杠 */}
                  {h >= 20 &&
                    b.parts.map((p, j) => {
                      const st = stOf(p);
                      const done = st === "done" || p.todoDone;
                      return p.label.split("\n").map((line, li) => (
                        <div
                          key={`${j}-${li}`}
                          className={cn(
                            "truncate",
                            done && "line-through decoration-emerald-500 decoration-2",
                            st === "skip" && "line-through decoration-red-500 decoration-2 opacity-75",
                          )}
                        >
                          {st === "skip" && li === 0 && <span className="text-red-500">✗</span>}
                          {line}
                        </div>
                      ));
                    })}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* 没写钟点的计划（少见）、以及没有「工作」块那天的工作待办：挂在对应列底下 */}
      {shown.some((d) => d.noTime.length > 0 || d.looseTodos.length > 0) && (
        <div className="flex pt-2">
          <div className="w-11 shrink-0" />
          {shown.map((d) => (
            <div key={d.dayNum} className="min-w-0 flex-1 space-y-1 px-0.5">
              {d.noTime.map((it) => (
                <div
                  key={it.id}
                  onDoubleClick={() => onSelect([it], null)}
                  className={cn(
                    "cursor-pointer touch-manipulation select-none truncate rounded-lg border border-dashed border-[#A6CBF1] px-2 py-0.5 text-[13px] text-[#185FA5]",
                    d.checks?.get(it.id) === "done" && "line-through decoration-emerald-500 decoration-2",
                  )}
                  title={`${it.title} · 双击编辑`}
                >
                  {shortTitle(it.title)}
                </div>
              ))}
              {d.looseTodos.map((t) => (
                <div
                  key={t.id}
                  className={cn(
                    "truncate rounded-lg border border-dashed border-[#A6CBF1] px-2 py-0.5 text-[13px] text-[#185FA5]",
                    t.done === 1 && "line-through decoration-emerald-500 decoration-2",
                  )}
                  title={`${t.title} · 待办（在待办页改）`}
                >
                  {t.title}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* 页脚图例 2026-09-20 撤（Rosie：「这咋还在，给我隐藏了」）——她已用熟，说明书只碍眼。
          操作速查（给以后的维护者）：深=学习/中=运动养生/浅=骨架；绿杠=已完成、红✗=今天做不了；
          双击块=改删整条、单击出🖊=只改那天（行内选每周X/仅该日期）、双击空白或右上＋=加新日程 */}
    </div>
  );
}
