import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { addDays, formatDateCn, todayStr } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createItem,
  editItemFrom,
  isEnded,
  moveMarksTo,
  retireOrDeleteItem,
  spanFrom,
  updateItemSlot,
  withDateExcluded,
  type PlanItem,
  type Track,
} from "../study-plan/data";
import { createTodoIfMissing } from "../todo/data";

/**
 * 日程页的条目编辑区（2026-09-19，Rosie：「模块里允许自行填写内容，默认是你先行填进去的，
 * 但允许我做更改」）。周历里**双击**任意块 ⇒ 块里的计划条目在这里逐条改；
 * 键位（她定的）：**Enter＝保存，Ctrl+Enter＝在标题里换行**（换行会显示成块内的另一行）；
 * **删除＝条目框右上角的垃圾桶**，点第一下变红、再点确认。底部常驻「加一条」。
 * 写的都是 plan_items ⇒ 时间轴和云同步自动跟着变。
 *
 * ⚠️ 所有含输入框的组件都在顶层、草稿自持（study-plan 的失焦教训）；ItemRow 用 item.id 做 key，
 * 切换选中块时草稿自动重建。
 */

const DAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const ALL_DAYS = ["1", "2", "3", "4", "5", "6", "7"];
/** 条目实际覆盖哪几个周几（'*' 展开成 1-7；'!日期' 排除后缀不参与） */
function daysOf(item: PlanItem): string[] {
  const pat = item.days.split("!")[0];
  return pat === "*" ? ALL_DAYS : pat.split(",");
}

/** 从 days 里摘掉一个周几，保留 '!日期' 排除后缀 */
function daysWithoutWeekday(item: PlanItem, day: number): string {
  const exc = item.days.split("!")[1];
  const rest = daysOf(item).filter((x) => x !== String(day)).join(",");
  return exc ? `${rest}!${exc}` : rest;
}

/** 「加一条」的类型（2026-09-19 Rosie 定的同步规则）：
 *  · 工作 ⇒ 只建**待办**（重要紧急），它会出现在那天的「工作」块里——工作任务本来就归待办管。
 *    哪天＝双击的那一列如果是将来某天就是那天，否则（＋ 按钮进来、双击今天或已经过去的天）是今天；
 *  · AI/英语（＝学习）⇒ 只建计划条目。待办页的「学习」直接读这份数据，**不再另建待办**
 *    （2026-09-20 之前是复印一条今天·重要紧急的待办，见下面 `syncTodoIfStudy` 的注释）；
 *  · 其余 ⇒ 只建计划条目。
 *  多行输入＝**一行一个事件**（Ctrl+Enter 换行），保存时逐行各成一条。 */
const ADD_CHOICES: { key: Track | "work"; name: string }[] = [
  { key: "work", name: "工作→待办" },
  { key: "ai", name: "AI 学习" },
  { key: "english", name: "英语" },
  { key: "sport", name: "运动" },
  { key: "wellness", name: "养生" },
  { key: "reading", name: "阅读" },
  { key: "frame", name: "作息骨架" },
];

/** 学习类不再复印进待办（2026-09-20 重构）：待办页的「今日学习」直接引用 plan_items——
 *  复印式同步只抄新增不抄删除，被 Rosie 抓个正着（「按理说全模块化应该调用一个模块」）。
 *  留这个空壳是为了调用点零改动；工作→待办仍是真待办（那本来就归待办管）。 */
async function syncTodoIfStudy(_track: Track, _line: string): Promise<void> {
  /* 引用模式下无事可做 */
}

