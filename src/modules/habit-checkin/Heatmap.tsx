import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDateCn, monthDatesOf, shiftMonth, todayStr } from "@/lib/dates";
import { dayNumOf } from "../study-plan/data";
import { listCheckinsByDay } from "./data";

/**
 * 打卡月历热力图（2026-12-24）：一个月一张小月历，**格子越深＝那天打的项越多**，
 * 点有颜色的格子看那天打了哪几项。
 *
 * ⚠️ 深浅是**绝对项数**按「历史上最多的那一天」分四档，不是完成率：
 *    习惯表没有生效区间，过去某天「该打几项」算不出来；硬算一个分母出来，
 *    加一条新习惯就会把以前的月份全部刷浅。
 * ⚠️ 没打卡的日子就是一个灰格子，**不写「0」、不标红、不算断了几天**。
 *    她的原则是「连续性 > 进度速度」，但断了的那几天提醒不提醒都已经过去了。
 * ⚠️ 只读：补卡仍然在上面的周表里点（这里一个月三十格，点错的代价比周表大）。
 */

const DAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];
/** 四档深浅：全靠主色的透明度，换主题不用跟着改 */
const LEVEL_BG = ["", "bg-primary/25", "bg-primary/50", "bg-primary/75", "bg-primary"];

export function HabitHeatmap({ refreshKey }: { refreshKey: number }) {
  const today = todayStr();
  const curYm = today.slice(0, 7);
  const [byDay, setByDay] = useState<Map<string, string[]> | null>(null);
  const [ym, setYm] = useState(curYm);
  const [picked, setPicked] = useState<string | null>(null);

  // refreshKey：上面周表里每勾一次就 +1，这里跟着重读（一次查询，全量也就几百行）
  useEffect(() => {
    let off = false;
    listCheckinsByDay()
      .then((m) => {
        if (!off) setByDay(m);
      })
      .catch(() => {
        if (!off) setByDay(new Map());
      });
    return () => {
      off = true;
    };
  }, [refreshKey]);

  if (!byDay) return null;

  const allDates = [...byDay.keys()].sort();
  const firstYm = allDates.length > 0 ? allDates[0].slice(0, 7) : curYm;
  const lastDate = allDates.length > 0 ? allDates[allDates.length - 1] : null;
  const max = Math.max(1, ...[...byDay.values()].map((v) => v.length));
  const level = (n: number) => (n <= 0 ? 0 : Math.max(1, Math.ceil((n / max) * 4)));

  const dates = monthDatesOf(ym);
  const lead = dayNumOf(dates[0]) - 1; // 1 号前面空几格（周一起头）
  const activeDays = dates.filter((d) => (byDay.get(d)?.length ?? 0) > 0).length;
  const pickedNames = picked && picked.slice(0, 7) === ym ? (byDay.get(picked) ?? []) : null;

  return (
    <div className="mt-4 border-t pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-1">
        <span className="mr-1 text-sm font-medium">月历</span>
        <Button
          variant="ghost"
          size="icon-sm"
          title="上个月"
          disabled={ym <= firstYm}
          onClick={() => setYm(shiftMonth(ym, -1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="text-sm tabular-nums">
          {ym.slice(0, 4)} 年 {Number(ym.slice(5, 7))} 月
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          title="下个月"
          disabled={ym >= curYm}
          onClick={() => setYm(shiftMonth(ym, 1))}
        >
          <ChevronRight className="size-4" />
        </Button>
        {activeDays > 0 && (
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">打了 {activeDays} 天</span>
        )}
      </div>

      <div className="grid max-w-[17rem] grid-cols-7 gap-1">
        {DAY_LABELS.map((l) => (
          <span key={l} className="text-center text-[11px] text-muted-foreground">
            {l}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {dates.map((d) => {
          const n = byDay.get(d)?.length ?? 0;
          const lv = level(n);
          const base = "flex aspect-square items-center justify-center rounded-md text-[11px] tabular-nums";
          if (n === 0) {
            return (
              <span
                key={d}
                className={cn(
                  base,
                  d > today ? "text-muted-foreground/40" : "bg-muted text-muted-foreground",
                  d === today && "ring-2 ring-primary/30",
                )}
              >
                {Number(d.slice(8))}
              </span>
            );
          }
          return (
            <button
              key={d}
              onClick={() => setPicked(picked === d ? null : d)}
              title={`${d} · ${n} 项`}
              className={cn(
                base,
                "touch-manipulation",
                LEVEL_BG[lv],
                lv >= 3 ? "text-primary-foreground" : "text-foreground",
                picked === d ? "ring-2 ring-primary ring-offset-1" : d === today && "ring-2 ring-primary/30",
              )}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>

      {pickedNames && picked ? (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          <span className="text-foreground">{formatDateCn(picked)}</span> · {pickedNames.length} 项：
          {pickedNames.join("、")}
        </p>
      ) : activeDays > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">颜色越深，那天打的项越多。点有颜色的格子看打了什么。</p>
      ) : lastDate && lastDate.slice(0, 7) !== ym ? (
        <p className="mt-2 text-xs text-muted-foreground">
          这个月没有打卡记录。最近一次是 {formatDateCn(lastDate)}，
          <button className="text-primary hover:underline" onClick={() => setYm(lastDate.slice(0, 7))}>
            看那个月
          </button>
        </p>
      ) : null}
    </div>
  );
}
