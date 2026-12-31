/** 遮住重做：只留题目重写一遍，写完和当时的批改对照。 */
import { useState } from "react";
import { cn } from "@/lib/utils";
import { CARD, READ_BODY, READ_TITLE, TWO_COL } from "@/lib/ui";
import { type Answer } from "./answers";
import { BLUE_MAIN, BOARDS } from "./boardCfg";
import { RichText } from "./EntryDoc";

/**
 * 重做草稿存在这台设备的 localStorage 里（key 带条目 id）。
 * ⚠️ 不能只放组件 state：云同步拉到新数据会 `key={syncTick}` 整个视图重挂，
 *   一段写了十分钟的回答就没了；刷新、误触后退也一样。提交后清掉。
 * ⚠️ 草稿**不进云端**（没提交的半成品没必要跨设备），提交的那一版才写进 meta.redo。
 */
const redoDraftKey = (id: string) => `pwt-redo-draft:${id}`;

function readRedoDraft(id: string): string {
  try {
    return localStorage.getItem(redoDraftKey(id)) ?? "";
  } catch {
    return "";
  }
}

function writeRedoDraft(id: string, v: string) {
  try {
    if (v) localStorage.setItem(redoDraftKey(id), v);
    else localStorage.removeItem(redoDraftKey(id));
  } catch {
    /* 存不下（隐私模式／配额满）就只留在内存里，不影响她继续写 */
  }
}

/**
 * 遮住重做（`#/study-log/redo/<条目id>[/done]`，2026-12-23）。
 *
 * 两个阶段，**阶段在 URL 里**（铁律 3，刷新不丢）：
 *  - 写：左边题目（条目正文原样），右边输入框；当时的回答、批改、示范改写一概不出现。
 *  - 对照（`/done`）：左边这次写的，右边当时的整份批改。
 *
 * ⚠️ 「题目」＝条目的 body 原样。各板块的题目小节名并不统一（今天的题／轮到你／今天的思考题／
 *   没有小节名），所以**不去抽「题目那一节」**——抽错了就是她对着半道题答。
 * ⚠️ 顶层组件（含 textarea，嵌进 Page 会每敲一字失焦）。调用方用 `key={条目id}` 保证换题时草稿重读。
 * ⚠️ 调用方必须等库读完才渲染它（草稿只取一次初值，同全站草稿型输入那条规矩）。
 */
export function RedoPage({
  a,
  done,
  onSave,
  onAgain,
  onBack,
}: {
  a: Answer;
  done: boolean;
  /** 返回存上了没有：存上了才清草稿 */
  onSave: (text: string) => Promise<boolean>;
  onAgain: () => void;
  onBack: () => void;
}) {
  const [term, setTerm] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => readRedoDraft(a.entry.id));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const cfg = BOARDS.find((b) => b.key === a.entry.board);
  const pal = cfg?.c ?? BLUE_MAIN;
  const last = a.redos.length > 0 ? a.redos[a.redos.length - 1] : null;
  // 带着 /done 进来但一版都没有（手敲的 URL）⇒ 当成还没写
  const compare = done && last !== null;
  const label = "mb-1.5 text-xs font-medium";
  const body = cn("whitespace-pre-wrap text-foreground/90", READ_BODY);

  /** ⚠️ 先存、存上了再清草稿：原来先清再存，没存上（这条被删了、写库出错）时写的那段就找不回来了 */
  async function submit() {
    const v = draft.trim();
    if (!v || saving) return;
    setSaving(true);
    setFailed(false);
    const ok = await onSave(v).catch(() => false);
    setSaving(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    writeRedoDraft(a.entry.id, "");
    setDraft("");
    setTerm(null);
  }

  const gloss =
    term && a.glossary[term] ? (
      <div className={cn("mt-2 rounded-md border p-2.5", READ_BODY)} style={{ borderColor: pal.accent + "55", background: pal.accent + "0e" }}>
        <p className="mb-1 font-medium" style={{ color: pal.accent }}>{term}</p>
        <p className="whitespace-pre-wrap text-foreground/85">{a.glossary[term]}</p>
      </div>
    ) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={{ background: pal.accent + "22", color: pal.sub }}>
          {cfg?.name ?? a.entry.board}
          {a.entry.kind ? ` · ${a.entry.kind}` : ""}
        </span>
        <span className={cn(READ_TITLE, "order-last min-w-[7rem] flex-1 basis-full sm:order-none sm:basis-0")}>{a.entry.title ?? "（无标题）"}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {a.entry.entry_date}
          {a.grade && <span>当时 {a.grade}</span>}
        </span>
      </div>

      {compare && last ? (
        <div className={cn(TWO_COL, "items-start gap-4")}>
          <div className={cn(CARD, "min-w-0")}>
            <p className={label} style={{ color: pal.accent }}>这次写的 · {last.on}</p>
            <p className={body}>{last.text}</p>
            {last.fb && (
              <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: pal.accent, background: pal.accent + "0e" }}>
                <p className={label} style={{ color: pal.accent }}>Claude 的点评</p>
                <p className={body}>
                  <RichText text={last.fb} accent={pal.accent} term={term} setTerm={setTerm} />
                </p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button onClick={onBack} className="rounded-md px-3 py-1.5 text-sm text-primary-foreground" style={{ background: pal.accent }}>
                回答案集
              </button>
              <button onClick={onAgain} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">
                再答一遍
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">想让 Claude 批这一版：跟他说「批一下我重做的这道」就行，这里写的他读得到。</p>
          </div>
          <div className={cn(CARD, "min-w-0")}>
            <p className={label} style={{ color: pal.accent }}>当时的回答和批改{a.grade ? ` · ${a.grade}` : ""}</p>
            <p className={body}>
              <RichText text={a.homework} accent={pal.accent} term={term} setTerm={setTerm} />
            </p>
            {gloss}
          </div>
        </div>
      ) : (
        <div className={cn(TWO_COL, "items-start gap-4")}>
          <div className={cn(CARD, "min-w-0")}>
            <p className={label} style={{ color: pal.accent }}>题目和当时的材料</p>
            {a.entry.body ? (
              <p className={body}>
                <RichText text={a.entry.body} accent={pal.accent} term={term} setTerm={setTerm} />
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">这条没有正文，照标题答。</p>
            )}
            {gloss}
          </div>
          {/* 宽屏：输入框吸在右栏顶上，左边题目再长也不用来回滚；窄屏：排在题目下面 */}
          <div className={cn(CARD, "min-w-0 lg:sticky lg:top-4")}>
            <p className={label} style={{ color: pal.accent }}>再答一遍</p>
            <p className="mb-2 text-sm text-muted-foreground">
              当时的回答、批改和示范改写都先遮着，写完再对照。
              {last && ` 这道重做过 ${a.redos.length} 次，最近 ${last.on}。`}
            </p>
            <textarea
              rows={12}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                writeRedoDraft(a.entry.id, e.target.value);
              }}
              placeholder="不翻旧答案，按现在的理解重新写一遍…"
              className={cn("w-full resize-y rounded-lg border p-2.5 outline-none", READ_BODY)}
              style={{ borderColor: pal.accent + "66", background: pal.accent + "08" }}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={submit}
                disabled={!draft.trim() || saving}
                className="rounded-md px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-40"
                style={{ background: pal.accent }}
              >
                写完了，对照
              </button>
              <span className="text-xs text-muted-foreground">
                {failed ? "没存上，写的字还在。刷新页面再试一次。" : "草稿自动存在这台设备上，刷新不丢"}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
