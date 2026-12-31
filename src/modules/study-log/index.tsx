import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BookOpen, PenLine, RotateCcw } from "lucide-react";
import { PAGE } from "@/lib/ui";
import { todayStr } from "@/lib/dates";
import { useSubPath } from "@/lib/hashRoute";
import { type AppModule } from "../types";
import { createEntry, getEntry, listAllEntries, updateEntry, type Board, type Entry } from "./data";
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

/** 写回的补丁：直接给一份；或者给一个函数，等拿到库里最新的那一条再算（补丁要在旧值上叠加时用这种） */
type EntryPatchArg = Record<string, unknown> | ((fresh: Entry) => Record<string, unknown>);
/** 真正写进库的那几列 */
type EntryCols = { body?: string | null; status?: string | null; meta?: string };

/**
 * 把一份补丁写进一条内容。特殊键 `__body` 写 body 列、`status` 写 status 列，其余并进 meta。
 *
 * ⚠️ **先从库里重读这一条，再在它上面合并**（2027-01-01，同代码题的 `saveWork`）：
 * 原来拿页面 state 里的 meta 整份写回，而后台同步拉到新数据时刻意不刷新视图——
 * 于是别的设备刚记的复习、Claude 刚写进来的 `homework`／`fb`，会被这台设备上的一次「标看完」盖回去。
 * 现在只有补丁里点名的那几个键会变，别的键一律以库里的为准。
 *
 * 返回库里现在的这一条（`wrote`＝这次有没有真的写）；这条已经不在了返回 `gone`。页面拿它更新自己的 state。
 */
type WriteResult = { gone: true } | { gone: false; entry: Entry; wrote: boolean };
async function writeEntryPatch(id: string, arg: EntryPatchArg): Promise<WriteResult> {
  const fresh = await getEntry(id);
  if (!fresh) return { gone: true };
  const patch = typeof arg === "function" ? arg(fresh) : arg;
  const cols: EntryCols = {};
  const metaPatch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === "__body") cols.body = v as string | null;
    else if (k === "status") cols.status = v as string | null;
    else metaPatch[k] = v;
  }
  if (Object.keys(metaPatch).length > 0) {
    /**
     * 记下「哪天做完的」（`meta.doneOn`）——今日进度按它归属，见 todayProgress。
     * ⚠️ 判据是**完成状态是否由未完成翻成完成**，而不是"有没有点标看完"：
     * 这样三种完成方式（手动标看完 / 默写够遍数 / 交作业被批改）全都自动记上日期，
     * 不用在每个入口各写一遍（漏一个就会有条目永远算不进当天进度）。
     * 取消完成时清掉它，免得下次重新完成还挂着旧日期。
     * ⚠️ 「之前完成没有」也看库里重读的那份，不看页面上的。
     */
    const was = entryDone(fresh);
    const probe = entryDone({ ...fresh, meta: withMeta(fresh, metaPatch) });
    if (!was && probe) metaPatch.doneOn = todayStr();
    else if (was && !probe) metaPatch.doneOn = null;
    cols.meta = withMeta(fresh, metaPatch);
  }
  if (Object.keys(cols).length === 0) return { gone: false, entry: fresh, wrote: false };
  await updateEntry(id, cols);
  return { gone: false, entry: { ...fresh, ...cols }, wrote: true };
}

/**
 * 写回要**一个一个来**：单词复习里同一条内容的几个词会连着过，每次都是「重读 → 叠加 → 写回」，
 * 两次同时跑会读到同一份旧值，后写的把先写的那个词盖掉。
 * 放在模块顶层而不是组件里：页面被同步重挂的那一刻，上一个实例没写完的也还排在同一条队里。
 */
let patchQueue: Promise<void> = Promise.resolve();

