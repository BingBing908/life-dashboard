/** 一条内容的正文渲染：RichText（行内标记 + [[术语]] 弹层）和 EntryDoc（整条卡片）。 */
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { CARD, READ_BODY, READ_TITLE } from "@/lib/ui";
import { type Entry } from "./data";
import { ReviewTrack } from "./ReviewTrack";
import { type ArtAtt, type Word, type WordAtt } from "./grading";
import { entryDone, gradedByHomework, needsDictation } from "./entryState";
import { MyNote, NoteButton } from "./MyNote";
import { ArticleDictation, Blurred, WordBook, WordDictation } from "./Dictation";

/** 一条学习内容（只展示，不可删，防误删）。body 支持轻量标记：[[术语]] 释义、`**加粗**`、`!!标红!!`、`!!!红+粗!!!`。 */
/** 富文本行内渲染（正文 + 练笔「作业」小框共用，重复即抽组件）：
 *  [[术语]]=点开释义 / **幼圆加粗** / !!红字!! / !!!红字加粗!!! / 链接。
 *  ⚠️ 每个标记要在同一行内（!!…!! 里不能有换行）。 */
export function RichText({
  text,
  accent,
  term,
  setTerm,
}: {
  text: string;
  accent: string;
  term: string | null;
  setTerm: (t: string | null) => void;
}) {
  const parts = text.split(/(\[\[[^\]]+\]\]|!!!.+?!!!|\*\*.+?\*\*|!!.+?!!|https?:\/\/[^\s，。；、）)】"'」]+)/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = p.match(/^\[\[([^\]]+)\]\]$/);
        if (m) {
          const t = m[1];
          const active = term === t;
          return (
            <button
              key={i}
              onClick={() => setTerm(active ? null : t)}
              className="font-medium"
              style={{ color: accent, borderBottom: `1.5px dotted ${accent}`, background: active ? accent + "18" : "transparent" }}
            >
              {t}
            </button>
          );
        }
        if (/^https?:\/\//.test(p)) {
          return (
            <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all underline decoration-dotted underline-offset-2" style={{ color: accent }}>
              {p.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}{p.replace(/^https?:\/\/(www\.)?/, "").length > 40 ? "…" : ""}
            </a>
          );
        }
        const rb = p.match(/^!!!([\s\S]+)!!!$/);
        if (rb) return <strong key={i} className="font-semibold text-red-600">{rb[1]}</strong>;
        const b = p.match(/^\*\*([\s\S]+)\*\*$/);
        if (b) return <strong key={i} className="font-semibold text-foreground">{b[1]}</strong>;
        const r = p.match(/^!!([\s\S]+)!!$/);
        if (r) {
          // !!…!! 里允许再嵌 **粗体**（批改的心法常这么写）；不拆的话星号会原样露出来
          return (
            <span key={i} className="text-red-600">
              {r[1].split(/(\*\*.+?\*\*)/g).map((s, j) => {
                const bb = s.match(/^\*\*(.+)\*\*$/);
                return bb ? <strong key={j} className="font-semibold">{bb[1]}</strong> : s;
              })}
            </span>
          );
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

export function EntryDoc({ entry, accent, onPatch }: { entry: Entry; accent: string; onPatch?: (id: string, patch: Record<string, unknown>) => void }) {
  const [term, setTerm] = useState<string | null>(null);
  const [dict, setDict] = useState(false);
  const [noting, setNoting] = useState(false);
  /**
   * 术语释义框在卡片最底下（正文/作业/配图之后），长文里点一个靠上的 [[词]]
   * 很可能弹在屏幕外 ⇒ 看起来像「点了没反应」。所以点开时把它滚进视野。
   * ⚠️ 用 block:"nearest"：已经看得见就一动不动，只在真的看不见时滚最小距离。
   */
  const glossRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (term) glossRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [term]);
  let meta: Record<string, unknown> = {};
  try {
    meta = entry.meta ? JSON.parse(entry.meta) : {};
  } catch {
    meta = {};
  }
  const glossary = (meta.glossary as Record<string, string>) ?? {};
  const image = meta.image as string | undefined;
  const homework = typeof meta.homework === "string" ? (meta.homework as string) : null;
  // 古诗 / 英语谚语支持默写（复用文章默写；默写时把原文高糊防偷看）
  const artAtt = (meta.artAtt as ArtAtt[]) ?? [];
  const isEnProverb = entry.board === "english" && entry.kind === "谚语";
  const canDictate = (entry.kind === "古诗" || isEnProverb) && !!entry.body && !!onPatch;
  // 只默写「本体」：优先 meta.recite；古诗抽【原诗】段；英语谚语取第一行（英文那句）；都没有才退回整段
  const poemMatch = (entry.body ?? "").match(/【原诗】([\s\S]*?)(?=\n*【|$)/);
  const firstLine = (entry.body ?? "").split("\n")[0].trim();
  const dictTarget =
    (meta.recite as string) ||
    (poemMatch ? poemMatch[1].trim() : isEnProverb ? firstLine : (entry.body ?? ""));
  // 要默写的（古诗/精读/英语谚语）＝默写过才算看完，只读显示；其余＝手动标
  const dictKind = needsDictation(entry);
  const dictLabel = entry.kind === "古诗" ? "默写这首" : "默写这句";
  const done = entryDone(entry);
  const myNote = (meta.myNote as string | undefined) ?? "";
  /**
   * 单词本（meta.words）——⚠️ **不是只有「精读文章」才配生词本**（2026-09-22 Rosie：
   * 「日日学英语里的生词本怎么还是没有，做生词本呀」）。
   * 起因：AI 短文刻意用 kind「地道表达」避开五遍默写（新配方要的是阅读不是默写），
   * 可单词本面板原先只长在 `ReadingCard`（kind==='精读文章'）上，EntryDoc 压根不读 words，
   * 于是我把 12 个生词写进了 meta.words 却一个都没显示出来。
   * 现在：**任何条目只要 meta.words 非空就出单词本**，复用同一个 WordBook（可增删、可默写单词）。
   * ⚠️ 这里的默写**不参与 done 判定**（「地道表达」仍是手动标看完）——别把阅读条目
   * 变成非默写不能收工，那正是这条新配方要避开的负担。
   */
  const words = (meta.words as Word[] | undefined) ?? [];
  const wordAtt = (meta.wordAtt as WordAtt[] | undefined) ?? [];
  const [wordMode, setWordMode] = useState<"none" | "word" | "article">("none");
  return (
    <div className={cn("group", CARD, done && "opacity-70")}>
      {/* ⚠️ 这一行必须能折：窄屏上「徽标 + 标题 + 加备注 + 标看完」挤不下，
          不折的话标题被压成竖排一行一个字、「标看完」整个溢出到屏幕外点不到
          （2026-10-27 实机 360px 量到：按钮组被压成 75px，内容宽 141px）。
          `min-w-[7rem]` 给标题兜底，`shrink-0` 保住按钮组。 */}
      <div className="flex flex-wrap items-center gap-2">
        {entry.kind && (
          <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={{ background: accent + "22", color: accent }}>
            {entry.kind}
          </span>
        )}
        {entry.title && <span className={cn(READ_TITLE, "min-w-[7rem] flex-1")}>{entry.title}</span>}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {/* 备注入口放这里（跟「标看完」并排）——长文滚不到底，入口必须在顶上，见 MyNote 注释 */}
          {onPatch && <NoteButton note={myNote} accent={accent} onOpen={() => setNoting(true)} />}
          {/* 手动「标看完」只留给**没有练习题**、也不用默写的内容（成语/谚语/普通新闻/历史…）。
              带练习题的改成「交作业后算完成」，见 gradedByHomework——包括语文练笔、PM 概念课/
              产品拆解，以及**任何 `meta.exercise === true` 的条目**（AI 新闻/术语卡偶尔带一道题）。 */}
          {onPatch && !dictKind && !gradedByHomework(entry, meta) && (
            <button
              onClick={() => onPatch(entry.id, { done: !done })}
              className={cn(
                "shrink-0 rounded-full px-2.5 py-0.5 text-xs transition-colors",
                done ? "bg-emerald-500 text-white" : "border text-muted-foreground hover:bg-accent",
              )}
            >
              {done ? "✓ 已看完" : "标看完"}
            </button>
          )}
          {dictKind && (
            <span
              className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs", done ? "bg-emerald-500 text-white" : "border text-muted-foreground")}
              title="默写过≥1遍才算看完"
            >
              {done ? "✓ 已默写" : "默写后算看完"}
            </span>
          )}
          {!dictKind && gradedByHomework(entry, meta) && (
            <span
              className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs", done ? "bg-emerald-500 text-white" : "border text-muted-foreground")}
              title="把答案发我、批改写进这条的作业框后，自动算完成"
            >
              {done ? "✓ 已批改" : "交作业后算完成"}
            </span>
          )}
        </div>
      </div>
      {/* 正文；带生词本时右侧并排一栏（窄屏自动堆叠），版式同英语精读卡 */}
      {entry.body &&
        (words.length > 0 ? (
          <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_210px]">
            <div className="min-w-0">
              <Blurred active={canDictate && dict}>
                <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>
                  <RichText text={entry.body} accent={accent} term={term} setTerm={setTerm} />
                </p>
              </Blurred>
            </div>
            <WordBook
              words={words}
              wordAtt={wordAtt}
              dictated={wordAtt.length >= 1}
              mode={wordMode}
              onSetMode={setWordMode}
              onWords={(w) => onPatch?.(entry.id, { words: w })}
              accent={accent}
            />
          </div>
        ) : (
          <Blurred active={canDictate && dict}>
            <p className={cn("mt-2 whitespace-pre-wrap text-foreground/90", READ_BODY)}>
              <RichText text={entry.body} accent={accent} term={term} setTerm={setTerm} />
            </p>
          </Blurred>
        ))}
      {wordMode === "word" && onPatch && (
        <WordDictation
          words={words}
          attempts={wordAtt}
          accent={accent}
          onSave={(a) => onPatch(entry.id, { wordAtt: [...wordAtt, a].slice(-3) })}
        />
      )}
      {/* 她的备注：紧跟正文（长文里也一眼能找到），编辑状态由顶部那枚按钮开 */}
      {onPatch && (
        <MyNote note={myNote} accent={accent} editing={noting} setEditing={setNoting} onSave={(v) => onPatch(entry.id, { myNote: v })} />
      )}
      {homework && (
        <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: accent, background: accent + "0e" }}>
          <p className="mb-1.5 text-xs font-medium" style={{ color: accent }}>作业</p>
          <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>
            <RichText text={homework} accent={accent} term={term} setTerm={setTerm} />
          </p>
        </div>
      )}
      {image && <img src={image} alt="配图" className="mt-2 w-full max-w-xl rounded-md border" />}
      {/* 复习曲线：只有会进复习队列的内容（古诗）才画，组件内部自己判断 */}
      <ReviewTrack entry={entry} accent={accent} />
      {term && glossary[term] && (
        <div ref={glossRef} className={cn("mt-2 rounded-md border p-2.5", READ_BODY)} style={{ background: accent + "12", borderColor: accent + "44" }}>
          <p className="mb-1 font-medium" style={{ color: accent }}>{term}</p>
          <p className="whitespace-pre-wrap text-foreground/85">{glossary[term]}</p>
        </div>
      )}
      {canDictate && (
        <div className="mt-2">
          <button onClick={() => setDict((v) => !v)} className="rounded-md px-2.5 py-1 text-xs text-primary-foreground" style={{ background: accent }}>
            {dict ? "收起默写" : `${dictLabel}${artAtt.length ? ` (${artAtt.length}/3)` : ""}`}
          </button>
          {dict && (
            <ArticleDictation
              article={dictTarget}
              attempts={artAtt}
              accent={accent}
              onSave={(a) => onPatch!(entry.id, { artAtt: [...artAtt, a].slice(-3) })}
            />
          )}
        </div>
      )}
    </div>
  );
}
