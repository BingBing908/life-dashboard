import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BookOpen, PenLine, RotateCcw } from "lucide-react";
import { PAGE } from "@/lib/ui";
import { todayStr } from "@/lib/dates";
import { useSubPath } from "@/lib/hashRoute";
import { type AppModule } from "../types";
import { createEntry, listAllEntries, updateEntry, type Board, type Entry } from "./data";
import { listAnswers, redoPatch } from "./answers";
import { dueWords, wordPassPatch } from "./wordReview";
import { NceBoard } from "./nce/NceBoard";
import { NCE_KIND } from "./nce/unit";
import { CORE_BOARDS, getActiveBoards, inUse, setBoardActive } from "./boards";
import { CodeBoard } from "./code/CodeBoard";
import { passPatch, reviewQueue } from "./review";
import { BLUE_MAIN, BOARDS, BOARD_KEYS, REVIEW_CFG } from "./boardCfg";
import { entryDone, todayProgress, withMeta } from "./entryState";
import { Landing, ProgressRing } from "./Landing";
import { AnswerBook } from "./AnswerBook";
import { RedoPage } from "./RedoPage";
import { ReviewBoard } from "./ReviewBoard";
import { EnglishBoard, LearningBoard } from "./BoardViews";

function Card() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    listAllEntries()
      .then((es) => setN(es.filter((e) => e.kind !== "note" && !["book", "movie", "project"].includes(e.board)).length))
      .catch(() => setN(0));
  }, []);
  return <p className="text-sm text-muted-foreground">{n === null ? "加载中…" : `共 ${n} 条`}</p>;
}

