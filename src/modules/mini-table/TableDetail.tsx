import { useEffect, useState } from "react";
import { ArrowLeft, Calendar, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { addDays, mondayOf, shiftMonth, todayStr } from "@/lib/dates";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Cell } from "./cells";
import { MonthView } from "./MonthView";
import { TABLE_SOURCES, weekDatesOf, weekNoOf } from "./sources";
import {
  addRow,
  deleteRow,
  listRows,
  updateColumns,
  updateRowData,
  type ColumnType,
  type MiniColumn,
  type MiniRow,
  type MiniTable,
} from "./data";

const COLUMN_TYPES: { value: ColumnType; label: string }[] = [
  { value: "text", label: "文本" },
  { value: "number", label: "数字" },
  { value: "checkbox", label: "勾选" },
  { value: "date", label: "日期" },
  { value: "select", label: "单选" },
];

interface Props {
  table: MiniTable;
  onBack: () => void;
  onColumnsChange: (cols: MiniColumn[]) => void;
  /** 表 id 之后的 URL 段：[]＝周视图（本周），["week", "周一的日期"]＝回看某一周，
   *  ["month", "YYYY-MM"?]＝月视图（不带月份＝本月） */
  sub: string[];
  onSub: (segs: string[]) => void;
}

const VIEW_MODES = [
  { key: "week", label: "周" },
  { key: "month", label: "月" },
] as const;

const fmtMD = (d: string) => d.slice(5).replace("-", "/");

