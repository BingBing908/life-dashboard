import { useEffect, useState } from "react";
import { ListTodo, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapse } from "@/components/Collapse";
import { DoneToggle } from "@/components/DoneToggle";
import { Input } from "@/components/ui/input";
import { EditableText } from "@/components/EditableText";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { CARD, CARD_TITLE, PAGE } from "@/lib/ui";
import { useSubPath } from "@/lib/hashRoute";
import { addDays, localDateOf, todayStr } from "@/lib/dates";
import type { AppModule } from "../types";
import { HabitPanel } from "../habit-checkin";
import { getCheckins, listHabits } from "../habit-checkin/data";
import {
  dayNumOf,
  listCheckStatus,
  listItems,
  listLatestNotes,
  listNotes,
  matchesDay,
  setCheckStatus,
  setNote,
  type CheckStatus,
  type PlanItem,
} from "../study-plan/data";
import {
  clearDone,
  createTodo,
  isStaleStudyTodo,
  isStaleTodo,
  STALE_TODO_DAYS,
  touchTodo,
  deleteTodo,
  listTodos,
  QUADRANTS,
  setTodoDueDate,
  setTodoQuadrant,
  toggleTodo,
  updateTodoDetail,
  updateTodoTitle,
  type Quadrant,
  type Todo,
} from "./data";

/** 四象限配色（bg 底 / text 字 / dot 圆点） */
const Q_STYLE: Record<Quadrant, { bg: string; text: string; dot: string }> = {
  iu: { bg: "bg-red-50",    text: "text-red-800",    dot: "bg-red-500" },
  in: { bg: "bg-amber-50",  text: "text-amber-800",  dot: "bg-amber-500" },
  nu: { bg: "bg-blue-50",   text: "text-blue-800",   dot: "bg-blue-500" },
  nn: { bg: "bg-zinc-100",  text: "text-zinc-600",   dot: "bg-zinc-400" },
};

/** 象限彩签。传了 onChange 就可点——**点一下展开四个象限，直接挑要改成哪个**。
 *  2026-07-29 Rosie 要求：判断重要程度经常是事后才改的，原来只能删掉重建太麻烦。
 *  ⚠️ 最初做成「点一下跳下一个」的循环（iu→in→nu→nn→iu），当天就被否了：
 *  「能不能改成点一下选变成哪个，而不是必须得按顺序点一遍才行」——循环最坏要点三下，
 *  而且每点一下都写一次库、经过两个不想要的中间状态。改成直接选，一次到位。 */