function Page() {
  const [all, setAll] = useState<Entry[]>([]);
  // 答案集是带着子路径直接进来的页：库没读完前不能把「空」当成「没有批改」渲染出去
  const [loaded, setLoaded] = useState(false);
  // 库没读出来：和「真的一条都没有」是两回事，要说出来（否则下面各处会永远停在「加载中…」）
  const [loadFailed, setLoadFailed] = useState(false);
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
    Promise.all([listAllEntries(), getActiveBoards().catch(() => new Set<Board>(CORE_BOARDS))])
      .then(([a, act]) => {
        setAll(a);
        setActive(act);
        setLoadFailed(false);
        setLoaded(true);
      })
      .catch((err) => {
        // 读失败也要放行：不然各处一直「加载中…」，她分不清是慢还是坏了。页面顶上会说一句
        console.error("[日日学] 读库失败", err);
        setLoadFailed(true);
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
  /**
   * 改一条内容（合并规则见 writeEntryPatch）。排队执行，写进库之后才更新页面：
   * 页面上显示的就是库里真有的，不会出现「看着存了其实没存上」。
   * 补丁要在旧值上叠加（往数组里加一条之类）的，传函数形式，拿库里最新的那条算。
   * 返回「这次写进去了没有」：要紧的调用方（遮住重做）拿它决定清不清草稿。
   */
  function patchEntry(id: string, patch: EntryPatchArg): Promise<boolean> {
    const run = patchQueue.then(async () => {
      const res = await writeEntryPatch(id, patch);
      if (res.gone) {
        // 这条已经不在了（别的设备删了、同步拉到了但页面没刷新）：从页面上拿掉，免得点了没反应
        setAll((a) => a.filter((e) => e.id !== id));
        return false;
      }
      // 没写的（补丁是空的：别的设备今天已经复习过这条）也换成库里最新的那份，
      // 否则那张复习卡显示通过了却一直留在列表里
      const now = res.entry;
      setAll((a) => a.map((e) => (e.id === id ? now : e)));
      return res.wrote;
    });
    // 一次失败不能卡住后面排着的；失败本身留在控制台
    patchQueue = run.then(
      () => undefined,
      (err) => console.error("[日日学] 没存上", id, err),
    );
    return run.catch(() => false);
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

      {loadFailed && <p className="mb-3 text-sm text-amber-700">内容没读出来，刷新试试。</p>}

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
            onSave={async (text) => {
              // 往 meta.redo 里追加一版：基于库里最新的那条算，别的设备刚存的那一版不会被顶掉
              const ok = await patchEntry(redoAnswer.entry.id, (fresh) => redoPatch(fresh, text, todayStr()));
              // 存上了才翻到对照页；没存上留在原地，写的字还在框里
              if (ok) nav(["redo", redoAnswer.entry.id, "done"]);
              return ok;
            }}
            onAgain={() => nav(["redo", redoAnswer.entry.id])}
            onBack={() => nav(["answers"])}
          />
        ) : (
          <p className="text-sm text-muted-foreground">这条还没有批改过的作业，没法重做。回答案集挑一道。</p>
        ))}

      {/* ⚠️ 等库读完再渲染：单词复习的队列只在打开那一刻取一次（WordReview），
          首帧拿到的是空数组就定格成「到期 0 个」——刷新、从总览点进来、同步重挂都会中。 */}
      {board === "review" &&
        (loaded ? (
          <ReviewBoard
            entries={used}
            onPass={(id, stats) => {
              // 复习记录是往 meta.revs 里追加：基于库里最新的那条算（函数形式），不拿页面上的旧值
              void patchEntry(id, (fresh) => passPatch(fresh, rvToday, stats));
            }}
            onWordPass={(card, stats) => {
              // 单词进度写回它所属精读条目的 meta.wordSrs（不建新表）。
              // 同一条目的多个词会连着过，每次都要基于上一次叠加后的 wordSrs——
              // 所以用函数形式（重读库里最新的那条再算），而且 patchEntry 是排队一个一个写的。
              // 今天已经记过的词 wordPassPatch 返回空补丁，writeEntryPatch 见空就不写。
              void patchEntry(card.entryId, (fresh) => wordPassPatch(fresh, card.en, rvToday, stats));
            }}
          />
        ) : (
          <p className="text-sm text-muted-foreground">加载中…</p>
        ))}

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