export function TableDetail({ table, onBack, onColumnsChange, sub, onSub }: Props) {
  const [rows, setRows] = useState<MiniRow[]>([]);
  const columns = table.columns;
  const source = TABLE_SOURCES[table.id]; // 绑定了数据源的表（如三餐/时间轴周表）
  const [auto, setAuto] = useState<Record<string, Record<string, string>>>({});
  // 周表回看（2026-09-20 Rosie：要能翻到生成之后的每一周）：weekMon＝当前显示的那周的周一
  // ⚠️ 「看哪一周」在地址里（`…/week/<周一>`），不在组件 state 里（2026-12-24 补，铁律 3）：
  //    原来是 useState，翻到第 5 周一刷新就回本周。本周＝不带段；地址里的日期不合法或在将来 ⇒ 当成本周。
  const curMon = mondayOf(todayStr());
  const weekSeg = sub[0] === "week" && /^\d{4}-\d{2}-\d{2}$/.test(sub[1] ?? "") ? sub[1] : "";
  const weekSegMon = weekSeg && !Number.isNaN(Date.parse(weekSeg)) ? mondayOf(weekSeg) : curMon;
  const weekMon = weekSegMon < curMon ? weekSegMon : curMon;
  const setWeekMon = (mon: string) => onSub(mon >= curMon ? [] : ["week", mon]);
  const isCurWeek = weekMon === curMon;
  const weekDates = weekDatesOf(weekMon);
  // 月视图（2026-12-24 月度复盘）：只有数据源给了 `daily` 的周表才有。
  // 地址里的月份不合法或在将来 ⇒ 当成本月，不报错。
  const curYm = todayStr().slice(0, 7);
  const canMonth = !!source?.daily;
  const monthMode = canMonth && sub[0] === "month";
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(sub[1] ?? "") && sub[1] <= curYm ? sub[1] : curYm;

  /**
   * 窄屏（手机）＝**只看一天**：标签列 + 选中那天，上面给一条星期选择条。
   *
   * ⚠️ 七天 × `min-w-40` ＝ 至少 1120px，360px 的手机上只能横滚着看，
   * 而「横滚的表格」是手机上最难用的东西之一——看第四天要盲滚，还永远看不见全貌。
   * 单日模式跟日程周历是同一个思路（她认可那个），而且复盘时本来也是一天一天看的。
   * 宽屏不变，七列照旧——那才是「周复盘中枢」该有的样子。
   */
  const narrow = useMediaQuery("(max-width: 767px)");
  const [pickCol, setPickCol] = useState<string | null>(null);
  const dayColOfToday = source
    ? source.dayCols[weekDates.indexOf(todayStr())] ?? source.dayCols[0]
    : null;
  const activeCol = pickCol ?? dayColOfToday;
  // ⚠️ 只在「窄屏且是绑了数据源的周表」时裁列：别的表列数不定，裁了就不知道裁掉了什么
  const shownColumns =
    narrow && source
      ? columns.filter((c) => c.id === source.itemCol || c.id === activeCol)
      : columns;

  /**
   * 读出来的时候名字就对上自动行的那些行。标签格锁不锁看它，不看当前打的字：
   * 否则新加一行想填「工作复盘」，输入法刚上屏「工作」两个字，这格就变成只读、再也改不了。
   */
  const [lockedIds, setLockedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    listRows(table.id).then((rs) => {
      setRows(rs);
      setLockedIds(
        new Set(source ? rs.filter((r) => source.autoItems.includes(String(r.data[source.itemCol] ?? ""))).map((r) => r.id) : []),
      );
    });
  }, [table.id]);

  useEffect(() => {
    if (!source) {
      setAuto({});
      return;
    }
    // 取消标志（同 MonthView）：连点 ◀ 时先发的查询可能后到，不拦的话表头是第 3 周、格子里却是第 4 周的数
    let off = false;
    source
      .compute(weekDatesOf(weekMon))
      .then((a) => !off && setAuto(a))
      .catch(() => {
        // 算不出来就清空，别让上一周的数挂在这一周的表头下面
        if (!off) setAuto({});
      });
    return () => {
      off = true;
    };
  }, [table.id, source, weekMon]);

  async function handleAddRow() {
    const row = await addRow(table.id);
    setRows((rs) => [...rs, row]);
  }

  async function handleCellChange(row: MiniRow, colId: string, v: unknown) {
    const data = { ...row.data, [colId]: v };
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, data } : r)));
    await updateRowData(row.id, data);
  }

  async function handleDeleteRow(row: MiniRow) {
    // 同下面删列：触屏上垃圾桶常驻，蹭一下整行就没了。空行（刚加的、什么都没填）没东西可丢，不问。
    const filled = Object.values(row.data).some((v) => v !== null && v !== undefined && v !== "" && v !== false);
    if (filled) {
      const first = columns.map((c) => row.data[c.id]).find((v) => typeof v === "string" && v.trim() !== "");
      const name = typeof first === "string" ? `「${first.trim().slice(0, 20)}」这一行` : "这一行";
      if (!window.confirm(`删除${name}？这一行所有格子的内容都会没掉。`)) return;
    }
    setRows((rs) => rs.filter((r) => r.id !== row.id));
    await deleteRow(row.id);
  }

  async function handleAddColumn(col: MiniColumn) {
    const next = [...columns, col];
    onColumnsChange(next);
    await updateColumns(table.id, next);
  }

  // 绑了数据源的表的固定列（标签列 + 周一到周日）不给删除键：自动填靠的就是这几个列 id，
  // 删掉之后「加一列」只能加出随机 id 的新列，从界面上加不回来。她自己另加的列照旧能删。
  const isFixedCol = (colId: string) => !!source && (colId === source.itemCol || source.dayCols.includes(colId));

  async function handleDeleteColumn(colId: string) {
    if (isFixedCol(colId)) return;
    // ⚠️⚠️ 触屏适配的副作用：hover 才出现的删除键现在在手机上**常驻**（不然点不到），
    // 而删列会抹掉整整一列数据，手指蹭一下就没了。所以这里必须确认一次。
    // 桌面端原本靠「要先 hover 才看得见」当保护，手机上那层保护没有了。
    const col = columns.find((c) => c.id === colId);
    if (!window.confirm(`删除「${col?.name ?? "这一列"}」？这一列所有格子的内容都会没掉。`)) return;
    const next = columns.filter((c) => c.id !== colId);
    onColumnsChange(next);
    await updateColumns(table.id, next);
  }

  return (
    // 打开即占满整屏：整体撑满 main 的高度，表格区域自己滚（表头吸顶）
    <div className="flex h-full flex-col p-4 sm:p-6">
      <div className="mb-4 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="ghost" size="icon" title="返回小表格" aria-label="返回小表格" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-[8rem] flex-1">
          <h1 className="truncate text-2xl font-semibold">{table.name}</h1>
          <p className="text-xs text-muted-foreground">
            {rows.length} 行 · {columns.length} 列
            {/* ⚠️ 这句说明在手机上会占掉四行、还把表名挤成「日程表…」。
                它是一次性的解释，她早就看懂了，窄屏藏掉。 */}
            {source && (
              <span className="hidden sm:inline"> · 浅色格＝自动来自 饮食 / 时间轴 / 日日学，不用手填</span>
            )}
          </p>
        </div>
        {/* 月视图是只读的汇总，加列加行在那里没有意义 */}
        {!monthMode && (
          <div className="ml-auto flex shrink-0 gap-2">
            <AddColumnButton onAdd={handleAddColumn} />
            <Button size="sm" onClick={handleAddRow}>
              <Plus className="size-4" /> 加一行
            </Button>
          </div>
        )}
      </div>

      {/* 周导航（只有绑定数据源的周表有）：◀▶ 逐周翻、📅 像苹果日历那样先选月/年再点周 */}
      {source && (
        <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
          {canMonth && (
            <div className="flex overflow-hidden rounded-md border">
              {VIEW_MODES.map((m) => (
                <button
                  key={m.key}
                  onClick={() => onSub(m.key === "month" ? ["month"] : [])}
                  className={cn(
                    "touch-manipulation px-3 py-1 text-sm transition-colors",
                    (m.key === "month") === monthMode ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {monthMode ? (
            <>
              <Button variant="outline" size="icon-sm" title="上个月" onClick={() => onSub(["month", shiftMonth(ym, -1)])}>
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-sm font-medium tabular-nums">
                {ym.slice(0, 4)} 年 {Number(ym.slice(5, 7))} 月
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                title="下个月"
                disabled={ym === curYm}
                onClick={() => onSub(["month", shiftMonth(ym, 1)])}
              >
                <ChevronRight className="size-4" />
              </Button>
              {ym !== curYm && (
                <Button variant="ghost" size="sm" onClick={() => onSub(["month"])}>
                  回本月
                </Button>
              )}
              <span className="hidden text-xs text-muted-foreground sm:inline">
                每格是那一周的小结 · 点某一周的表头看每一天
              </span>
            </>
          ) : (
            <>
          <Button variant="outline" size="icon-sm" title="上一周" onClick={() => setWeekMon(addDays(weekMon, -7))}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-sm font-medium tabular-nums">
            {weekNoOf(weekMon) >= 1 ? `第 ${weekNoOf(weekMon)} 周 · ` : ""}
            {fmtMD(weekDates[0])}–{fmtMD(weekDates[6])}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            title="下一周"
            disabled={isCurWeek}
            onClick={() => setWeekMon(addDays(weekMon, 7))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <WeekPicker value={weekMon} max={curMon} onPick={setWeekMon} />
          {!isCurWeek && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setWeekMon(curMon)}>
                回本周
              </Button>
              <span className="text-xs text-muted-foreground">
                回看模式：自动行按所选周计算；手填行不分周（显示当前内容，只读）
              </span>
            </>
          )}
            </>
          )}
        </div>
      )}

      {monthMode && source ? (
        <MonthView
          rows={rows}
          source={source}
          ym={ym}
          onOpenWeek={setWeekMon}
        />
      ) : (
        <>

      {/* 窄屏的星期选择条：只在绑了数据源的周表上出现（见 shownColumns 那段注释） */}
      {narrow && source && (
        <div className="mb-3 flex shrink-0 gap-1">
          {source.dayCols.map((colId, i) => {
            const on = colId === activeCol;
            const isToday = weekDates[i] === todayStr();
            return (
              <button
                key={colId}
                onClick={() => setPickCol(colId)}
                className={cn(
                  "min-w-0 flex-1 touch-manipulation rounded-lg px-1 py-2 text-[13px] leading-tight",
                  on
                    ? "bg-primary text-primary-foreground"
                    : isToday
                      ? "bg-accent text-primary"
                      : "text-muted-foreground",
                )}
              >
                <div>{"一二三四五六日"[i]}</div>
                <div className="text-[11px] opacity-70">{weekDates[i].slice(8)}</div>
              </button>
            );
          })}
        </div>
      )}

      {/* min-h-0 让 flex 子项能真正缩；内层 table-container 变成滚动容器，表头才吸得住 */}
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border bg-card [&>[data-slot=table-container]]:h-full [&>[data-slot=table-container]]:overflow-auto">
        {/* h-full：让浏览器把剩余高度按比例摊给各行，表格顶到底、不留大片空白。
            行数多到超出高度时 height:100% 退化成下限，照旧滚动。 */}
        <Table className="h-full text-base">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow>
              {shownColumns.map((col) => (
                <TableHead key={col.id} className="group h-12 min-w-40 px-3">
                  <span className="flex items-center gap-1">
                    {col.name}
                    {source && source.dayCols.includes(col.id) && (
                      <span className="text-[11px] font-normal tabular-nums text-muted-foreground">
                        {fmtMD(weekDates[source.dayCols.indexOf(col.id)])}
                      </span>
                    )}
                    {!isFixedCol(col.id) && (
                      <button
                        className="invisible text-muted-foreground hover:text-destructive group-hover:visible"
                        title="删除此列"
                        aria-label={`删除「${col.name}」这一列`}
                        onClick={() => handleDeleteColumn(col.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </span>
                </TableHead>
              ))}
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className="group">
                {shownColumns.map((col) => {
                  const label = source ? (row.data[source.itemCol] as string | undefined) : undefined;
                  const autoRow = !!source && !!label && source.autoItems.includes(label);
                  const isAuto = autoRow && !!source && source.dayCols.includes(col.id);
                  // 自动行靠名字对上 autoItems：多打一个字整行就不再自动填。所以它的标签格只读（手填行照旧能改）
                  const lockedLabel = autoRow && lockedIds.has(row.id) && !!source && col.id === source.itemCol;
                  return (
                    // 长内容换行而不是把整列撑宽（否则一格长文本挤扁其余六天）。
                    // h-px 是让子元素 h-full 生效的老招：表格 h-full 摊高度后，td 的
                    // 实际高度覆盖这 1px，而子元素的 100% 就有了可解析的参照。
                    <TableCell key={col.id} className="h-px max-w-72 p-1.5 align-top whitespace-normal break-words">
                      {isAuto ? (
                        <div
                          className="h-full min-h-14 rounded bg-muted/40 px-3 py-2 text-sm leading-relaxed text-muted-foreground"
                          title="自动来自源模块（饮食 / 时间轴 / 日日学）"
                        >
                          {auto[label!]?.[col.id] || "—"}
                        </div>
                      ) : source && !isCurWeek ? (
                        // 回看模式手填格只读：mini_table_rows 的手填值不分周，改了会污染当前周
                        <div className="h-full min-h-14 px-3 py-2 text-sm text-muted-foreground/70" title="手填行不分周，回看时只读">
                          {row.data[col.id] === true ? "✓" : String(row.data[col.id] ?? "") || "—"}
                        </div>
                      ) : lockedLabel ? (
                        // 字号、内边距照着可编辑时那个 Input 抄（px-2.5 + 1px 边框、md 以上 text-sm、竖直居中），变只读后字不挪位置
                        <div className="flex h-full min-h-14 items-center border border-transparent px-2.5 text-base md:text-sm" title="自动行的名字不能改：改了这一行就不再自动填">
                          {label}
                        </div>
                      ) : (
                        <Cell
                          column={col}
                          value={row.data[col.id]}
                          onChange={(v) => handleCellChange(row, col.id, v)}
                        />
                      )}
                    </TableCell>
                  );
                })}
                <TableCell className="p-1.5 text-center align-top">
                  <button
                    className="invisible text-muted-foreground hover:text-destructive group-hover:visible"
                    title="删除此行"
                    aria-label="删除此行"
                    onClick={() => handleDeleteRow(row)}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={columns.length + 1}
                  className="h-24 text-center text-muted-foreground"
                >
                  还没有数据，点击右上角「加一行」开始
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
        </>
      )}
    </div>
  );
}

/** 周选择器（2026-09-20，Rosie：「像苹果日历一样可以选一月/一年来回顾」）：
 *  📅 弹层默认按月列出该月覆盖的周（点周跳表），点标题升到年（12 个月钻回月）。
 *  未来的周禁用（还没发生，没得回顾）。 */
function WeekPicker({ value, max, onPick }: { value: string; max: string; onPick: (mon: string) => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"month" | "year">("month");
  const [ym, setYm] = useState(value.slice(0, 7)); // "YYYY-MM"
  const year = Number(ym.slice(0, 4));
  // 翻页：月模式挪一个月（`@/lib/dates` 的 shiftMonth），年模式挪一年、月份不变
  const page = (n: number) => setYm(mode === "month" ? shiftMonth(ym, n) : `${year + n}${ym.slice(4)}`);
  const pageUnit = mode === "month" ? "月" : "年";
  // 该月覆盖的周（以周一代表）：从含 1 号的那周起，最多 6 周，周一超出当月为止
  const weeks: string[] = [];
  let m = mondayOf(`${ym}-01`);
  for (let i = 0; i < 6; i++) {
    if (m.slice(0, 7) > ym) break;
    weeks.push(m);
    m = addDays(m, 7);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          setMode("month");
          setYm(value.slice(0, 7));
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button variant="outline" size="sm" title="选一周回顾">
            <Calendar className="size-4" /> 选周
          </Button>
        }
      />
      <PopoverContent className="w-64 space-y-2">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="icon-sm" title={`上一${pageUnit}`} aria-label={`上一${pageUnit}`} onClick={() => page(-1)}>
            <ChevronLeft className="size-4" />
          </Button>
          <button
            className="rounded-md px-2 py-0.5 text-sm font-medium hover:bg-accent"
            onClick={() => setMode(mode === "month" ? "year" : "month")}
            title={mode === "month" ? "点击切到全年选月" : "点击回到本月"}
          >
            {mode === "month" ? `${year} 年 ${Number(ym.slice(5, 7))} 月` : `${year} 年`}
          </button>
          <Button variant="ghost" size="icon-sm" title={`下一${pageUnit}`} aria-label={`下一${pageUnit}`} onClick={() => page(1)}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
        {mode === "year" ? (
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: 12 }, (_, i) => (
              <Button
                key={i}
                variant={Number(ym.slice(5, 7)) === i + 1 ? "secondary" : "ghost"}
                size="sm"
                onClick={() => {
                  setYm(`${year}-${String(i + 1).padStart(2, "0")}`);
                  setMode("month");
                }}
              >
                {i + 1} 月
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {weeks.map((w) => (
              <Button
                key={w}
                variant={w === value ? "secondary" : "ghost"}
                size="sm"
                className="justify-between tabular-nums"
                disabled={w > max}
                onClick={() => {
                  onPick(w);
                  setOpen(false);
                }}
              >
                <span>{weekNoOf(w) >= 1 ? `第 ${weekNoOf(w)} 周` : "—"}</span>
                <span className="text-muted-foreground">
                  {fmtMD(w)}–{fmtMD(addDays(w, 6))}
                </span>
              </Button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function AddColumnButton({ onAdd }: { onAdd: (col: MiniColumn) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<ColumnType>("text");
  const [options, setOptions] = useState("");

  function submit() {
    if (!name.trim()) return;
    onAdd({
      id: crypto.randomUUID(),
      name: name.trim(),
      type,
      options:
        type === "select"
          ? options.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
          : undefined,
    });
    setName("");
    setType("text");
    setOptions("");
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="outline" size="sm">
            <Plus className="size-4" /> 加一列
          </Button>
        }
      />
      <PopoverContent className="w-64 space-y-3">
        <div className="space-y-1.5">
          <Label>列名</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="例如：书名"
            autoFocus
          />
        </div>
        <div className="space-y-1.5">
          <Label>类型</Label>
          <Select value={type} onValueChange={(v) => setType(v as ColumnType)}>
            <SelectTrigger>
              {/* Base UI 的 SelectValue 不传 render 函数就显示原始 value（text／number），要自己映射成中文 */}
              <SelectValue>{(v) => COLUMN_TYPES.find((t) => t.value === v)?.label ?? "选类型"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {COLUMN_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {type === "select" && (
          <div className="space-y-1.5">
            <Label>选项（逗号分隔）</Label>
            <Input
              value={options}
              onChange={(e) => setOptions(e.target.value)}
              placeholder="例如：想读, 在读, 读完"
            />
          </div>
        )}
        <Button className="w-full" size="sm" onClick={submit}>
          添加
        </Button>
      </PopoverContent>
    </Popover>
  );
}
