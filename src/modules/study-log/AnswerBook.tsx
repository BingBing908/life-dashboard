/** 答案集：所有批改过的作业的只读汇总。解析在 answers.ts。 */
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD, READ_BODY, READ_TITLE, SUBCARD } from "@/lib/ui";
import { type Entry } from "./data";
import { listAnswers, plainMaxim, type Answer } from "./answers";
import { BLUE_MAIN, BOARDS } from "./boardCfg";
import { RichText } from "./EntryDoc";

/**
 * 答案集里的一张卡（2026-12-22）：收起时只露「分数 + 一句话心法」，点开才是整份批改。
 *
 * **为什么默认只给心法**：这一页是要用之前拿来快速扫的，27 份批改全文加起来四万字，
 * 全摊开等于没有索引。心法是每份批改里我已经替她压好的那一句，扫心法、看到眼生的再点开。
 *
 * ⚠️ 顶层组件（不嵌在 AnswerBook 里）——同全站那条规矩，嵌套定义会在父组件重渲染时被卸载重挂。
 * ⚠️ 标题行是一整个 <button>，所以心法和批改正文**必须在它外面**：RichText 会把 [[术语]]
 *   渲染成 <button>，套进去就是 button 里嵌 button。
 */
function AnswerCard({ a, open, onToggle, onRedo }: { a: Answer; open: boolean; onToggle: () => void; onRedo: () => void }) {
  const [term, setTerm] = useState<string | null>(null);
  const cfg = BOARDS.find((b) => b.key === a.entry.board);
  const pal = cfg?.c ?? BLUE_MAIN;
  return (
    <div className={CARD}>
      {/* 同 EntryDoc 标题行：窄屏必须能折，标题给 min-w 兜底，别写裸的 min-w-0 flex-1 */}
      <button onClick={onToggle} className="flex w-full flex-wrap items-center gap-2 text-left">
        {open ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
        <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={{ background: pal.accent + "22", color: pal.sub }}>
          {cfg?.name ?? a.entry.board}
          {a.entry.kind ? ` · ${a.entry.kind}` : ""}
        </span>
        {/* 窄屏：标题独占第二行（order-last + basis-full），标签和日期分数留在第一行；
            不这样的话 375px 上标题被标签挤成四个字一行的窄条（2026-12-22 线上实看到的） */}
        <span className={cn(READ_TITLE, "order-last min-w-[7rem] flex-1 basis-full sm:order-none sm:basis-0")}>{a.entry.title ?? "（无标题）"}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {a.entry.entry_date}
          {a.grade && (
            <span className="rounded-full border px-2 py-0.5 text-sm font-semibold" style={{ borderColor: pal.accent, color: pal.text }}>
              {a.grade}
            </span>
          )}
        </span>
      </button>
      {!open && a.maxim && (
        <p className={cn("mt-2 whitespace-pre-wrap text-foreground/90", READ_BODY)}>
          <RichText text={plainMaxim(a.maxim)} accent={pal.accent} term={term} setTerm={setTerm} />
        </p>
      )}
      {open && (
        <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: pal.accent, background: pal.accent + "0e" }}>
          <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>
            <RichText text={a.homework} accent={pal.accent} term={term} setTerm={setTerm} />
          </p>
        </div>
      )}
      {/* 重做记录只在展开时给（新的在前）：收起状态是拿来扫心法的，不往里塞长文 */}
      {open && a.redos.length > 0 && (
        <div className="mt-3 space-y-2">
          {a.redos
            .slice()
            .reverse()
            .map((r, i) => (
              <div key={`${r.on}-${i}`} className={SUBCARD}>
                <p className="mb-1 text-xs font-medium" style={{ color: pal.sub }}>重做 · {r.on}</p>
                <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>{r.text}</p>
                {r.fb && (
                  <p className={cn("mt-2 whitespace-pre-wrap border-t pt-2 text-foreground/90", READ_BODY)}>
                    <RichText text={r.fb} accent={pal.accent} term={term} setTerm={setTerm} />
                  </p>
                )}
              </div>
            ))}
        </div>
      )}
      {/* 重做入口：独立一行放在标题按钮外面（标题行是整个 <button>，不能再套按钮） */}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <button
          onClick={onRedo}
          className="shrink-0 rounded-full border px-2.5 py-0.5 transition-colors hover:bg-accent"
          style={{ borderColor: pal.accent + "88", color: pal.sub }}
        >
          遮住再答一遍
        </button>
        <span>{a.redos.length > 0 ? `重做过 ${a.redos.length} 次 · 最近 ${a.redos[a.redos.length - 1].on}` : "只答过一次"}</span>
      </div>
      {term && a.glossary[term] && (
        <div className={cn("mt-2 rounded-md border p-2.5", READ_BODY)} style={{ borderColor: pal.accent + "55", background: pal.accent + "0e" }}>
          <p className="mb-1 font-medium" style={{ color: pal.accent }}>{term}</p>
          <p className="whitespace-pre-wrap text-foreground/85">{a.glossary[term]}</p>
        </div>
      )}
    </div>
  );
}

/**
 * 答案集（`#/study-log/answers[/<板块>]`）：所有被批改过的作业，新的在前，可按板块筛。
 * 数据全部来自 `answers.ts` 的 `listAnswers`（只读各条目的 meta.homework，不复制）。
 *
 * ⚠️ 筛选是「换页」级别的状态 ⇒ 进 hash 子路径（铁律 3），由 Page 传进来；
 *   「展开了哪一张」只是页内手风琴，留在组件 state 里。
 */
export function AnswerBook({
  entries,
  filter,
  onFilter,
  onRedo,
}: {
  entries: Entry[];
  filter: string | null;
  onFilter: (b: string | null) => void;
  onRedo: (id: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const answers = listAnswers(entries);
  if (answers.length === 0) {
    return <p className="text-sm text-muted-foreground">还没有批改过的作业。做完一道题把答案发给 Claude，批改写回来之后会出现在这里。</p>;
  }
  // 只列出「真有批改」的板块；URL 里带了个没有批改的板块就当没筛
  const boards = BOARDS.filter((b) => answers.some((a) => a.entry.board === b.key));
  const active = filter && boards.some((b) => b.key === filter) ? filter : null;
  const shown = active ? answers.filter((a) => a.entry.board === active) : answers;
  const redone = answers.filter((a) => a.redos.length > 0).length;
  const chip = "rounded-full border px-3 py-1 text-sm transition-colors";
  const on = { background: BLUE_MAIN.bg, borderColor: BLUE_MAIN.accent, color: BLUE_MAIN.text };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => onFilter(null)} className={chip} style={active === null ? on : undefined}>
          全部 {answers.length}
        </button>
        {boards.map((b) => (
          <button key={b.key} onClick={() => onFilter(b.key)} className={chip} style={active === b.key ? on : undefined}>
            {b.name} {answers.filter((a) => a.entry.board === b.key).length}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        每张卡先给那份批改的一句话心法，点标题看完整批改。想练表达就点「遮住再答一遍」：只留题目重写，写完再对照。
        {redone > 0 && ` ${answers.length} 道里重做过 ${redone} 道。`}
      </p>
      {shown.map((a) => (
        <AnswerCard
          key={a.entry.id}
          a={a}
          open={openId === a.entry.id}
          onToggle={() => setOpenId(openId === a.entry.id ? null : a.entry.id)}
          onRedo={() => onRedo(a.entry.id)}
        />
      ))}
    </div>
  );
}
