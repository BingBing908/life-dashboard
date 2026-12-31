/** 饮食页的小组件：体重、一餐、日期行、已记的一条、补剂格、饮品月历。 */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CARD, CARD_TITLE, SUBCARD } from "@/lib/ui";
import { toDateStr, todayStr } from "@/lib/dates";
import { type Drink, type DrinkSubtype, type MealKey, type Snack } from "./data";

/**
 * 体重两格：**前晚睡前** + **今晨空腹**（2026-07-29 Rosie 要求，放在补剂上面）。
 *
 * 这两个数配成一对是有讲究的：它们之间的差＝**一夜之间的变化**，
 * 主要是排水和排空，比「今天 vs 昨天同一时刻」更能看出前一天吃咸没吃咸。
 * ⚠️ 存的还是同一个体重库（`app_settings` 的 `weight:<date>:am|pm`），
 * 所以跟总览、跟小表格三餐周表是同一份数据——「前晚睡前」写的是**昨天的 pm**，
 * 今晚在总览填的睡前，明天就变成这里的「前晚」。别再另存一份。
 */
export function WeightPair({
  lastNight,
  thisMorning,
  onSave,
}: {
  lastNight: string;
  thisMorning: string;
  onSave: (which: "lastPm" | "todayAm", v: string) => void;
}) {
  const [pm, setPm] = useState(lastNight);
  const [am, setAm] = useState(thisMorning);
  // 外部数据（云同步拉到的）变了要跟上
  useEffect(() => setPm(lastNight), [lastNight]);
  useEffect(() => setAm(thisMorning), [thisMorning]);

  const a = Number(am);
  const p = Number(pm);
  const delta = am !== "" && pm !== "" && isFinite(a) && isFinite(p) ? a - p : null;

  return (
    <div className={CARD}>
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className={CARD_TITLE}>体重</h2>
        {delta !== null && (
          <span className="text-sm text-muted-foreground">
            一夜{delta <= 0 ? "掉了 " : "涨了 "}
            <b className={delta <= 0 ? "text-emerald-600" : "text-amber-600"}>
              {Math.abs(delta).toFixed(1)}kg
            </b>
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-1 items-center gap-2 text-sm">
          <span className="shrink-0 text-muted-foreground">前晚睡前</span>
          <Input
            type="number"
            step="0.1"
            value={pm}
            onChange={(e) => setPm(e.target.value)}
            onBlur={(e) => onSave("lastPm", e.target.value)}
            placeholder="kg"
            className="w-20"
          />
        </label>
        <label className="flex flex-1 items-center gap-2 text-sm">
          <span className="shrink-0 text-muted-foreground">今晨空腹</span>
          <Input
            type="number"
            step="0.1"
            value={am}
            onChange={(e) => setAm(e.target.value)}
            onBlur={(e) => onSave("todayAm", e.target.value)}
            placeholder="kg"
            className="w-20"
          />
        </label>
      </div>
    </div>
  );
}

/**
 * 一餐（推荐 + 填写 + 确认提交）。
 *
 * ⚠️⚠️ **不再实时保存，改成显式「确认提交」**（2026-07-29 Rosie：「给三餐框里都加个
 * 确认提交按钮，提交后内容有修改需要再次点击确认提交，现在实时同步有概率搞错掉」）。
 * 原来是 `onBlur` 自动存：焦点一离开就写库，写的可能是打了一半的内容；
 * 又因为云同步是"最后写入胜出"，半截内容有机会盖掉别处的好数据。
 * 现在草稿只在本地，**点了才写库**。
 *
 * 「有修改就要再点一次」＝ `dirty`（草稿 ≠ 已存值）自然推导出来的，不用另存标记位：
 * 提交成功后父组件把 saved 更新成新值 → dirty 自动变 false → 按钮回到「已保存」。
 *
 * ⚠️ 组件必须定义在**模块顶层**：嵌在 Page 函数体里的话，父组件每次 setState
 * 都会给它新的函数身份 → React 卸载重挂载 → 输入框失焦（"只能打一个字"，踩过）。
 *
 * ⚠️ 草稿用 `useState(saved.*)` 只做初值，**刻意不用 effect 跟 props 同步**：
 * 那样云同步一拉到新数据就会把她正在打的字冲掉。saved 变了而 dirty 还是 true，
 * 说明她有未提交的改动，保留草稿才是对的。
 *
 * ⚠️⚠️ **正因为不跟 props 同步，调用方必须等 `meals` 读完库了才渲染这个组件**
 * （`mealsLoaded` 门控 + `key={today}`）。2026-07-29 上线当天就踩了：父级 `meals`
 * 初值是空串、`getMeals` 是异步的，组件先挂载 ⇒ 草稿定格成空 ⇒ 库里明明有
 * 「一个鸡蛋 50」，界面却是空框 + 亮着的「确认提交」，**一点就把记录清空**。
 * 只加 effect 同步治得了这个、但会带回"打字被冲掉"，所以用门控。
 */
export function MealRow({
  meal,
  saved,
  onSubmit,
}: {
  meal: { key: MealKey; label: string; cook: string; takeout: string };
  saved: { content: string; calories: string };
  onSubmit: (content: string, calories: string) => void;
}) {
  const [content, setContent] = useState(saved.content);
  const [cal, setCal] = useState(saved.calories);
  const dirty = content !== saved.content || cal !== saved.calories;
  const empty = content.trim() === "" && cal.trim() === "";

  /** ⚠️ 提交时把草稿也归一成 trim 后的值——否则父级存的是 trim 过的、
   *  草稿还带着末尾空格，dirty 会永远是 true、按钮一直停在「确认提交」 */
  function submit() {
    const c = content.trim();
    setContent(c);
    onSubmit(c, cal);
  }

  return (
    // flex-1：这一栏多出来的高度分给三餐（2026-07-29 Rosie 要求），而且是分给
    // **填写框本身**（下面 textarea 也 flex-1），不是让框空一块——踩过那个坑
    <div className={cn("flex flex-1 flex-col", SUBCARD)}>
      <p className="font-medium">{meal.label}</p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        <span className="mr-1">🍳 自己做</span>
        {meal.cook}
      </p>
      <p className="text-sm text-muted-foreground">
        <span className="mr-1">🥡 外卖</span>
        {meal.takeout}
      </p>
      {/* 填写行：输入框 + kcal + 按钮**挤在同一行**（2026-07-29 Rosie：「缩短一点呀，
          这样的话本周复盘又在这一页放不下了」）——上一版按钮单独占一行，
          三餐加起来多出约 120px，把本周复盘顶出了首屏。
          textarea 靠 items-stretch（flex 默认）撑满行高、右侧那两个 items-end 贴底。 */}
      {/* ⚠️ 窄屏折成两行（2026-10-27 实测）：输入框最小 128px ＋ 热量框 80 ＋ 提交按钮 ≈ 310px，
          而 360px 手机上这一格只有 270px 可用 ⇒ 溢出 14px、「确认提交」被切掉点不全。
          给控件组 `w-full` 让它在 flex-wrap 下**独占第二行**，宽屏仍是一行（sm:flex-nowrap）。 */}
      <div className="mt-2 flex flex-1 flex-wrap gap-2 sm:flex-nowrap">
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={(e) => {
            // Enter 直接提交（Shift+Enter 换行）——填一行小字还要挪去点按钮太累
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (dirty) submit();
            }
          }}
          placeholder="我今天这一餐吃了……（回车提交）"
          className="min-h-9 min-w-32 flex-1 resize-none rounded-md border bg-card px-3 py-1.5 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40"
        />
        <div className="flex w-full shrink-0 items-end justify-end gap-2 sm:w-auto sm:justify-start">
          <Input
            type="number"
            value={cal}
            onChange={(e) => setCal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && dirty) submit();
            }}
            placeholder="kcal"
            className="w-20 bg-card"
          />
          <Button
            size="sm"
            variant={dirty ? "default" : "outline"}
            disabled={!dirty}
            onClick={submit}
            title={dirty ? "把这一餐写进库（也会同步到小表格周表）" : "没有未提交的改动"}
          >
            {dirty ? "确认提交" : empty ? "还没填" : "已保存 ✓"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** 「记到 X／回到今天」那一行——饮品和零食两个表单共用（同一个 drinkDate，点一次日历两边都跟着走） */
export function DateLine({
  date,
  today,
  onBackToToday,
}: {
  date: string;
  today: string;
  onBackToToday: () => void;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">记到</span>
      <span className={cn("font-medium", date !== today && "text-amber-600")}>
        {date === today ? "今天" : `${date.slice(5)} 补记`}
      </span>
      {date !== today && (
        <button className="text-xs text-primary hover:underline" onClick={onBackToToday}>
          回到今天
        </button>
      )}
      <span className="ml-auto text-[11px] text-muted-foreground">↓ 点下方日历选别的天</span>
    </div>
  );
}

/** 已记的一条（饮品/零食共用，删除也共用 deleteTreat） */
export function TreatRow({
  dot,
  text,
  calories,
  onDelete,
}: {
  dot: string;
  text: string;
  calories: number | null;
  onDelete: () => void;
}) {
  return (
    <div className="group flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
      <span className={cn("size-2 shrink-0 rounded-full", dot)} />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      <span className="shrink-0 text-muted-foreground">
        {calories != null ? `${calories} kcal` : "热量待算"}
      </span>
      <button
        className="invisible shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
        title="删掉这条"
        onClick={onDelete}
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

export function Slot({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="w-6 shrink-0 text-xs text-muted-foreground">{label}</span>
      {items.length ? (
        <span className="text-sm">{items.join(" · ")}</span>
      ) : (
        <span className="text-sm text-muted-foreground/60">无</span>
      )}
    </div>
  );
}

/** 饮品/零食月历：有饮品的日子按品类填色（奶茶红/果茶绿/酸奶紫），
 *  只有零食没饮品的日子用琥珀色描边（跟填色区分开，一格能同时表达两件事）；
 *  点某天＝选中它补记（今天及以前可点，饮品和零食都记到这一天） */
export function DrinkCalendar({
  drinks,
  snacks,
  selected,
  onSelect,
  className,
}: {
  drinks: Drink[];
  snacks: Snack[];
  selected: string;
  onSelect: (d: string) => void;
  /** 让调用方把它变成「吸收本栏剩余高度」的那张卡（传 flex-1） */
  className?: string;
}) {
  const today = todayStr();
  const [ym, setYm] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1 };
  });

  const byDate = new Map<string, Set<DrinkSubtype>>();
  for (const d of drinks) {
    if (!byDate.has(d.date)) byDate.set(d.date, new Set());
    byDate.get(d.date)!.add(d.subtype);
  }
  const colorOf = (date: string): string | null => {
    const set = byDate.get(date);
    if (!set) return null;
    if (set.has("奶茶")) return "bg-red-500";
    if (set.has("果茶")) return "bg-green-500";
    return "bg-violet-500";
  };
  const snackDays = new Set(snacks.map((s) => s.date));

  const first = new Date(ym.y, ym.m - 1, 1);
  const lead = (first.getDay() + 6) % 7; // 周一开头
  const cells: (string | null)[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  const daysInMonth = new Date(ym.y, ym.m, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) cells.push(toDateStr(new Date(ym.y, ym.m - 1, d)));
  // ⚠️ 统一补满 6 行（42 格）。月历本来是 4/5/6 行浮动的（lead + 当月天数决定），
  // 而这张卡是**整页高度的瓶颈**——翻到「1 号在周六」的月份（如 2026-08）就会突然多一行，
  // 整页跟着长高、左栏三餐框一起变形。固定占 6 行＝翻月时页面纹丝不动
  // （iOS/Google 日历都这么做）。代价是多数月份多一条空行（约 28px），换翻月不跳。
  // ⚠️ 占位格必须给显式高度（下面的 h-6）：grid 的行高取该行最高的格子，
  // 空 span 高度为 0 ⇒ 不给高度的话这条「补出来的行」根本不占位，补了等于没补。
  while (cells.length < 42) cells.push(null);

  function shift(n: number) {
    const d = new Date(ym.y, ym.m - 1 + n, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() + 1 });
  }

  return (
    <div className={cn(CARD, className)}>
      <div className="mb-1 flex items-center">
        <span className="text-sm font-medium">
          {ym.y}年{ym.m}月
        </span>
        <span className="ml-auto flex">
          <button className="rounded p-0.5 text-muted-foreground hover:bg-accent" onClick={() => shift(-1)}>
            <ChevronLeft className="size-4" />
          </button>
          <button className="rounded p-0.5 text-muted-foreground hover:bg-accent" onClick={() => shift(1)}>
            <ChevronRight className="size-4" />
          </button>
        </span>
      </div>
      {/* gap-y-0.5：固定 6 行之后月历成了右栏最高的一块，行距收一档省 10px */}
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {["一", "二", "三", "四", "五", "六", "日"].map((w) => (
          <span key={w} className="text-[10px] text-muted-foreground">{w}</span>
        ))}
        {cells.map((date, i) => {
          if (!date) return <span key={`x${i}`} className="h-6" />;
          const day = Number(date.slice(8));
          const color = colorOf(date);
          const hasSnack = snackDays.has(date);
          const isSel = date === selected;
          const future = date > today;
          const marks = [color && "饮品", hasSnack && "零食"].filter(Boolean).join(" + ");
          return (
            <div key={date} className="flex justify-center">
              <button
                disabled={future}
                onClick={() => onSelect(date)}
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-[11px] transition-all",
                  color ? color + " text-white" : "text-foreground",
                  // 只有零食没饮品：琥珀描边（内描边，不跟选中的 ring 抢位置）
                  hasSnack && !color && "shadow-[inset_0_0_0_1.5px_var(--color-amber-500)] text-amber-700",
                  hasSnack && color && "shadow-[inset_0_0_0_1.5px_#fff8]",
                  future ? "cursor-not-allowed opacity-30" : "hover:ring-1 hover:ring-primary/50",
                  date === today && !color && !hasSnack && !isSel && "ring-1 ring-primary",
                  isSel && "ring-2 ring-primary ring-offset-1",
                )}
                title={
                  future
                    ? `${date}（未来不能记）`
                    : `${date}${marks ? `：${marks}` : ""}（点这天补记）`
                }
              >
                {day}
              </button>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex flex-wrap justify-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
        <span><span className="mr-0.5 inline-block size-2 rounded-full bg-red-500 align-middle" />奶茶</span>
        <span><span className="mr-0.5 inline-block size-2 rounded-full bg-green-500 align-middle" />果茶</span>
        <span><span className="mr-0.5 inline-block size-2 rounded-full bg-violet-500 align-middle" />酸奶</span>
        <span><span className="mr-0.5 inline-block size-2 rounded-full align-middle shadow-[inset_0_0_0_1.5px_var(--color-amber-500)]" />零食</span>
      </div>
    </div>
  );
}
