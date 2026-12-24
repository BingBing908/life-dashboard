import { useEffect, useState } from "react";
import { addDays, mondayOf, todayStr } from "@/lib/dates";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { summarizeDays, weekNoOf, type DayStat, type TableSource } from "./sources";
import type { MiniRow } from "./data";

/**
 * 周表的「月」视图（2026-12-24，月度复盘）。
 *
 * 形态＝**同一张表、同一批行，列从「七天」换成「这个月的每一周」+ 最前面一列整月**。
 * 每一格是一句小结（「4 天，9 项」「66.2 → 65.4（-0.8）」），不是把七天的内容再抄一遍。
 * 点某一周的表头＝回到周视图看那一周的每一天——月是周的上一层，不是另一份东西。
 *
 * ⚠️ 数据一律现算（`source.daily`），**不落库**：和周表同一个来源、同一套判断。
 * ⚠️ 刻意没有的东西：达成率、红字、和上个月比的升降箭头。她停用过一阵，
 *    打开月视图看到一排「0%」只会把回来的门槛垒高。没有记录的格子就是「—」。
 * ⚠️ 跨月的那一周**只算落在本月的那几天**（表头写的也是裁过的日期），
 *    这样各周加起来才等于整月那一列。
 */

/** "2026-12" → 这个月的每一天 */
function monthDates(ym: string): string[] {
  const first = `${ym}-01`;
  const out: string[] = [];
  for (let d = first; d.slice(0, 7) === ym; d = addDays(d, 1)) out.push(d);
  return out;
}

const fmtMD = (d: string) => d.slice(5).replace("-", "/");

interface Col {
  key: string;
  /** 这一列管的是 dates 里的哪几天（下标） */
  idx: number[];
  title: string;
  sub: string;
  /** 这一列管的日期范围（「10/05–10/11」），窄屏选列的小钮上写它 */
  range: string;
  /** 周列才有：那一周的周一，点表头跳过去 */
  mon?: string;
}

