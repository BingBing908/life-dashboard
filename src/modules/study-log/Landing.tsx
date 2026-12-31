/** 日日学首页：板块磁贴 + 进度圆环。 */
import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/Collapse";
import { todayStr } from "@/lib/dates";
import { type Board, type Entry } from "./data";
import { CORE_BOARDS } from "./boards";
import { type BoardCfg, HOME_BOARDS } from "./boardCfg";
import { entryDone, todayProgress } from "./entryState";

// ---------- 顶层组件（含输入的都在顶层，避免重渲染失焦）----------

/** 进度圆环（C4 方案的核心件）。p ∈ [0,1]；分母为 0 时画空环。
 *  hideText＝不画中间数字（首页格子把图标叠在环心，数字在环下面那行——2026-09-20 Rosie 定的样式）。
 *  invert＝**反向环**（2026-09-21 Rosie 四调定稿：「完成的越少就越蓝，完成的越多就越浅，按完成比率走」）：
 *  彩弧画的是**没完成**的那部分（深蓝），完成的部分是近白淡底——蓝的面积＝欠的比例，
 *  半没做＝半圈深蓝扎眼、全做完＝整圈近白隐形。之前的正向环坏在弧长=完成度，
 *  完成 94% 的板块反而满圈是色、看起来最蓝。 */
export function ProgressRing({ done, total, accent, hideText, invert }: { done: number; total: number; accent: string; hideText?: boolean; invert?: boolean }) {
  const R = 30;
  const C = 2 * Math.PI * R;
  const p = total > 0 ? done / total : 0;
  const frac = invert ? 1 - p : p; // 彩弧占比：正向=完成，反向=欠账
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`完成 ${done}/${total}`}>
      <circle cx="38" cy="38" r={R} fill="none" stroke="#E3EEF9" strokeWidth="8" />
      {frac > 0.001 && (
        <circle
          cx="38" cy="38" r={R} fill="none" stroke={accent} strokeWidth="8"
          strokeDasharray={`${C * frac} ${C}`} strokeLinecap="round" transform="rotate(-90 38 38)"
        />
      )}
      {!hideText && (
        <text x="38" y="43" textAnchor="middle" fontSize="15" fontWeight="500" fill="#042C53">
          {total > 0 ? `${done}/${total}` : "—"}
        </text>
      )}
    </svg>
  );
}

/**
 * 一个板块的正方形格（2026-09-18 换成 C4 圆环进度格，Rosie 挑的方案，
 * 并要求**正方形**——「扁扁的占主界面很小」）。
 * · 今天有内容的板块 ⇒ 中间画进度圆环（今日看完 N/M）；
 * · 今天没内容的 ⇒ 大圆图标 + 一句 hint。⚠️ 这条是 C4 的已知坑：语文/历史不是
 *   每天更新，画空环会看起来像「没做」，所以**没内容就不画环**，换图标。
 */
function BoardTile({
  b,
  entries,
  today,
  onOpen,
}: {
  b: BoardCfg;
  entries: Entry[];
  today: string;
  onOpen: (b: Board) => void;
}) {
  const real = entries.filter((e) => e.board === b.key && e.kind !== "note");
  const doneAll = real.filter(entryDone).length;
  // 今日进度按「哪天标完的」算（含昨天欠账今天补完的），口径见 todayProgress
  const tp = todayProgress(real, today);
  // 目前没有暂停中的板块（金融 2026-09-20 恢复）；以后要停哪个就把 key 填进来，灰环+⏸ 机制现成
  const paused = (["--none--"] as string[]).includes(b.key);
  // 2026-09-21 四调定稿（她点名「别按数量，按完成比率走」，欠账数分档已废）：
  // 反向环——彩弧=欠的比例、固定深蓝，蓝的面积直接等于落后程度，不再需要色阶分档。
  const ringAccent = paused ? "#D6D3CA" : "#2E7CD6";
  return (
    // 2026-09-20 Rosie 定稿：图标套在累计进度环里，下一行给「12/13」这种总体字样（+今日）
    <button
      onClick={() => onOpen(b.key)}
      className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-3xl bg-card p-3 text-center transition-transform hover:scale-[1.02]"
    >
      <span className="relative">
        <ProgressRing done={doneAll} total={real.length} accent={ringAccent} hideText invert />
        <span className="absolute inset-0 flex items-center justify-center" style={{ color: paused ? "#A6A49D" : b.c.sub }}>
          <b.icon className="size-7" />
        </span>
      </span>
      <div className="text-base font-medium" style={{ color: paused ? "#8A8984" : b.c.text }}>
        {b.name}
        {paused && <span className="ml-1 text-xs">⏸</span>}
      </div>
      <div className="text-xs leading-snug tabular-nums" style={{ color: paused ? "#A6A49D" : b.c.sub }}>
        {paused ? "暂停中 · " : ""}{b.key === "code" ? "已过" : "已看"} {doneAll}/{real.length}
        {tp.total > 0 && ` · 今日 ${tp.done}/${tp.total}`}
        {tp.backfilled > 0 && ` · 补旧 ${tp.backfilled}`}
      </div>
    </button>
  );
}

/**
 * 主界面（C4 圆环进度格）：六个**正方形**格，3 列 × 2 行。
 * 顺序＝主线在前（AI、产品经理），再英语/语文/历史/金融。
 * 正方形靠 `aspect-square`，格子随宽度自适应放大——她点名要它们占满主界面。
 */
export function Landing({
  entries,
  active,
  onOpen,
  onToggle,
}: {
  entries: Entry[];
  active: Set<Board>;
  onOpen: (b: Board) => void;
  onToggle: (b: Board, on: boolean) => void;
}) {
  const today = todayStr();
  const on = HOME_BOARDS.filter((b) => active.has(b.key));
  const off = HOME_BOARDS.filter((b) => !active.has(b.key));
  return (
    <div className="space-y-6">
      {/* 一行 4~5 个（2026-09-20 Rosie：三个太大） */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {on.map((b) => (
          <BoardTile key={b.key} b={b} entries={entries} today={today} onOpen={onOpen} />
        ))}
      </div>
      <Collapse title="先收起来的板块" count={off.length} hint="内容都在，也不再排它们的复习">
        <ul className="divide-y rounded-xl border bg-card">
          {HOME_BOARDS.filter((b) => !CORE_BOARDS.includes(b.key)).map((b) => {
            const isOn = active.has(b.key);
            return (
              <li key={b.key} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                <button onClick={() => onOpen(b.key)} className="min-w-[7rem] flex-1 text-left hover:text-primary">
                  {b.name}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {entries.filter((e) => e.board === b.key && e.kind !== "note").length} 条
                  </span>
                </button>
                <Button size="sm" variant="outline" onClick={() => onToggle(b.key, !isOn)}>
                  {isOn ? "收起" : "恢复到首页"}
                </Button>
              </li>
            );
          })}
        </ul>
      </Collapse>
    </div>
  );
}
