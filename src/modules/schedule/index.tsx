import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/Collapse";
import { cn } from "@/lib/utils";
import { PAGE } from "@/lib/ui";
import { useSubPath } from "@/lib/hashRoute";
import { addDays, mondayOf, todayStr } from "@/lib/dates";
import type { AppModule } from "../types";
import {
  applyPeriod,
  ensureSeedAdditions,
  getPeriodOn,
  listAllItems,
  listCheckStatus,
  seedIfEmpty,
  type CheckStatus,
  type PlanItem,
} from "../study-plan/data";
import { isStaleStudyTodo, isStaleTodo, listTodos, type Todo } from "../todo/data";
// 三餐互通（2026-09-20 Rosie）：周历里的三餐块显示饮食模块填的内容（早餐｜茶叶蛋+豆浆）
import { getMeals } from "../supplement/data";
import { Timetable } from "./Timetable";
import { AddPanel, EditorPanel } from "./Editor";
// 路线 2026-09-20 从时间轴搬来（Rosie：时间轴只做一日简览，其余归日程）
import { RoadmapStages } from "../study-plan/RoadmapStages";
import { SEMESTER_TARGET } from "../study-plan/seed";

/**
 * 「日程」独立模块（2026-09-18 从时间轴的 tab 拆出来，Rosie：「我是希望给
 * 一周时间线全览单开一个界面的」）。
 *
 * 页面＝**一周全览**（F1 竖排周历）+ 点块直改的编辑区。
 * 数据＝时间轴的 plan_items 一份数据（含 track='frame' 的作息骨架，2026-09-19 起
 * 骨架也在库里、可编辑、走同步）+ 今天的待办（只读展示在「工作」块里）。
 * **这里是另一个视图 + 一个编辑入口，不是另一份数据。**
 */

function Card() {
  return <p className="text-sm text-muted-foreground">一周时间线全览 · 点任意块可直接编辑</p>;
}

const SCHEDULE_TABS = [
  { key: "week", label: "周视图" },
  { key: "roadmap", label: "路线" },
] as const;

/**
 * 周视图看哪一周（2026-12-24）。只有两档，**刻意不做成 ◀▶ 任意翻周**：
 * · 要解决的是「周中改了只影响以后的东西，本周已过的那几列不变，看着像改了没反应」
 *   （铁律 4 的副作用，10/28 实际发生过）——看一眼下一周就够了；
 * · 再往后的周和下一周长得一样（计划按周几重复），翻过去没有新信息；
 * · 往前翻是「回顾」，那是小表格的事，而且在过去的周里点编辑含义很绕。
 */
const WEEK_CHOICES = [
  { key: "this", label: "本周" },
  { key: "next", label: "下一周" },
] as const;

/** "2026-12-28" → "12/28" */
const md = (date: string) => date.slice(5).replace("-", "/");