export function MonthView({
  rows,
  source,
  ym,
  onOpenWeek,
}: {
  rows: MiniRow[];
  source: TableSource;
  /** "YYYY-MM" */
  ym: string;
  /** 点某一周的表头 ⇒ 回周视图看那一周 */
  onOpenWeek: (mon: string) => void;
}) {
  const today = todayStr();
  // ⚠️ 这里的「窄」比周视图宽一档（lg 以下）：iPad 竖屏 768px 还带着侧栏，表格区只剩不到 500px，
  // 六七列摆不下就得横滚——月视图的意义是一眼看完，所以那一档也走「只看一列」。
  const narrow = useMediaQuery("(max-width: 1023px)");
  const [pick, setPick] = useState("all");
  // 带着 ym 存：换月之后旧的那份自动作废，不会闪一下上个月的数
  const [stats, setStats] = useState<{ ym: string; data: Record<string, DayStat[]> } | null>(null);

  useEffect(() => {
    let off = false;
    const daily = source.daily;
    if (!daily) return;
    daily(monthDates(ym))
      .then((data) => {
        if (!off) setStats({ ym, data });
      })
      .catch(() => {
        if (!off) setStats({ ym, data: {} });
      });
    return () => {
      off = true;
    };
  }, [source, ym]);

  const dates = monthDates(ym);
  const isCurMonth = today.slice(0, 7) === ym;
  const kinds = source.monthKinds ?? {};

  // 周列：按周一分组；还没开始的周不画（没发生的事没得复盘）
  const weekCols: Col[] = [];
  dates.forEach((d, i) => {
    if (d > today) return;
    const mon = mondayOf(d);
    const last = weekCols[weekCols.length - 1];
    if (last && last.mon === mon) last.idx.push(i);
    else weekCols.push({ key: mon, idx: [i], title: "", sub: "", range: "", mon });
  });
  for (const c of weekCols) {
    const no = weekNoOf(c.mon!);
    const a = dates[c.idx[0]];
    const z = dates[c.idx[c.idx.length - 1]];
    c.range = a === z ? fmtMD(a) : `${fmtMD(a)}–${fmtMD(z)}`;
    // 第 1 周之前的周没有编号：上一行写起始日、下一行写到哪天。
    // ⚠️ 别把整个日期范围用表头的大字号写成一行——那样一列要 116px，六周的月份又得横滚。
    c.title = no >= 1 ? `第 ${no} 周` : fmtMD(a);
    c.sub = no >= 1 ? c.range : a === z ? "" : `至 ${fmtMD(z)}`;
  }
  const allCol: Col = {
    key: "all",
    // 「本月至今」只算到今天：排在后面几天的日日学不该提前算进来（各周相加才等于这一列）
    idx: dates.map((_, i) => i).filter((i) => dates[i] <= today),
    title: isCurMonth ? "本月至今" : "整月",
    sub: `${Number(ym.slice(5, 7))} 月`,
    range: "",
  };
  const cols = [allCol, ...weekCols];
  const active = cols.some((c) => c.key === pick) ? pick : "all";
  // 窄屏只看一列（跟周视图「只看一天」同一个思路）：横滚的表格在手机上等于看不了
  const shown = narrow ? cols.filter((c) => c.key === active) : cols;

  const labelOf = (r: MiniRow) => r.data[source.itemCol] as string | undefined;
  const monthRows = rows.filter((r) => {
    const l = labelOf(r);
    return !!l && !!kinds[l];
  });
  const ready = stats?.ym === ym;
  const cell = (label: string, c: Col): string => {
    if (!ready) return "";
    const days = stats!.data[label] ?? [];
    return summarizeDays(kinds[label], c.idx.map((i) => days[i] ?? {}));
  };

  return (
    <>
      {narrow && (
        <div className="mb-3 flex shrink-0 flex-wrap gap-1">
          {cols.map((c) => (
            <button
              key={c.key}
              onClick={() => setPick(c.key)}
              className={cn(
                "touch-manipulation rounded-lg px-2.5 py-2 text-[13px] leading-tight tabular-nums",
                c.key === active ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
              )}
            >
              {c.key === "all" ? c.title : c.range}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border bg-card [&>[data-slot=table-container]]:h-full [&>[data-slot=table-container]]:overflow-auto">
        <Table className="h-full text-base">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <TableRow>
              {/* ⚠️ 表头两行叠着写（周次在上、日期在下），列才窄得下来：
                  并排写时一列要 180px，五六周的月份在 1200px 宽的窗口里就得横着滚——
                  月视图的意义是一眼看完，横滚等于没看全。
                  列宽下限按 iPad 横屏算：64 + 7×96 ＝ 736 < 751（1024px 窗口里表格区的宽度），
                  六周的月份也摆得下。改这几个 min-w 之前先算一遍。 */}
              <TableHead className="h-12 min-w-16 px-3">项目</TableHead>
              {shown.map((c) => (
                <TableHead key={c.key} className="h-12 min-w-24 px-2">
                  {c.mon ? (
                    <button
                      onClick={() => onOpenWeek(c.mon!)}
                      title="点开看这一周的每一天"
                      className="flex touch-manipulation flex-col items-start rounded-md text-left leading-tight hover:text-primary"
                    >
                      {c.title}
                      <span className="text-[11px] font-normal tabular-nums text-muted-foreground">{c.sub}</span>
                    </button>
                  ) : (
                    <span className="flex flex-col items-start leading-tight">
                      {c.title}
                      <span className="text-[11px] font-normal tabular-nums text-muted-foreground">{c.sub}</span>
                    </span>
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {monthRows.map((row) => {
              const label = labelOf(row)!;
              return (
                <TableRow key={row.id}>
                  <TableCell className="h-px p-1.5 align-top whitespace-normal">
                    <div className="h-full min-h-14 px-2 py-2 text-sm">{label}</div>
                  </TableCell>
                  {shown.map((c) => (
                    <TableCell key={c.key} className="h-px max-w-72 p-1.5 align-top whitespace-normal break-words">
                      <div
                        className={cn(
                          "h-full min-h-14 rounded px-2 py-2 text-sm leading-relaxed tabular-nums",
                          c.key === "all" ? "bg-accent text-accent-foreground" : "bg-muted/40 text-muted-foreground",
                        )}
                      >
                        {ready ? cell(label, c) || "—" : "…"}
                      </div>
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
            {monthRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={shown.length + 1} className="h-24 text-center text-muted-foreground">
                  这张表没有能按月汇总的行
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