function ItemRow({
  item,
  day,
  weekStart,
  onChanged,
}: {
  item: PlanItem;
  day: number | null;
  /** 周历当前画的那一周的周一：「仅这一天」指的是**她看着的那一周**里的那天，不一定是本周 */
  weekStart: string;
  /** swap＝这次保存把 [旧 id] 换成了 [新 id]（历史条目拆行）。页面要把选中的 id 跟着换掉，
   *  否则编辑区还指着旧行：字是新的、对照的是旧的，「保存」一直亮着。
   *  新 id 给 null＝这一条从选中里拿掉（删掉了某个周几之后，没有哪一行还管着它）。 */
  onChanged: (swap?: [string, string | null]) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [slot, setSlot] = useState(item.time_slot ?? "");
  const [days, setDays] = useState(item.days);
  const [confirmDel, setConfirmDel] = useState(false);
  /** 单日模式再分两档（2026-09-20 Rosie 要「真正的单次调整」）：
   *  once=false ⇒ 改「以后每个周X」（把这个周几拆成独立重复条目）；
   *  once=true  ⇒ 只改「这一个日期」（原条目那天排除 + 生成 @日期 的单次条目，过了自动回归）。 */
  const [once, setOnce] = useState(false);
  const dirty = title !== item.title || slot !== (item.time_slot ?? "") || days !== item.days;
  const isOnceItem = item.days.startsWith("@"); // 本身就是单次条目：普通改/删即可
  const dayDate = day !== null ? addDays(weekStart, day - 1) : null;
  const dayMode = day !== null && dayDate !== null && !isOnceItem;
  // 「以后每个周X」需要拆分的前提：条目覆盖多个周几
  const multi = dayMode && daysOf(item).length > 1 && daysOf(item).includes(String(day));
  /** 这一行已经被后来的安排替换掉了（本周已过的那几列里的旧块）：只有「仅这一天」还改得了它 */
  const ended = isEnded(item, todayStr());

  const save = async () => {
    // 连按两次 Enter 不能存两遍（原来第二遍会对着已封存的旧行再插一条重复的）
    if (saving) return;
    // 一行一个事件：第一行落在原条目上，后面每行各成一条新条目（同时段同类型）
    const lines = title.split("\n").map((s) => s.trim()).filter(Boolean);
    if (lines.length === 0) return;
    if (ended && !(dayMode && once)) return;
    const [first, ...rest] = lines;
    const today = todayStr();
    const newDays = dayMode ? (once ? `@${dayDate}` : String(day)) : days.trim() || "*";
    /** 单次条目只活那一天（原来 valid_from 一律是今天，回头改本周已过的某一天，那格就整个消失了） */
    const span = dayMode && once ? { valid_from: dayDate, valid_to: dayDate } : spanFrom(item, today);
    let swap: [string, string | null] | undefined;
    /** 拆出去的那一条照抄原条目的说明、链接和经期规则 */
    const copy = {
      track: item.track,
      days: newDays,
      time_slot: slot.trim() || null,
      title: first,
      url: item.url,
      detail: item.detail,
      period_action: item.period_action,
      period_title: item.period_title,
      period_detail: item.period_detail,
      ...span,
    };
    setSaving(true);
    try {
      if (dayMode && once) {
        // 单次修改：原条目这个日期跳过（只影响那一个日期，历史安全），这天的内容单独成 @日期 条目
        await updateItemSlot(item.id, item.time_slot ?? "", withDateExcluded(item.days, dayDate!));
        const made = await createItem(copy, item.sort_order);
        await moveMarksTo(item.id, made, dayDate!);
        // ⚠️ 选中换到**新建的那条**：不换的话编辑区还是原条目（它只多了个 !日期），
        // 「保存」一直亮着，她再按一次就多出一条一样的
        swap = [item.id, made.id];
      } else if (multi) {
        // 只改这个周几（今天起以后每周都变）：原条目今天起去掉这个周几（历史封存），它单独成条
        await editItemFrom(item, { days: daysWithoutWeekday(item, day!) }, today);
        const made = await createItem(copy, item.sort_order);
        await moveMarksTo(item.id, made, today);
        // ⚠️ 换到新建的这条，不是 editItemFrom 返回的那条——那条管的是剩下的几天，
        // 编辑区留在它上面的话，她接着改、接着删，动的就是别的周几
        swap = [item.id, made.id];
      } else if (first !== item.title || slot !== (item.time_slot ?? "") || days !== item.days) {
        // 整条编辑＝只改今天及以后（她的铁律：过去的学习痕迹不动）——历史条目自动封存+另起新行
        const nid = await editItemFrom(item, { title: first, time_slot: slot.trim() || null, days: days.trim() || "*" }, today);
        if (nid !== item.id) swap = [item.id, nid];
      }
      for (const ln of rest) {
        await createItem(
          { track: item.track, days: dayMode ? newDays : days.trim() || "*", time_slot: slot.trim() || null, title: ln, ...span },
          item.sort_order,
        );
        await syncTodoIfStudy(item.track, ln);
      }
    } finally {
      setSaving(false);
    }
    onChanged(swap);
  };
  const del = async () => {
    if (!confirmDel) {
      setConfirmDel(true);
      return;
    }
    if (dayMode && once) {
      // 单次删除＝只是这一天跳过，条目本身和以后的同一周几都不动
      await updateItemSlot(item.id, item.time_slot ?? "", withDateExcluded(item.days, dayDate!));
    } else if (ended) {
      // 已经结束的旧行：没有「以后」可删。要去掉某一天的，用「仅这一天」
      setConfirmDel(false);
      return;
    } else if (multi) {
      // 只删这个周几＝今天起摘掉（历史封存），其他天不动
      await editItemFrom(item, { days: daysWithoutWeekday(item, day!) }, todayStr());
      // 这个周几已经没有条目了：从选中里拿掉。别换到「剩下几天」的那一行上——
      // 再点一次垃圾桶删掉的就是别的周几
      onChanged([item.id, null]);
      return;
    } else {
      // 整条删除＝只删今天及以后：历史条目封存（过去照常显示），今天才建的才真删
      await retireOrDeleteItem(item, todayStr());
    }
    onChanged();
  };

  return (
    <div className="relative rounded-xl border border-border/70 p-3 pr-10">
      <button
        onClick={del}
        onBlur={() => setConfirmDel(false)}
        title={
          confirmDel
            ? "再点一次确认删除"
            : dayMode
              ? once
                ? `只跳过 ${dayDate} 这一天，以后照常`
                : `删掉以后每个${DAY_NAMES[(day ?? 1) - 1]}的这条`
              : "删除这条"
        }
        className={cn(
          "absolute right-2 top-2 rounded-md p-1.5 transition-colors",
          confirmDel ? "bg-destructive/15 text-destructive" : "text-muted-foreground hover:text-destructive",
        )}
      >
        <Trash2 className="size-4" />
      </button>
      <div className="space-y-2">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            // Enter 保存 / Ctrl+Enter 换行（textarea 默认行为是反的，这里对调；换行走 state 不直改 DOM）
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (e.ctrlKey) {
              const el = e.currentTarget;
              const s = el.selectionStart;
              setTitle(title.slice(0, s) + "\n" + title.slice(el.selectionEnd));
              requestAnimationFrame(() => {
                el.selectionStart = el.selectionEnd = s + 1;
              });
            } else {
              void save();
            }
          }}
          rows={Math.max(1, title.split("\n").length)}
          className="min-h-0 resize-none text-[15px]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={slot}
            onChange={(e) => setSlot(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            placeholder="06:10–06:30（留空＝无固定钟点）"
            className="w-60"
          />
          {dayMode ? (
            // 单日模式两档（她要的「真正的单次调整」）：默认改以后每个周X，切「仅这一天」＝过后自动回归
            <span className="flex gap-1.5">
              <button
                onClick={() => setOnce(false)}
                className={cn(
                  "rounded-full px-3 py-1 text-[13px]",
                  !once ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
                )}
              >
                以后每个{DAY_NAMES[(day ?? 1) - 1]}
              </button>
              <button
                onClick={() => setOnce(true)}
                className={cn(
                  "rounded-full px-3 py-1 text-[13px]",
                  once ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
                )}
              >
                仅 {dayDate?.slice(5).replace("-", "/")} 这一天
              </button>
            </span>
          ) : (
            <Input
              value={days}
              onChange={(e) => setDays(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              placeholder="* 或 1,3,5"
              title="哪几天：* ＝每天；1,3,5 ＝周一三五；@2026-09-24 ＝仅那一天；规则后挂 !2026-09-24 ＝那天跳过"
              className="w-28"
            />
          )}
          {dirty && !(ended && !(dayMode && once)) && (
            <Button size="sm" disabled={!title.trim() || saving} onClick={save}>
              保存
            </Button>
          )}
        </div>
        {ended && (
          <p className="text-xs text-muted-foreground">
            这一条已经换成新的安排了，这里是它以前的样子。
            {dayMode ? "只想改这一天，选「仅这一天」；" : ""}要改以后的，点「下一周」里现在的那一条。
          </p>
        )}
      </div>
    </div>
  );
}

function AddForm({
  onChanged,
  initSlot = "",
  initDays = "*",
  initDate,
}: {
  onChanged: () => void;
  /** 双击周历空白处唤醒时的预填：那一天 + 按点击位置猜的时间段 */
  initSlot?: string;
  initDays?: string;
  /** 双击的那一列的日期（＋ 按钮进来时没有） */
  initDate?: string;
}) {
  // 「工作→待办」落在哪天（2026-12-24 修）：原来一律今天——在周五那列、或下一周某天双击加一条工作，
  // 它出现在今天，她看着的那一列里找不到。已经过去的天不往回建（那天没做就是没做），仍算今天。
  const today = todayStr();
  const workDate = initDate && initDate > today ? initDate : today;
  const [track, setTrack] = useState<Track | "work">("ai");
  const [title, setTitle] = useState("");
  const [slot, setSlot] = useState(initSlot);
  const [days, setDays] = useState(initDays);

  const add = async () => {
    const lines = title.split("\n").map((s) => s.trim()).filter(Boolean);
    if (lines.length === 0) return;
    for (const ln of lines) {
      if (track === "work") {
        // 工作＝只进待办（重要紧急）；它会出现在 workDate 那天的「工作」块里
        await createTodoIfMissing(ln, "iu", workDate, 500);
      } else {
        await createItem({ track, days: days.trim() || "*", time_slot: slot.trim() || null, title: ln }, 500);
        await syncTodoIfStudy(track, ln);
      }
    }
    setTitle("");
    setSlot("");
    onChanged();
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {ADD_CHOICES.map((t) => (
          <button
            key={t.key}
            onClick={() => setTrack(t.key)}
            className={cn(
              "rounded-full px-3 py-1 text-[13px]",
              track === t.key ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
            )}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (e.ctrlKey) {
              const el = e.currentTarget;
              const s = el.selectionStart;
              setTitle(title.slice(0, s) + "\n" + title.slice(el.selectionEnd));
              requestAnimationFrame(() => {
                el.selectionStart = el.selectionEnd = s + 1;
              });
            } else {
              void add();
            }
          }}
          rows={Math.max(1, title.split("\n").length)}
          placeholder="要做的事（Enter 添加 · Ctrl+Enter 换行，一行一个事件）"
          className="min-h-0 min-w-40 flex-1 resize-none text-[15px]"
        />
        {track !== "work" && (
          <>
            <Input value={slot} onChange={(e) => setSlot(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="19:00–19:45（可留空）" className="w-60" />
            <Input value={days} onChange={(e) => setDays(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="* 或 1,3,5" className="w-28" />
          </>
        )}
        {track === "work" && (
          <span className="self-center text-[13px] text-muted-foreground">
            进{workDate === today ? "今天" : ` ${formatDateCn(workDate)} `}的待办
          </span>
        )}
        <Button size="sm" disabled={!title.trim()} onClick={add}>
          添加
        </Button>
      </div>
    </div>
  );
}

/** 版块内的 ＋（2026-09-20 Rosie 圈的那个位置）：往当前选中的版块里加项目。
 *  类型/星期/默认时间都继承版块（拿第一条当模板）；时间选填——不填就用版块时间，
 *  同时段的多个项目按写入先后排（sort_order 用秒级时间戳，天然递增）。 */
function BlockAdd({ template, onChanged }: { template: PlanItem; onChanged: () => void }) {
  const [title, setTitle] = useState("");
  const [slot, setSlot] = useState("");
  // 这一块已经换成新的安排了（本周已过的那几列）：不往里加——加进去的会按旧时段从今天起一直排下去
  if (isEnded(template, todayStr())) return null;
  const add = async () => {
    const lines = title.split("\n").map((s) => s.trim()).filter(Boolean);
    if (lines.length === 0) return;
    const base = Math.floor(Date.now() / 1000);
    for (let i = 0; i < lines.length; i++) {
      await createItem(
        {
          track: template.track,
          days: template.days.split("!")[0] || "*",
          time_slot: slot.trim() || template.time_slot,
          title: lines[i],
          // 跟着这一块的生效区间走：加在分档条目的块里，不该活到下一档去
          ...spanFrom(template, todayStr()),
        },
        base + i,
      );
      await syncTodoIfStudy(template.track, lines[i]);
    }
    setTitle("");
    setSlot("");
    onChanged();
  };
  return (
    <div className="flex flex-wrap items-start gap-2 rounded-xl border border-dashed border-border/70 p-3">
      <Plus className="mt-2.5 size-4 shrink-0 text-muted-foreground" />
      <Textarea
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (e.ctrlKey) {
            const el = e.currentTarget;
            const s = el.selectionStart;
            setTitle(title.slice(0, s) + "\n" + title.slice(el.selectionEnd));
            requestAnimationFrame(() => {
              el.selectionStart = el.selectionEnd = s + 1;
            });
          } else {
            void add();
          }
        }}
        rows={Math.max(1, title.split("\n").length)}
        placeholder="往这个版块加项目（Enter 添加 · Ctrl+Enter 换行，一行一个）"
        className="min-h-0 min-w-40 flex-1 resize-none text-[15px]"
      />
      <Input
        value={slot}
        onChange={(e) => setSlot(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        placeholder={`时间选填（默认 ${template.time_slot ?? "无"}）`}
        className="w-60"
      />
      <Button size="sm" disabled={!title.trim()} onClick={add}>
        添加
      </Button>
    </div>
  );
}

/** 块编辑面板（2026-09-20 重排：点固定区块才唤醒，只管改和删；「加一条」搬去了顶部 AddPanel）。
 *  没选块时返回 null——页面平时干干净净。 */
export function EditorPanel({
  selected,
  day,
  weekStart,
  onChanged,
  onClose,
}: {
  selected: PlanItem[] | null;
  /** 周历当前画的那一周的周一（本周或下一周），单日模式用它算「仅这一天」是哪天 */
  weekStart: string;
  /** null＝编辑整条（一周同款一起变）；1..7＝只改那一天（拆分模式） */
  day: number | null;
  onChanged: (swap?: [string, string | null]) => void;
  onClose: () => void;
}) {
  if (!selected || selected.length === 0) return null;
  return (
    <div className="mt-4 space-y-3 rounded-2xl bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">
          {day !== null
            ? `只改${DAY_NAMES[day - 1]}（行内可选：以后每个${DAY_NAMES[day - 1]} / 仅这一个日期）`
            : "编辑整条（一周同款一起变）"}
          {" · Enter 逐项保存（面板不关，可接着改下一项）· Ctrl+Enter 换行 · 垃圾桶删除点两次 · 全改完点右上 ✕ 收起"}
        </span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground" title="收起">
          <X className="size-4" />
        </button>
      </div>
      {selected.map((it) => (
        <ItemRow key={`${it.id}-${day ?? "all"}`} item={it} day={day} weekStart={weekStart} onChanged={onChanged} />
      ))}
      <BlockAdd template={selected[0]} onChanged={onChanged} />
    </div>
  );
}

/** 顶部「添加新日程」面板（2026-09-20 Rosie：加一条默认藏起来，＋ 按钮或双击周历空白处唤醒） */
export function AddPanel({
  initSlot,
  initDays,
  initDate,
  onChanged,
  onClose,
}: {
  initSlot?: string;
  initDays?: string;
  initDate?: string;
  onChanged: () => void;
  onClose: () => void;
}) {
  return (
    <div className="mb-4 space-y-3 rounded-2xl bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">添加新日程（选类型；一行一个事件，Ctrl+Enter 换行）</span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground" title="收起">
          <X className="size-4" />
        </button>
      </div>
      <AddForm onChanged={onChanged} initSlot={initSlot} initDays={initDays} initDate={initDate} />
      <p className="text-[13px] text-muted-foreground">
        这里写的直接进时间轴那份数据，云端自动同步；「工作→待办」进待办（双击的是将来某一天就排在那天，否则是今天）；AI/英语的条目排在哪天，
        那天就出现在待办页的「学习」里（是同一条，不另建待办，在那边打勾这里也跟着 ✓）。星期写法：* ＝每天，1,3,5 ＝周一三五。
      </p>
    </div>
  );
}