function Page() {
  const [all, setAll] = useState<Entry[]>([]);
  // 答案集是带着子路径直接进来的页：库没读完前不能把「空」当成「没有批改」渲染出去
  const [loaded, setLoaded] = useState(false);
  // 在用的板块（其余的折叠起来，见 boards.ts）
  const [active, setActive] = useState<Set<Board>>(() => new Set(CORE_BOARDS));
  // 位置全进 URL：#/study-log/<板块>，书籍再多一段 #/study-log/book/<书id>
  // ——板块和「翻开的那本书」刷新都不丢（她原话：老是一刷新就回外面了）
  const [sub, nav] = useSubPath("study-log");
  const board = BOARD_KEYS.includes(sub[0]) ? (sub[0] as Board) : null;
  // 答案集不是板块（不进 BOARD_KEYS / Board 类型），单独一个子路径：#/study-log/answers[/<板块>]
  const isAnswers = sub[0] === "answers";
  // 遮住重做：#/study-log/redo/<条目id>[/done]，同样不是板块
  const isRedo = sub[0] === "redo";

  const setBoard = useCallback(
    (b: Board | null) => nav(b ? [b] : []),
    [nav],
  );

  const reload = useCallback(() => {
    // 两样一起读完再渲染：先出题目后出「在用板块」会让复习条数闪一下
    Promise.all([listAllEntries(), getActiveBoards().catch(() => new Set<Board>(CORE_BOARDS))]).then(([a, act]) => {
      setAll(a);
      setActive(act);
      setLoaded(true);
    });
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);

  const cfg = board ? (board === "review" ? REVIEW_CFG : BOARDS.find((b) => b.key === board)!) : null;
  const rvToday = todayStr();
  // 复习待办数：**今天排给她的**条数（封顶之后的，见 reviewQueue），不是全部到期数；通过一条即减一
  // 收起来的板块不排复习（inUse），恢复之后自动回来
  const used = inUse(all, active);
  const reviewCount = reviewQueue(used, rvToday).shown.length;
  // 单词是另一条队列（进度存在精读条目的 meta.wordSrs 里），按钮上分开显示
  const wordDue = dueWords(all, rvToday).length;
  // 答案集入口上的数字：被批改过的条目数（单一来源 listAnswers，别在这儿另数一遍）
  const answerCount = listAnswers(all).length;
  // 重做的是哪一道：只能是「有批改」的条目（没批改就没有可对照的东西）
  const redoAnswer = isRedo ? (listAnswers(all).find((a) => a.entry.id === sub[1]) ?? null) : null;

  async function addLearning(kind: string, title: string, body: string) {
    const e = await createEntry({ board: board!, kind, entry_date: todayStr(), title, body });
    setAll((a) => [e, ...a]);
  }
  /* addBook / addMovie / addNote 已随书影一起搬去 `modules/bookshelf`（2026-09-01）。
     数据还在同一张 study_entries 表里，只是入口独立了。 */
  /** patch: 特殊键 __body 写 body 列；其余并进 meta（status/finish_date 特判） */
  async function patchEntry(id: string, patch: Record<string, unknown>) {
    const cur = all.find((e) => e.id === id);
    if (!cur) return;
    const dbPatch: Record<string, unknown> = {};
    const metaPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (k === "__body") dbPatch.body = v;
      else if (k === "status") dbPatch.status = v;
      else metaPatch[k] = v;
    }
    if (Object.keys(metaPatch).length > 0) {
      /**
       * 记下「哪天做完的」（`meta.doneOn`）——今日进度按它归属，见 todayProgress。
       * ⚠️ 判据是**完成状态是否由未完成翻成完成**，而不是"有没有点标看完"：
       * 这样三种完成方式（手动标看完 / 默写够遍数 / 交作业被批改）全都自动记上日期，
       * 不用在每个入口各写一遍（漏一个就会有条目永远算不进当天进度）。
       * 取消完成时清掉它，免得下次重新完成还挂着旧日期。
       */
      const probe = entryDone({ ...cur, meta: withMeta(cur, metaPatch) });
      if (!entryDone(cur) && probe) metaPatch.doneOn = todayStr();
      else if (entryDone(cur) && !probe) metaPatch.doneOn = null;
      dbPatch.meta = withMeta(cur, metaPatch);
    }
    setAll((a) => a.map((e) => (e.id === id ? { ...e, ...("body" in dbPatch ? { body: dbPatch.body as string } : {}), ...("status" in dbPatch ? { status: dbPatch.status as string } : {}), ...("meta" in dbPatch ? { meta: dbPatch.meta as string } : {}) } : e)));
    await updateEntry(id, dbPatch);
  }
  /* del() 也随书影搬去了 bookshelf——日日学这边的条目是我推进来的、只读不删
     （EntryDoc 刻意「只展示不可删，防误删」），所以这里不再需要删除函数。 */

  const boardEntries = board ? all.filter((e) => e.board === board) : [];
  // 板块页头部的圆环统计（2026-09-19 Rosie：「每个科目的主界面里都有一个圆环进度统计」）：
  // 环＝累计看完/全部（今日的环首页格子上已经有，这里给纵深），旁注今日进度
  const boardReal = boardEntries.filter((e) => e.kind !== "note");
  const boardDone = boardReal.filter(entryDone).length;
  // 同首页格子共用一套口径（按标完的日子归属，含补完的欠账），见 todayProgress
  const boardTp = todayProgress(boardReal, todayStr());

  return (
    <div className={PAGE}>
      {/* ⚠️ 窄屏要能折，否则「产品经理」这种四字标题会被 hint 和右边的环挤成竖排 */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {/* 返回顶层只调 setBoard(null)：nav([]) 一次把板块和书 id 一起清掉。
            别再补 setOpenBookId(null)，那会 nav(["book"]) 反而跳进书籍板块。 */}
        {(board || isAnswers) && (
          <button onClick={() => setBoard(null)} className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> 日日学
          </button>
        )}
        {isRedo && (
          <button onClick={() => nav(["answers"])} className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> 答案集
          </button>
        )}
        <h1 className="shrink-0 text-2xl font-semibold" style={{ color: isAnswers || isRedo ? BLUE_MAIN.text : cfg?.c.text }}>
          {isRedo ? "遮住重做" : isAnswers ? "答案集" : cfg ? cfg.name : "日日学"}
        </h1>
        {isAnswers && <span className="hidden text-sm text-muted-foreground sm:inline">批改过的作业都在这里，要用之前翻这一页</span>}
        {/* hint 是一次性的说明，手机上让位给标题和进度环 */}
        {cfg && <span className="hidden text-sm text-muted-foreground sm:inline">{cfg.hint}</span>}
        {board && board !== "review" && board !== "code" && board !== "english" && cfg && (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <ProgressRing done={boardDone} total={boardReal.length} accent={cfg.c.accent} />
            <span className="text-xs leading-snug" style={{ color: cfg.c.sub }}>
              累计看完
              <br />
              今日 {boardTp.total > 0 ? `${boardTp.done}/${boardTp.total}` : "无新内容"}
              {boardTp.backfilled > 0 && (
                <>
                  <br />
                  补旧 {boardTp.backfilled}
                </>
              )}
            </span>
          </span>
        )}
        {!board && !isAnswers && !isRedo && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
          {answerCount > 0 && (
            <button
              onClick={() => nav(["answers"])}
              className="flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-sm transition-colors"
              style={{ borderColor: BLUE_MAIN.accent, color: BLUE_MAIN.text, background: BLUE_MAIN.bg }}
              title="所有被批改过的作业：分数 + 一句话心法，点开看完整批改"
            >
              <PenLine className="size-4" /> 答案集 ({answerCount})
            </button>
          )}
          <button
            onClick={() => setBoard("review")}
            className="flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-sm transition-colors"
            style={{ borderColor: REVIEW_CFG.c.accent, color: REVIEW_CFG.c.text, background: REVIEW_CFG.c.bg }}
            title="按 1/2/4/8/15 天间隔复习在用的板块，收起来的不排"
          >
            <RotateCcw className="size-4" /> 复习
            {reviewCount > 0 || wordDue > 0
              ? ` (${[reviewCount > 0 && `${reviewCount} 条`, wordDue > 0 && `${wordDue} 词`]
                  .filter(Boolean)
                  .join(" · ")})`
              : ""}
          </button>
          </span>
        )}
      </div>

      {!board && !isAnswers && !isRedo && (
        <Landing
          entries={all}
          active={active}
          onOpen={setBoard}
          onToggle={(b, on) => {
            const next = new Set(active);
            if (on) next.add(b);
            else next.delete(b);
            setActive(next);
            void setBoardActive(b, on);
          }}
        />
      )}

      {board === "code" && (
        <CodeBoard
          entries={all}
          loaded={loaded}
          openId={sub[1] ?? null}
          onOpen={(id) => nav(id ? ["code", id] : ["code"])}
          onSaved={(id, p) => setAll((a) => a.map((e) => (e.id === id ? { ...e, ...p } : e)))}
        />
      )}

      {isAnswers &&
        (loaded ? (
          <AnswerBook
            entries={all}
            filter={sub[1] ?? null}
            onFilter={(b) => nav(b ? ["answers", b] : ["answers"])}
            onRedo={(id) => nav(["redo", id])}
          />
        ) : (
          <p className="text-sm text-muted-foreground">加载中…</p>
        ))}

      {isRedo &&
        (!loaded ? (
          <p className="text-sm text-muted-foreground">加载中…</p>
        ) : redoAnswer ? (
          <RedoPage
            key={redoAnswer.entry.id}
            a={redoAnswer}
            done={sub[2] === "done"}
            onSave={(text) => {
              patchEntry(redoAnswer.entry.id, redoPatch(redoAnswer.entry, text, todayStr()));
              nav(["redo", redoAnswer.entry.id, "done"]);
            }}
            onAgain={() => nav(["redo", redoAnswer.entry.id])}
            onBack={() => nav(["answers"])}
          />
        ) : (
          <p className="text-sm text-muted-foreground">这条还没有批改过的作业，没法重做。回答案集挑一道。</p>
        ))}

      {board === "review" && (
        <ReviewBoard
          entries={used}
          onPass={(id, stats) => {
            const e = all.find((x) => x.id === id);
            if (e) patchEntry(id, passPatch(e, rvToday, stats));
          }}
          onWordPass={(card, stats) => {
            // 单词进度写回它所属精读条目的 meta.wordSrs（不建新表）。
            // 必须用最新的 all 里那条重算——同一条目的多个词会连着过，
            // 每次都要基于上一次叠加后的 wordSrs。
            const e = all.find((x) => x.id === card.entryId);
            if (!e) return;
            const patch = wordPassPatch(e, card.en, rvToday, stats);
            if (Object.keys(patch).length > 0) patchEntry(card.entryId, patch);
          }}
        />
      )}

      {board === "english" && cfg && (
        <div className="space-y-6">
          <NceBoard
            entries={all}
            loaded={loaded}
            openId={sub[1] ?? null}
            doing={sub[2] === "do"}
            onNav={(id, doing) => nav(id ? (doing ? ["english", id, "do"] : ["english", id]) : ["english"])}
            onSaved={(id, p) => setAll((a) => a.map((e) => (e.id === id ? { ...e, ...p } : e)))}
          />
          {!sub[1] && loaded && <EnglishBoard cfg={cfg} entries={boardEntries.filter((e) => e.kind !== "note" && e.kind !== NCE_KIND)} onPatch={patchEntry} />}
        </div>
      )}

      {board && cfg && (board === "chinese" || board === "ai" || board === "history" || board === "finance" || board === "pm" || board === "fde" || board === "psych" || board === "philo" || board === "misc") && (
        <LearningBoard cfg={cfg} entries={boardEntries.filter((e) => e.kind !== "note")} onAdd={addLearning} onPatch={patchEntry} />
      )}

      {/* 书籍/电影的渲染分支已搬去 `modules/bookshelf`（2026-09-01）。
          ⚠️ 如果哪天要把它们搬回来，记得 BOARD_KEYS 也要加回 book/movie——
          现在带 `#/study-log/book` 进来会因为 BOARD_KEYS 不含它而落回首页，这是对的。 */}
    </div>
  );
}

const studyLogModule: AppModule = {
  manifest: {
    id: "study-log",
    name: "日日学",
    icon: BookOpen,
    description: "代码 / 英语 / AI，每天一点",
    defaultSize: { w: 1, h: 1 },
  },
  Card,
  Page,
};

export default studyLogModule;