function QuadrantTag({ q, onChange }: { q: Quadrant; onChange?: (next: Quadrant) => void }) {
  const [open, setOpen] = useState(false);
  const s = Q_STYLE[q];
  const name = QUADRANTS.find((x) => x.key === q)?.name ?? q;
  const cls = cn(
    "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px]",
    s.bg,
    s.text,
  );
  if (!onChange) {
    return (
      <span className={cls}>
        <span className={cn("size-1.5 rounded-full", s.dot)} />
        {name}
      </span>
    );
  }
  return (
    <span className="relative inline-flex shrink-0">
      {/* 关菜单靠这层透明底罩：点页面任何地方都收起，不用 ref + document 监听 */}
      {open && <span className="fixed inset-0 z-10" onClick={() => setOpen(false)} />}
      <button
        onClick={() => setOpen((v) => !v)}
        title="点一下改重要程度"
        className={cn(cls, "transition-colors hover:ring-1 hover:ring-primary/40")}
      >
        <span className={cn("size-1.5 rounded-full", s.dot)} />
        {name}
      </button>
      {open && (
        <span className="absolute top-full right-0 z-20 mt-1 flex min-w-32 flex-col gap-0.5 rounded-lg border bg-card p-1 shadow-md">
          {QUADRANTS.map((x) => (
            <button
              key={x.key}
              onClick={() => {
                setOpen(false);
                if (x.key !== q) onChange(x.key);
              }}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs whitespace-nowrap hover:bg-accent",
                x.key === q && "font-medium",
              )}
            >
              <span className={cn("size-1.5 shrink-0 rounded-full", Q_STYLE[x.key].dot)} />
              {x.name}
              {x.key === q && <span className="ml-auto text-muted-foreground">·当前</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** 已完成的待办行：勾态 + 标题划线 + 小字 detail + 「做了：…」笔记（今天完成的留主列表底部、更早的进历史已完成，两处同一展示） */
function FinishedRow({ todo, note, dateLabel, onClear, onDelete }: { todo: Todo; note: string; dateLabel?: string; onClear: () => void; onDelete: () => void }) {
  return (
    <div className="group rounded-lg border px-4 py-3 hover:bg-accent/40">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <DoneToggle state="done" onDone={() => {}} onSkip={() => {}} onClear={onClear} size="sm" />
        <span className="min-w-[8rem] flex-1 truncate text-[15px] text-muted-foreground line-through">{todo.title}</span>
        {dateLabel && <span className="shrink-0 text-[11px] text-muted-foreground/70">{dateLabel}</span>}
        <button
          className="invisible shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
          title="删除"
          onClick={onDelete}
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      {(todo.detail ?? "").trim() && (
        <p className="mt-1 pl-1 text-xs leading-relaxed text-muted-foreground/80">{todo.detail}</p>
      )}
      {/* ⚠️ 这一行前面原来有个 ✍ 图标，2026-10-28 按她要求去掉了（「那个黄色图标早要求删了」）——
          笔记有底色块已经够区分，再挂个 emoji 只是噪音。别手贱加回来。
          ⚠️ 注释只能放在这里（JSX 子节点位置），**不能塞进下面 `{… && ( … )}` 的括号里**——
          那里面只允许一个 JSX 元素，塞一条 JSX 注释进去会直接编译失败（2026-10-28 就是这么挂的 CI）。*/}
      {note.trim() && (
        <p className="mt-1.5 rounded-md bg-accent/60 px-2.5 py-1.5 text-xs leading-relaxed text-accent-foreground">
          {note}
        </p>
      )}
    </div>
  );
}

/**
 * 放久了的待办的一行（2026-12-23）：标题 + 三个去向。
 * ⚠️ 顶层组件（里面有日期输入框，嵌进 Page 会在重渲染时被卸载重挂）。
 * ⚠️ 日期要**点「定了」才生效**，不能选了就走：桌面上手敲日期时，年份敲到一半（0002、0020…）
 *   也是合法日期、也会触发 onChange，那样这条会带着一个公元 2 年的日期直接消失。
 */
function StaleRow({
  todo,
  today,
  onKeep,
  onMove,
  onDrop,
}: {
  todo: Todo;
  today: string;
  onKeep: () => void;
  onMove: (date: string) => void;
  onDrop: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [date, setDate] = useState("");
  const touched = (todo.updated_at ?? todo.created_at ?? "").slice(0, 10);
  const btn = "shrink-0 rounded-md border px-2.5 py-1 text-xs transition-colors";
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-[8rem] flex-1 text-[15px]">{todo.title}</span>
        <QuadrantTag q={todo.quadrant} />
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {todo.created_at.slice(0, 10)} 建{touched && touched !== todo.created_at.slice(0, 10) ? ` · ${touched} 后没动过` : ""}
        </span>
      </div>
      {(todo.detail ?? "").trim() && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{todo.detail}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button onClick={onKeep} className={cn(btn, "hover:bg-accent")} title="放回上面的列表">
          还要做
        </button>
        {picking ? (
          <>
            <input
              type="date"
              autoFocus
              min={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-7 shrink-0 rounded-md border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-primary/40"
            />
            <button
              onClick={() => onMove(date)}
              disabled={!date || date < today}
              className={cn(btn, "bg-primary text-primary-foreground disabled:opacity-40")}
            >
              定了
            </button>
            <button onClick={() => setPicking(false)} className={cn(btn, "text-muted-foreground hover:bg-accent")}>
              取消
            </button>
          </>
        ) : (
          <button onClick={() => setPicking(true)} className={cn(btn, "hover:bg-accent")} title="到那天它会自己出现在「今天」里">
            改到某天
          </button>
        )}
        <button onClick={onDrop} className={cn(btn, "text-muted-foreground hover:border-destructive hover:text-destructive")} title="从待办里拿掉">
          不做了
        </button>
      </div>
    </div>
  );
}

function Card() {
  const [summary, setSummary] = useState<{
    today: number;
    total: number;
    habitsTotal: number;
    habitsDone: number;
  } | null>(null);

  useEffect(() => {
    (async () => {
      const [todos, habits, checkins] = await Promise.all([
        listTodos(),
        listHabits(),
        getCheckins(1),
      ]);
      const today = todayStr();
      // 学习类过期不顺延（isStaleStudyTodo）：昨天的学习任务不再回到待做，今天有今天的
      const pending = todos.filter((t) => !t.done && !isStaleStudyTodo(t, today) && !isStaleTodo(t, today) && t.source !== "study");
      setSummary({
        today: pending.filter((t) => t.due_date && t.due_date <= today).length,
        total: pending.length,
        habitsTotal: habits.length,
        habitsDone: habits.filter((h) => checkins.get(h.id)?.has(today)).length,
      });
    })().catch(() =>
      setSummary({ today: 0, total: 0, habitsTotal: 0, habitsDone: 0 }),
    );
  }, []);

  if (summary === null)
    return <p className="text-sm text-muted-foreground">加载中…</p>;
  const { today, total, habitsTotal, habitsDone } = summary;
  return (
    <p className="text-sm text-muted-foreground">
      待办 <span className="font-medium text-foreground">{total}</span> 项（今天{" "}
      <span className="font-medium text-foreground">{today}</span>）
      {habitsTotal > 0 && (
        <>
          {" · 打卡 "}
          <span className="font-medium text-foreground">{habitsDone}</span>/{habitsTotal}
        </>
      )}
    </p>
  );
}

function Page() {
  // 双界面：主界面工作（#/todo）、副界面学习（#/todo/study）——2026-09-20 Rosie 定
  const [sub, navSub] = useSubPath("todo");
  const tab = sub[0] === "study" ? "study" : "work";
  const [todos, setTodos] = useState<Todo[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [newQuadrant, setNewQuadrant] = useState<Quadrant>("in");
  const [newToToday, setNewToToday] = useState(false);
  const [filterQ, setFilterQ] = useState<Quadrant | null>(null);
  const [filterToday, setFilterToday] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({}); // 今天的「我做了什么」，存 plan_notes（可编辑）
  // 待办的「今天做不了」（2026-09-20 Rosie：未完成点不了不合理）——借 plan_checks 存 skip
  // （按 id+日期），明天自动回待做，零改表；与时间轴工作域共用同一份状态
  const [skipMap, setSkipMap] = useState<Map<string, CheckStatus>>(new Map());
  /** 今天的学习条目（2026-09-20 重构：**不再复印进 todos，直接引用时间轴那份数据**——
   *  Rosie 抓到复印式同步只抄新增不抄删除：「按理说全模块化应该调用一个模块」。
   *  这一节的行=plan_items 本尊，增删改名天然同步，打卡/未完成走 plan_checks 同一条记录。 */
  const [studyAll, setStudyAll] = useState<PlanItem[]>([]);
  const [histNotes, setHistNotes] = useState<Record<string, string>>({}); // 各条目最近一天的笔记（历史已完成回看用，只读）
  // 读完没有。没读完之前列表是空的，不能当成「真的没有」去显示「待办清空啦」／「今天没有排学习任务」
  const [loaded, setLoaded] = useState(false); // 待办
  const [studyLoaded, setStudyLoaded] = useState(false); // 学习条目
  /** 有哪一样没读出来：页面上给一行小字，和「真的没有」分开 */
  const [loadFailed, setLoadFailed] = useState(false);
  const today = todayStr();

  useEffect(() => {
    setLoadFailed(false);
    const fail = () => setLoadFailed(true);
    listTodos()
      .then((ts) => {
        setTodos(ts);
        setLoaded(true);
      })
      .catch(fail);
    listNotes(today).then((m) => setNotes(Object.fromEntries(m))).catch(fail);
    listCheckStatus(today).then(setSkipMap).catch(fail);
    listItems()
      .then((its) => {
        setStudyAll(its.filter((i) => ["english", "ai", "cert"].includes(i.track)));
        setStudyLoaded(true);
      })
      .catch(fail);
    listLatestNotes().then(setHistNotes).catch(fail);
  }, [today]);

  /** 今天该做的学习条目 + 「接下来」（2026-09-20 Rosie：周一往周二写的项目要**立刻能在待办看见
   *  但不算今天**，到周二自动变成今天）：未来 6 天内最近一次出现的条目，只读预告、不给打卡 */
  const studyToday = studyAll.filter((i) => matchesDay(i, dayNumOf(today), today));
  const studyUpcoming = studyAll
    .filter((i) => !matchesDay(i, dayNumOf(today), today))
    .flatMap((i) => {
      for (let k = 1; k <= 6; k++) {
        const d = addDays(today, k);
        if (matchesDay(i, dayNumOf(d), d)) return [{ item: i, date: d }];
      }
      return [];
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  // 老复印件的影子（source='study' 或与今天学习条目同名的存量拷贝）不再显示，防止和引用行重复
  const studyTitles = new Set(studyToday.map((i) => i.title));
  const isStudyShadow = (t: Todo) => t.source === "study" || (!t.done && studyTitles.has(t.title));

  /** 学习行的三态直接写 plan_checks（和时间轴同一条记录） */
  async function setStudyState(item: PlanItem, next: CheckStatus | null) {
    setSkipMap((prev) => {
      const m = new Map(prev);
      if (next === null) m.delete(item.id);
      else m.set(item.id, next);
      return m;
    });
    await setCheckStatus(item.id, today, next);
  }

  function saveTodoNote(id: string, v: string) {
    setNotes((s) => ({ ...s, [id]: v }));
    setNote(id, today, v);
  }

  const patch = (id: string, p: Partial<Todo>) =>
    setTodos((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));

  const isToday = (t: Todo) => !!t.due_date && t.due_date <= today;
  const doneDate = (t: Todo) => localDateOf(t.done_at);
  // 学习类过期不顺延（isStaleStudyTodo）+ 老复印件影子不显示（学习行现在直接引用计划数据）
  const pending = todos.filter((t) => !t.done && !isStaleStudyTodo(t, today) && !isStudyShadow(t));
  // 放久了的（isStaleTodo）从「正在进行」里挪出去，收到列表上面那一行；筛选框的数和列表都只算 live
  const stale = pending.filter((t) => isStaleTodo(t, today));
  const live = pending.filter((t) => !isStaleTodo(t, today));
  const finished = todos.filter((t) => t.done);
  const finishedToday = finished.filter((t) => doneDate(t) === today); // 今天完成的：留在待办列表最下面
  const finishedHistory = finished.filter((t) => doneDate(t) !== today); // 今天以前完成的：收进历史已完成

  const match = (t: Todo) =>
    (!filterQ || t.quadrant === filterQ) && (!filterToday || isToday(t));
  const pendingShown = live.filter(match);
  const finishedTodayShown = finishedToday.filter(match);
  const finishedHistoryShown = finishedHistory.filter(match);

  async function handleCreate() {
    const title = newTitle.trim();
    if (!title) return;
    const maxOrder = Math.max(0, ...todos.map((t) => t.sort_order));
    const t = await createTodo(title, newQuadrant, newToToday ? today : null, maxOrder + 1);
    setTodos((ts) => [...ts, t]);
    setNewTitle("");
  }

  async function handleToggle(todo: Todo) {
    const done = !todo.done;
    patch(todo.id, { done: done ? 1 : 0, done_at: done ? new Date().toISOString() : null });
    await toggleTodo(todo.id, done);
  }

  async function handleDelete(id: string) {
    setTodos((ts) => ts.filter((t) => t.id !== id));
    await deleteTodo(id);
  }

  /** 点彩签换象限（重要程度经常是事后才想清楚的，原来只能删掉重建） */
  async function handleQuadrant(id: string, q: Quadrant) {
    patch(id, { quadrant: q });
    await setTodoQuadrant(id, q);
  }

  async function toggleToday(t: Todo) {
    const next = isToday(t) ? null : today;
    patch(t.id, { due_date: next });
    await setTodoDueDate(t.id, next);
  }

  async function setTodoSkip(t: Todo, skip: boolean) {
    setSkipMap((prev) => {
      const m = new Map(prev);
      if (skip) m.set(t.id, "skip");
      else m.delete(t.id);
      return m;
    });
    await setCheckStatus(t.id, today, skip ? "skip" : null);
  }

  async function handleDetail(id: string, v: string) {
    await updateTodoDetail(id, v);
    setTodos((s) => s.map((t) => (t.id === id ? { ...t, detail: v.trim() || null } : t)));
  }

  async function handleRename(id: string, title: string) {
    patch(id, { title });
    await updateTodoTitle(id, title);
  }

  /** 放久了的 →「还要做」：刷新 updated_at，立刻回到上面的列表 */
  async function handleKeep(id: string) {
    patch(id, { updated_at: new Date().toISOString() });
    await touchTodo(id);
  }

  /** 放久了的 →「改到某天」：到那天它自己出现在「今天」里（setTodoDueDate 顺带刷新 updated_at） */
  async function handleMove(id: string, date: string) {
    patch(id, { due_date: date, updated_at: new Date().toISOString() });
    await setTodoDueDate(id, date);
  }

  async function handleClearDone() {
    const n = todos.filter((t) => t.done).length;
    if (n === 0) return;
    // 一下收走全部已完成（含今天刚做完的），页面上没有撤销，所以先问一句
    if (!window.confirm(`把 ${n} 条已完成的待办从这一页清掉？周复盘里的记录不受影响。`)) return;
    setTodos((ts) => ts.filter((t) => !t.done));
    await clearDone();
  }

  const tiles = [
    {
      key: "all" as const,
      name: "全部",
      count: live.length,
      style: null,
      active: !filterQ && !filterToday,
      onClick: () => {
        setFilterQ(null);
        setFilterToday(false);
      },
    },
    ...QUADRANTS.map((q) => ({
      key: q.key as Quadrant | "today" | "all",
      name: q.name,
      count: live.filter((t) => t.quadrant === q.key).length,
      style: Q_STYLE[q.key],
      active: filterQ === q.key,
      onClick: () => {
        const next = filterQ === q.key ? null : q.key;
        setFilterQ(next);
        if (next) setNewQuadrant(next); // 联动：选了哪个象限框，添加默认就加到该象限
      },
    })),
    {
      key: "today" as const,
      name: "今天",
      count: live.filter(isToday).length,
      style: null,
      active: filterToday,
      onClick: () => {
        const nv = !filterToday;
        setFilterToday(nv);
        setNewToToday(nv); // 联动：选了「今天」框，添加默认勾今天
      },
    },
  ];

  return (
    <div className={PAGE}>
      {/* 本周复盘（横幅+按钮）2026-09-20 撤掉——Rosie：「后续需要复盘完成情况我直接找你复盘」。
          WeeklyReview.tsx 文件保留（想恢复把这两处加回来即可）。 */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* 待办：五个筛选框 + 统一列表 */}
        <section className={CARD}>
          {/* 双界面（2026-09-20 Rosie：跟日程右上的按钮一样切换）：主界面工作、副界面学习。
              学习界面=今天的计划条目本尊（引用不复印），tab 进 URL（铁律 3：#/todo/study） */}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className={CARD_TITLE}>待办</h2>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {tab === "study" ? "今天的学习任务（和日程/时间轴同一份数据，增删去那边）" : "点小框筛选，点「今天」标记当天要做"}
            </span>
            <div className="ml-auto flex overflow-hidden rounded-md border">
              {(
                [
                  ["work", "工作"],
                  ["study", `学习 ${studyToday.filter((i) => skipMap.get(i.id) === "done").length}/${studyToday.length}`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => navSub(k === "work" ? [] : [k])}
                  className={cn(
                    "px-4 py-1 text-sm transition-colors",
                    tab === k ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loadFailed && <p className="mb-3 text-sm text-muted-foreground">没读出来，刷新试试。</p>}

          {tab === "study" ? (
            <div className="space-y-2">
              {studyToday.map((i) => {
                const st = skipMap.get(i.id) ?? "pending";
                const note = notes[i.id] ?? "";
                return (
                  <div key={i.id} className="rounded-lg border border-[#C9DEF3] bg-[#F3F8FE]/60 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <DoneToggle
                        state={st}
                        canComplete={st === "done" || note.trim().length > 0}
                        disabledHint="先写「今天做了什么」才能标记完成（学习线的老规矩）"
                        onDone={() => setStudyState(i, "done")}
                        onSkip={() => setStudyState(i, "skip")}
                        onClear={() => setStudyState(i, null)}
                        size="sm"
                      />
                      {i.time_slot && (
                        <span className="shrink-0 rounded bg-[#E6F1FB] px-2 py-0.5 text-xs tabular-nums text-[#185FA5]">
                          {i.time_slot}
                        </span>
                      )}
                      <span className={cn("min-w-[8rem] flex-1 truncate text-[15px] font-medium", st === "done" && "line-through")}>
                        {i.title}
                      </span>
                      <span className="shrink-0 rounded-full bg-[#E6F1FB] px-2 py-0.5 text-[11px] text-[#185FA5]">学习</span>
                    </div>
                    <input
                      value={note}
                      onChange={(e) => saveTodoNote(i.id, e.target.value)}
                      placeholder="今天做了什么？如：刷完001（写了才能打勾）"
                      className="mt-2 h-8 w-full rounded-md border bg-background px-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/40"
                    />
                  </div>
                );
              })}
              {/* 没读完（或没读出来）时不说「今天没有排」——那是读完之后才下得了的结论 */}
              {studyToday.length === 0 && (studyLoaded || !loadFailed) && (
                <p className="py-6 text-sm text-muted-foreground">
                  {studyLoaded ? "今天没有排学习任务——去日程或时间轴加。" : "加载中…"}
                </p>
              )}
              {/* 接下来：提前写进日程的未来学习任务立刻可见，但不算今天；到那天自动升入上面 */}
              {studyUpcoming.length > 0 && (
                <div className="pt-3">
                  <div className="mb-2 flex items-baseline gap-2">
                    <span className="text-sm font-medium text-muted-foreground">接下来</span>
                    <span className="text-xs text-muted-foreground/70">还没到日子，到那天自动进上面的今天列表</span>
                  </div>
                  <div className="space-y-1.5">
                    {studyUpcoming.map(({ item: i, date }) => (
                      <div key={`${i.id}-${date}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-dashed border-[#C9DEF3] px-4 py-2 text-muted-foreground">
                        <span className="shrink-0 rounded-full bg-[#F0F6FD] px-2 py-0.5 text-[11px] tabular-nums text-[#185FA5]">
                          {["周一", "周二", "周三", "周四", "周五", "周六", "周日"][dayNumOf(date) - 1]} {date.slice(5).replace("-", "/")}
                        </span>
                        {i.time_slot && <span className="shrink-0 text-xs tabular-nums">{i.time_slot}</span>}
                        <span className="min-w-[8rem] flex-1 truncate text-[14px]">{i.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
          {/* 五个筛选框 */}
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-6">
            {tiles.map((tile) => (
              <button
                key={tile.key}
                onClick={tile.onClick}
                className={cn(
                  "flex flex-col gap-1 rounded-lg px-3 py-2 text-left transition-all",
                  tile.style ? tile.style.bg : "border bg-card",
                  tile.active ? "ring-2 ring-ring" : "hover:opacity-80",
                )}
              >
                <span
                  className={cn(
                    "text-xs font-medium",
                    tile.style ? tile.style.text : "text-muted-foreground",
                  )}
                >
                  {tile.name}
                </span>
                <span
                  className={cn(
                    "text-xl font-semibold",
                    tile.style ? tile.style.text : "text-foreground",
                  )}
                >
                  {tile.count}
                </span>
              </button>
            ))}
          </div>

          {/* 添加一条 */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
              placeholder="要做什么？15 字以内概括，回车添加（细节加进条目第二行）"
              className="min-w-40 flex-1"
            />
            <Select value={newQuadrant} onValueChange={(v) => setNewQuadrant(v as Quadrant)}>
              <SelectTrigger className="w-32">
                <SelectValue>
                  {(v) => QUADRANTS.find((q) => q.key === v)?.name ?? "选择象限"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {QUADRANTS.map((q) => (
                  <SelectItem key={q.key} value={q.key}>
                    <span className={cn("mr-1 inline-block size-2 rounded-full", Q_STYLE[q.key].dot)} />
                    {q.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground">
              <Checkbox checked={newToToday} onCheckedChange={(v) => setNewToToday(!!v)} />
              今天
            </label>
            <Button onClick={handleCreate}>
              <Plus className="size-4" /> 添加
            </Button>
          </div>

          {/* 放久了的：收成一行，不占上面的数、也不进下面的列表；点开逐条发落 */}
          {stale.length > 0 && (
            <div className="mb-4 rounded-lg border border-dashed bg-muted/40 px-3 py-2.5">
              <Collapse title={`放了 ${STALE_TODO_DAYS} 天以上`} count={stale.length} hint="先收在这儿，不算进上面的数。点开逐条定：还要做／改到某天／不做了">
                <div className="space-y-1.5">
                  {stale.map((t) => (
                    <StaleRow
                      key={t.id}
                      todo={t}
                      today={today}
                      onKeep={() => handleKeep(t.id)}
                      onMove={(d) => handleMove(t.id, d)}
                      onDrop={() => handleDelete(t.id)}
                    />
                  ))}
                </div>
              </Collapse>
            </div>
          )}

          {/* 列表 */}
          <div className="space-y-2">
            {pendingShown.map((t) => {
              const today_ = isToday(t);
              // 排在将来某天的（日程页双击那天加的工作）：钮上写日期，不然在这页看不出它被排到了哪天
              const later = !!t.due_date && t.due_date > today ? t.due_date.slice(5).replace("-", "/") : "";
              return (
                <div key={t.id} className="group rounded-lg border px-4 py-3.5 hover:bg-accent/40">
                  {/* ⚠️ 必须能折 + 标题要有宽度下限：这一行里 DoneToggle、「今天」、象限签、垃圾桶
                      全是 shrink-0，加起来超过 360px 手机的可用宽度，而标题写的是 `min-w-0 flex-1`
                      ——`min-w-0` 的意思就是「允许缩到 0」，于是**标题整条被挤没了**，
                      卡片上只剩按钮和第二行的说明文字（2026-10-27 实机截图抓到）。
                      ⚠️ 触屏上垃圾桶是常驻的（见 index.css 触屏适配），比桌面还多占 20px，更容易触发。 */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <DoneToggle
                      state={t.done ? "done" : (skipMap.get(t.id) ?? "pending")}
                      onDone={() => {
                        if (skipMap.get(t.id) === "skip") void setTodoSkip(t, false);
                        handleToggle(t);
                      }}
                      onSkip={() => setTodoSkip(t, true)}
                      onClear={() => (t.done ? handleToggle(t) : void setTodoSkip(t, false))}
                      size="sm"
                    />
                    <EditableText
                      value={t.title}
                      onSave={(v) => handleRename(t.id, v)}
                      className="min-w-[8rem] flex-1 truncate text-[15px] font-medium"
                      inputClassName="flex-1 text-[15px]"
                    />
                    <button
                      onClick={() => toggleToday(t)}
                      title={today_ ? "移出今天" : later ? `排在 ${later}，点一下改成今天做` : "标记今天做"}
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums transition-colors",
                        today_
                          ? "bg-blue-50 text-blue-700"
                          : later
                            ? "border text-muted-foreground"
                            : "border border-dashed text-muted-foreground opacity-60 hover:opacity-100",
                      )}
                    >
                      {later || "今天"}
                    </button>
                    <QuadrantTag q={t.quadrant} onChange={(nq) => handleQuadrant(t.id, nq)} />
                    <button
                      className="invisible shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
                      title="删除"
                      onClick={() => handleDelete(t.id)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  {/* G1 层级卡（2026-09-19）第二行小字：要做什么怎么做。没写时是浅色提示，点击即输入。
                      ⚠️ 占位语别出现「非必填/选填」字样（Rosie 点名） */}
                  <EditableText
                    value={t.detail ?? ""}
                    onSave={(v) => handleDetail(t.id, v)}
                    allowEmpty
                    placeholder="补充要点：做什么、怎么做…"
                    className="mt-1 block truncate pl-1 text-xs leading-relaxed text-muted-foreground"
                    inputClassName="mt-1 w-full text-xs"
                  />
                  <input
                    value={notes[t.id] ?? ""}
                    onChange={(e) => saveTodoNote(t.id, e.target.value)}
                    placeholder="实际做了什么"
                    className="mt-2 h-8 w-full rounded-md border bg-background px-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/40"
                  />
                </div>
              );
            })}
            {/* 今天完成的：留在列表最下面（超过今天的才进历史已完成） */}
            {finishedTodayShown.map((t) => (
              <FinishedRow
                key={t.id}
                todo={t}
                note={notes[t.id] ?? ""}
                onClear={() => handleToggle(t)}
                onDelete={() => handleDelete(t.id)}
              />
            ))}
          </div>

          {/* 没读完（或没读出来）时不说「清空啦」——读失败那一行在卡片顶上，这里不再重复 */}
          {pendingShown.length === 0 && finishedTodayShown.length === 0 && (loaded || !loadFailed) && (
            <p className="py-6 text-sm text-muted-foreground">
              {!loaded
                ? "加载中…"
                : filterQ || filterToday
                  ? "这个筛选下没有待办。"
                  : stale.length > 0
                    ? "眼下没有正在做的。上面收着的那几条有空分一下。"
                    : "待办清空啦，想到什么先记进来。"}
            </p>
          )}

          {/* 历史已完成：只收「今天以前」完成的，默认收起，标完成日期 + 保留「做了什么」 */}
          {finishedHistoryShown.length > 0 && (
            <div className="mt-4">
              <Collapse
                title="历史已完成"
                count={finishedHistoryShown.length}
                right={
                  <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={handleClearDone}>
                    清除已完成
                  </Button>
                }
              >
                <div className="space-y-1.5">
                  {finishedHistoryShown.map((t) => (
                    <FinishedRow
                      key={t.id}
                      todo={t}
                      note={notes[t.id] ?? histNotes[t.id] ?? ""}
                      dateLabel={localDateOf(t.done_at) || undefined}
                      onClear={() => handleToggle(t)}
                      onDelete={() => handleDelete(t.id)}
                    />
                  ))}
                </div>
              </Collapse>
            </div>
          )}
            </>
          )}
        </section>

        {/* 打卡（窄） */}
        <section className={CARD}>
          <HabitPanel compact weekly />
        </section>
      </div>
    </div>
  );
}

const todoModule: AppModule = {
  manifest: {
    id: "todo",
    name: "待办",
    icon: ListTodo,
    description: "四象限待办 + 例行打卡",
    defaultSize: { w: 2, h: 1 },
  },
  Card,
  Page,
};

export default todoModule;