function Page() {
  // tab 进 URL（铁律 3）：#/schedule＝周视图，#/schedule/roadmap＝路线
  const [sub, navSub] = useSubPath("schedule");
  const tab = sub[0] === "roadmap" ? "roadmap" : "week";
  // 看哪一周也进 URL：#/schedule/next＝下一周（刷新、前进后退都停在这一周）
  const nextWeek = sub[0] === "next";
  const weekStart = addDays(mondayOf(todayStr()), nextWeek ? 7 : 0);
  const [items, setItems] = useState<PlanItem[]>([]);
  /**
   * 没套经期的原始条目。周历画的是 `items`（经期开着时标题、说明换成了经期版），
   * **编辑区拿的是这一份**——否则保存时会把经期文案当成正式内容写回库里
   * （`editItemFrom` 是把传进去的整条和改动合并后写的）。
   */
  const [rawItems, setRawItems] = useState<PlanItem[]>([]);
  const [weekChecks, setWeekChecks] = useState<Record<string, Map<string, CheckStatus>>>({});
  const [weekMeals, setWeekMeals] = useState<Record<string, Record<string, string>>>({});
  /** 过滤掉学习类之后的全部待办（哪天显示哪条交给 todosOnDate 按天算） */
  const [workTodos, setWorkTodos] = useState<Todo[]>([]);
  // 添加面板默认藏着（2026-09-20 Rosie）：＋ 按钮或双击周历空白处唤醒；空白处双击带预填时间
  const [addCtx, setAddCtx] = useState<{ slot?: string; days?: string; date?: string } | null>(null);
  // day＝null ⇒ 编辑整条；day＝1..7 ⇒ 只改那一天（编辑区拆分）。
  // ⚠️ 存 id 不存对象（2026-09-20 Rosie：「三项都想改要改三遍」）——保存单项后面板不关，
  // 条目从最新 items 里按 id 现取，保存过的行自动变回「未改动」态，其余行的草稿原样留着。
  // week＝选中时周历画的是哪一周：换周之后这份选中自动作废（见 selectedItems），
  // 否则编辑区里「仅这一天」会悄悄指向另一周的日期。
  const [selected, setSelected] = useState<{ ids: string[]; day: number | null; week: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  /** 读库失败过（和「这一周真的什么都没排」要分得开） */
  const [loadFailed, setLoadFailed] = useState(false);
  /** 编辑区外面那层，选中块之后把它滚进视野用 */
  const editorRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    const today = todayStr();
    const [list, periodOn, todos] = await Promise.all([listAllItems(), getPeriodOn(), listTodos()]);
    setRawItems(list);
    setItems(list.map((i) => applyPeriod(i, periodOn)).filter((i): i is PlanItem => i !== null));
    // ⚠️⚠️ 工作块只放**工作**待办，学习类一律挡在外面（2026-09-22 Rosie 截图：
    // 周二工作块里混着「新概念学习／口语跟读／单词背诵」）。两道闸：
    //  ① `source === 'study'`——老复印件的标记；但**云端 todos 至今没有 source 列**，
    //     同步不上去，这道闸对已有数据基本失效；
    //  ② 按标题兜底：标题和任一学习计划条目（english/ai/cert）同名的，不进工作块。
    // 时间轴那边（study-plan 的 todaysWorkTodos）用的是同一套判断，改一处记得对一眼另一处。
    const studyTitles = new Set(
      list.filter((i) => i.track === "english" || i.track === "ai" || i.track === "cert").map((i) => i.title),
    );

    // ⚠️ 2026-10-13 起这里只做**学习类过滤**，不再限定「今天」——
    // 哪天的工作显示在哪天由 `todosOnDate` 按天算（周一做完的留在周一那格，见它的注释）。
    // 原来在这里就把范围掐成今天，导致历史格子里永远看不到干过的活。
    setWorkTodos(
      todos.filter(
        (t) =>
          !isStaleStudyTodo(t, today) &&
          !isStaleTodo(t, today) &&
          // 学习行已改为直接引用计划数据，老复印件（source='study'）不再进工作块
          t.source !== "study" &&
          !studyTitles.has(t.title),
      ),
    );
    const mon = mondayOf(today);
    const checks: Record<string, Map<string, CheckStatus>> = {};
    const meals: Record<string, Record<string, string>> = {};
    // 本周 + 下一周一次读完（14 天）：切周只是换一组日期去取，不用重读，也就不会闪一下空表。
    // 下一周的打卡/三餐通常是空的，读出来就是空 Map，不特判。
    for (let d = 0; d < 14; d++) {
      const date = addDays(mon, d);
      checks[date] = await listCheckStatus(date);
      // 三餐互通：键＝骨架条目的标题（早餐/午餐/晚餐），值＝饮食里填的内容；没填是空串
      const m = await getMeals(date).catch(() => null);
      meals[date] = m
        ? { 早餐: m.早.content ?? "", 午餐: m.午.content ?? "", 晚餐: m.晚.content ?? "" }
        : {};
    }
    setWeekChecks(checks);
    setWeekMeals(meals);
  }, []);

  useEffect(() => {
    (async () => {
      // seedIfEmpty：万一还没播种（或播种曾失败），进这页也能自愈；
      // ensureSeedAdditions：模板纯新增的升级（如 v25 作息骨架）静默补齐，不动她的编辑
      await seedIfEmpty().catch(() => {});
      await ensureSeedAdditions().catch(() => {});
      await reload();
    })()
      .catch(() => setLoadFailed(true))
      .finally(() => setLoaded(true));
  }, [reload]);

  // 保存/删除/新增后只刷数据、不收面板——她要一口气改完一块里的好几项再点 X
  // swap＝历史条目拆行后 id 换了：选中的 id 跟着换，编辑区才会指向新的那一行（见 Editor 的 ItemRow）
  const onChanged = useCallback(
    (swap?: [string, string | null]) => {
      // 先重读、再换选中的 id：新行要先进了列表，编辑区才接得上（反过来会先空一下，正在打的字就丢了）
      reload()
        .then(() => setLoadFailed(false))
        .catch(() => setLoadFailed(true))
        .finally(() => {
          if (!swap) return;
          const [from, to] = swap;
          setSelected((s) =>
            s ? { ...s, ids: s.ids.flatMap((id) => (id !== from ? [id] : to ? [to] : [])) } : s,
          );
        });
    },
    [reload],
  );

  // 从 rawItems 取（见它的注释）：编辑区里看到的、对照的、存回去的都是正式内容，不是经期版
  const selectedItems =
    selected && selected.week === weekStart ? rawItems.filter((i) => selected.ids.includes(i.id)) : null;

  // 编辑区在周历下面，周历有一千多像素高：点了块不滚过去的话，看起来像点了没反应。
  // `nearest`＝已经看得见就不动（保存后换 id 也会走到这里，那时不该跳）
  useEffect(() => {
    if (selected) editorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selected]);

  return (
    <div className={PAGE}>
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h1 className="text-2xl font-semibold">日程</h1>
        <span className="hidden text-sm text-muted-foreground sm:inline">
          {tab === "roadmap"
            ? "2027 年分几步走"
            : "一周全览"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex overflow-hidden rounded-md border">
            {SCHEDULE_TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => navSub(t.key === "week" ? [] : [t.key])}
                className={cn(
                  "px-4 py-1 text-sm transition-colors",
                  tab === t.key ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === "week" && (
            <Button
              variant={addCtx ? "secondary" : "outline"}
              size="icon-sm"
              title="添加新日程（也可以双击周历的空白处）"
              onClick={() => setAddCtx(addCtx ? null : {})}
            >
              <Plus className="size-4" />
            </Button>
          )}
        </div>
      </div>
      {tab === "roadmap" ? (
        <div className="space-y-4">
          {/* 阶段目标 + 她自己写「实际做了什么」；形态刻意不是预排周计划，理由在 roadmap.ts 顶部 */}
          <RoadmapStages />
          <Collapse title="2026 下半年的目标（存档）">
            <p className="text-sm leading-relaxed text-muted-foreground">{SEMESTER_TARGET}</p>
          </Collapse>
        </div>
      ) : loaded ? (
        <>
          {loadFailed && <p className="mb-3 text-sm text-muted-foreground">没读出来，刷新试试。</p>}
          {addCtx && (
            <AddPanel
              key={`${addCtx.slot ?? ""}|${addCtx.days ?? ""}|${addCtx.date ?? ""}`}
              initSlot={addCtx.slot}
              initDays={addCtx.days}
              initDate={addCtx.date}
              onChanged={onChanged}
              onClose={() => setAddCtx(null)}
            />
          )}
          {/* 看哪一周。用小圆钮而不是分段框——右上已经有一个「周视图｜路线」的分段框，长一样会分不清谁管谁 */}
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="flex gap-1.5">
              {WEEK_CHOICES.map((w) => (
                <button
                  key={w.key}
                  onClick={() => navSub(w.key === "next" ? ["next"] : [])}
                  className={cn(
                    "touch-manipulation rounded-full px-3 py-1 text-[13px] transition-colors",
                    (w.key === "next") === nextWeek
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground",
                  )}
                >
                  {w.label}
                </button>
              ))}
            </span>
            <span className="text-sm tabular-nums text-muted-foreground">
              {md(weekStart)} – {md(addDays(weekStart, 6))}
              {/* 这句别写长：375px 下它和日期范围要挤在一行里（第一版多 6 个字，折成了三行） */}
              {nextWeek && " · 还没开始，按现在的安排排的"}
            </span>
          </div>
          <Timetable
            weekStart={weekStart}
            items={items}
            weekChecks={weekChecks}
            weekMeals={weekMeals}
            workTodos={workTodos}
            onSelect={(sel, day) => setSelected({ ids: sel.map((i) => i.id), day, week: weekStart })}
            onAddAt={(dayNum, slot) =>
              // date＝她双击的**那一列**的日期（看着下一周就是下一周的那天）：「工作→待办」要落在那天
              setAddCtx({ slot, days: String(dayNum), date: addDays(weekStart, dayNum - 1) })
            }
          />
          <div ref={editorRef}>
            <EditorPanel
              selected={selectedItems}
              day={selected?.day ?? null}
              weekStart={weekStart}
              onChanged={onChanged}
              onClose={() => setSelected(null)}
            />
          </div>
        </>
      ) : (
        <p className="py-8 text-sm text-muted-foreground">读取本周计划…</p>
      )}
    </div>
  );
}

const scheduleModule: AppModule = {
  manifest: {
    id: "schedule",
    name: "日程",
    icon: CalendarDays,
    description: "一周时间线全览",
    defaultSize: { w: 1, h: 1 },
  },
  Card,
  Page,
};

export default scheduleModule;
