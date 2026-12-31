/** 默写的界面：单词本、单词默写、文章默写、精读五遍、精读卡。 */
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CARD, READ_BODY, READ_TITLE } from "@/lib/ui";
import { type Entry, type EntryPatch } from "./data";
import { ReviewTrack } from "./ReviewTrack";
import {
  type ArtAtt,
  type Word,
  type WordAtt,
  type WordItem,
  alignSeq,
  cnOk,
  enOk,
  shuffle,
} from "./grading";
import { appendAtt, dictState, parseMetaObj } from "./entryState";
import { MyNote, NoteButton } from "./MyNote";

/**
 * 把参考原文渲染出来、红标出「**没按顺序**对上的」字/词（中文按字、英文按词）。默写回顾复用。
 *
 * ⚠️ 判断哪些该标红，走 `alignSeq` 的 `refMatched`——**跟打分共用同一次对齐**。
 * 原来这里自己 `new Set(answer 的 token)` 查有没有，是**无序**的：
 * 她把整首诗写进「订正第 1 句」的框里时，第 1 句的字当然全在集合里 ⇒ 一个红字都标不出来，
 * 界面于是同时说「还没对，再来一遍」和「（红＝漏写/写错的）」却什么都没红——
 * 她的原话是「这个我错哪了，我看一样啊」。打分和标红必须出自同一次对齐，否则必然自相矛盾。
 *
 * ⚠️ 分词正则要跟 `tokensOf` **完全一致**（含数字），否则 token 计数错位、红标会整体串行。
 */
function renderMistakes(ref: string, answer: string) {
  const { refMatched } = alignSeq(answer, ref);
  const re = /[一-鿿]|[a-z0-9'‘’ʼ＇`´]+/gi; // 撇号的几种写法都算词内字符，和 tokensOf 里的 APOS 对齐
  const out: React.ReactNode[] = [];
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ref)) !== null) {
    if (m.index > last) out.push(<span key={`g${last}`}>{ref.slice(last, m.index)}</span>);
    const ok = refMatched[k++];
    out.push(
      ok ? (
        <span key={`w${m.index}`}>{m[0]}</span>
      ) : (
        <mark key={`w${m.index}`} className="rounded bg-red-100 px-0.5 font-medium text-red-700">{m[0]}</mark>
      ),
    );
    last = m.index + m[0].length;
  }
  if (last < ref.length) out.push(<span key="tail">{ref.slice(last)}</span>);
  return out;
}

/** 默写回顾：显示「你写的」+ 参考原文（红＝漏/错）。古诗/英语文章默写复用。 */
export function DictReview({ answer, refText, refLabel = "原文" }: { answer: string; refText?: string; refLabel?: string }) {
  return (
    <div className="mt-2 space-y-1.5 text-sm">
      <div>
        <span className="text-muted-foreground">你写的：</span>
        <span className="whitespace-pre-wrap">{answer?.trim() ? answer : "（空）"}</span>
      </div>
      {refText && (
        <div>
          <span className="text-muted-foreground">{refLabel}（红＝你漏写/写错的）：</span>
          <p className="mt-1 whitespace-pre-wrap rounded-md border bg-background p-2.5 leading-relaxed">{renderMistakes(refText, answer)}</p>
        </div>
      )}
    </div>
  );
}

/** 默写时把内容「高糊」（看不清→不会偷看）；文章和单词本复用同一个组件 */
export function Blurred({ active, children }: { active: boolean; children: React.ReactNode }) {
  return <div className={cn("transition", active && "pointer-events-none select-none blur-md")}>{children}</div>;
}

/** 单词本：可增删（会的删、缺的加）；默写时高糊；点默写单词进听写 */
export function WordBook({
  words,
  wordAtt,
  dictated,
  mode,
  onSetMode,
  onWords,
  accent,
}: {
  words: Word[];
  wordAtt: WordAtt[];
  /** 单词本自己那一份完成状态（跟文章互不影响，见 dictState） */
  dictated: boolean;
  mode: "none" | "word" | "article";
  onSetMode: (m: "none" | "word" | "article") => void;
  onWords: (w: Word[]) => void;
  accent: string;
}) {
  const [adding, setAdding] = useState(false);
  const [en, setEn] = useState("");
  const [cn, setCn] = useState("");
  function add() {
    if (!en.trim()) return;
    onWords([...words, { en: en.trim(), cn: cn.trim() }]);
    setEn(""); setCn(""); setAdding(false);
  }
  return (
    <div className="rounded-md border p-2.5" style={{ background: accent + "0d" }}>
      <p className="mb-1.5 text-xs text-muted-foreground">
        单词本 · {words.length}（生词/短语，可增删）
        {dictated && <span className="ml-1 font-medium text-emerald-600">✓ 已默写</span>}
      </p>
      <Blurred active={mode === "word"}>
        <div className="space-y-0.5">
          {words.map((w, i) => (
            <div key={i} className="group flex items-center gap-1 text-sm">
              <span className="font-medium">{w.en}</span>
              {w.cn && <span className="text-xs text-muted-foreground">{w.cn}</span>}
              <button
                className="invisible ml-auto shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
                title="删除（这个我会）"
                onClick={() => onWords(words.filter((_, idx) => idx !== i))}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </Blurred>
      {mode === "word" && <p className="mt-1 text-[11px] text-muted-foreground">默写中，单词本已模糊</p>}
      {mode !== "word" && (
        adding ? (
          <div className="mt-2 space-y-1">
            <input value={en} onChange={(e) => setEn(e.target.value)} placeholder="生词/短语" className="h-7 w-full rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-primary/40" />
            <input value={cn} onChange={(e) => setCn(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="中文意思" className="h-7 w-full rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-primary/40" />
            <div className="flex gap-1">
              <button onClick={add} className="flex-1 rounded px-2 py-1 text-xs text-primary-foreground" style={{ background: accent }}>加入</button>
              <button onClick={() => { setAdding(false); setEn(""); setCn(""); }} className="rounded border px-2 py-1 text-xs">取消</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-dashed py-1 text-xs text-muted-foreground hover:bg-accent">
            <Plus className="size-3.5" /> 加生词/短语
          </button>
        )
      )}
      {words.length > 0 && (
        <button onClick={() => onSetMode(mode === "word" ? "none" : "word")} className="mt-2 w-full rounded-md px-2 py-1 text-xs text-primary-foreground" style={{ background: accent }}>
          {mode === "word" ? "收起默写" : `默写单词${wordAtt.length ? ` (${wordAtt.length}/3)` : ""}`}
        </button>
      )}
    </div>
  );
}

/** 单词默写：英译中 → 批改 → 中译英 → 批改 → 完成本遍；三遍留存对比 */
export function WordDictation({ words, attempts, onSave, accent }: { words: Word[]; attempts: WordAtt[]; onSave: (a: WordAtt) => void; accent: string }) {
  const [order, setOrder] = useState<Word[]>(() => shuffle(words));
  const [phase, setPhase] = useState<"e2c" | "c2e">("e2c");
  const [e2c, setE2c] = useState<Record<number, string>>({});
  const [c2e, setC2e] = useState<Record<number, string>>({});
  const [gE, setGE] = useState(false);
  const [gC, setGC] = useState(false);
  const [view, setView] = useState<number | null>(null); // 看第几遍；null=正在写

  function reset() {
    setOrder(shuffle(words)); setPhase("e2c"); setE2c({}); setC2e({}); setGE(false); setGC(false); setView(null);
  }
  function finish() {
    const items: WordItem[] = order.map((w, i) => ({
      en: w.en, cn: w.cn,
      a1: e2c[i] ?? "", ok1: cnOk(e2c[i] ?? "", w.cn),
      a2: c2e[i] ?? "", ok2: enOk(c2e[i] ?? "", w.en),
    }));
    onSave({
      e2c: { c: items.filter((x) => x.ok1).length, t: order.length },
      c2e: { c: items.filter((x) => x.ok2).length, t: order.length },
      items,
    });
    reset();
  }

  const tabs = (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {attempts.map((a, i) => (
        <button key={i} onClick={() => setView(i)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", view === i ? "text-primary-foreground" : "")} style={view === i ? { background: accent, borderColor: accent } : undefined}>
          第{i + 1}遍 {a.e2c.c + a.c2e.c}/{a.e2c.t + a.c2e.t}
        </button>
      ))}
      {(
        <button onClick={() => setView(null)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", view === null ? "text-primary-foreground" : "")} style={view === null ? { background: accent, borderColor: accent } : undefined}>
          ✏️ 写{attempts.length ? "新一遍" : ""}
        </button>
      )}
    </div>
  );

  if (view !== null && attempts[view]) {
    const a = attempts[view];
    return (
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {tabs}
        <p className="text-sm">第 {view + 1} 遍：英译中 <b>{a.e2c.c}/{a.e2c.t}</b> · 中译英 <b>{a.c2e.c}/{a.c2e.t}</b></p>
        {a.items && a.items.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {a.items.map((it, i) => (
              <div key={i} className="rounded-md border bg-background px-2.5 py-1.5 text-xs">
                <span className="font-medium">{it.en}</span> · {it.cn}
                <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5">
                  <span>英译中：{it.ok1 ? <span className="text-emerald-600">✓ {it.a1 || "（空）"}</span> : <span className="text-red-600">✗ 你写「{it.a1 || "空"}」，应「{it.cn}」</span>}</span>
                  <span>中译英：{it.ok2 ? <span className="text-emerald-600">✓ {it.a2 || "（空）"}</span> : <span className="text-red-600">✗ 你写「{it.a2 || "空"}」，应「{it.en}」</span>}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        {attempts.length > 1 && <p className="mt-1.5 text-xs text-muted-foreground">切换标签对比各遍，看有没有进步。</p>}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      {tabs}
      <p className="mb-2 text-sm font-medium">{phase === "e2c" ? "① 英译中（看英文，写中文）" : "② 中译英（看中文，写英文）"}</p>
      <div className="space-y-1.5">
        {order.map((w, i) => {
          const val = phase === "e2c" ? (e2c[i] ?? "") : (c2e[i] ?? "");
          const graded = phase === "e2c" ? gE : gC;
          const ok = phase === "e2c" ? cnOk(val, w.cn) : enOk(val, w.en);
          return (
            <div key={i} className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-sm">{phase === "e2c" ? w.en : w.cn} →</span>
              <input
                data-draft="1"
                value={val}
                onChange={(e) => (phase === "e2c" ? setE2c((s) => ({ ...s, [i]: e.target.value })) : setC2e((s) => ({ ...s, [i]: e.target.value })))}
                className="h-8 flex-1 rounded-md border bg-background px-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/40"
                placeholder={phase === "e2c" ? "中文意思" : "English"}
              />
              {graded && (ok ? <span className="text-sm text-emerald-600">✓</span> : <span className="shrink-0 text-xs text-red-600">✗ {phase === "e2c" ? w.cn : w.en}</span>)}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        {phase === "e2c" && !gE && <Button size="sm" onClick={() => setGE(true)}>批改</Button>}
        {phase === "e2c" && gE && <Button size="sm" onClick={() => setPhase("c2e")}>下一步：中译英</Button>}
        {phase === "c2e" && !gC && <Button size="sm" onClick={() => setGC(true)}>批改</Button>}
        {phase === "c2e" && gC && <Button size="sm" onClick={finish}>完成本遍</Button>}
      </div>
    </div>
  );
}

/** 文章默写：写→批改（按词命中率+标出漏词）；三遍留存 */
export function ArticleDictation({ article, attempts, onSave, accent }: { article: string; attempts: ArtAtt[]; onSave: (a: ArtAtt) => void; accent: string }) {
  const [text, setText] = useState("");
  const [graded, setGraded] = useState(false);
  const [view, setView] = useState<number | null>(null);

  // ⚠️ 按**顺序**判（中文按字序、英文按词序），别再用集合求交集——
  // 集合无序且吞掉重复词，词序打乱照样 100%（2026-08-17 修，详见 alignSeq 注释）。
  const { hit, total, score } = alignSeq(text, article);
  const missCount = total - hit;
  function finish() {
    onSave({ score, text, ref: article });
    setText(""); setGraded(false); setView(null);
  }
  const tabs = (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {attempts.map((a, i) => (
        <button key={i} onClick={() => setView(i)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === i ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          第{i + 1}遍 {a.score}%
        </button>
      ))}
      {(
        <button onClick={() => setView(null)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === null ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          ✏️ 写{attempts.length ? "新一遍" : ""}
        </button>
      )}
    </div>
  );
  if (view !== null && attempts[view]) {
    const a = attempts[view];
    return (
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {tabs}
        <p className="text-sm">第 {view + 1} 遍命中 <b>{a.score}%</b>{attempts.length > 1 && "（切标签对比进步）"}</p>
        {a.text != null && <DictReview answer={a.text} refText={a.ref ?? article} />}
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      {tabs}
      <p className="mb-2 text-sm font-medium">默写（凭记忆写出原文）</p>
      <textarea data-draft="1" value={text} onChange={(e) => setText(e.target.value)} placeholder="在这里默写整篇……" className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40" />
      {graded && (
        <div className="mt-2 text-sm">
          <p className="mb-1">
            命中 <b>{score}%</b>（{hit}/{total} 个，按顺序算）{missCount === 0 && "，全对，太棒了！"}
          </p>
          {missCount > 0 && <DictReview answer={text} refText={article} />}
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {!graded ? <Button size="sm" onClick={() => setGraded(true)}>批改</Button> : <Button size="sm" onClick={finish}>完成本遍</Button>}
      </div>
    </div>
  );
}

/** 英语精读 5 遍递进默写：①看英写中（中文按关键词覆盖，宽松）②看中写英 ③④⑤直接默写英文（按词严格）。留 5 遍对比 */
function ReadingDictation({ articleEn, articleCn, attempts, onSave, accent }: { articleEn: string; articleCn: string; attempts: ArtAtt[]; onSave: (a: ArtAtt) => void; accent: string }) {
  const [text, setText] = useState("");
  const [graded, setGraded] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const hasCn = !!articleCn.trim();
  const pass = attempts.length; // 0=第1遍
  const mode: "en2cn" | "cn2en" | "blind" = !hasCn ? "blind" : pass === 0 ? "en2cn" : pass === 1 ? "cn2en" : "blind";
  const ref = mode === "en2cn" ? articleCn : articleEn; // 回顾时对照的原文

  // ⚠️⚠️ 两遍的判法**刻意不同**，别一起「统一」掉：
  // ①「看英写中」＝翻译，判的是**意思到没到**，所以保持**集合覆盖率**的宽松档
  //   （2026-07-21 Rosie 选的 B 方案：App 里没有模型、判不了语义，只能按关键字覆盖）。
  //   翻译本来就允许换语序，这一遍要求字序反而是错的。
  // ②「看中写英」和「纯默写」＝默原文，**字序/词序必须对**，走 alignSeq 按顺序判
  //   （2026-08-17 修：原来这里也是集合，词序打乱照样满分）。
  const cnTok = (s: string) => (s.match(/[一-鿿]/g) ?? []);
  let score = 0;
  let missCount = 0;
  if (mode === "en2cn") {
    const exp = new Set(cnTok(articleCn));
    const got = new Set(cnTok(text));
    const hit = [...exp].filter((c) => got.has(c)).length;
    score = exp.size ? Math.round((hit / exp.size) * 100) : 0;
  } else {
    const r = alignSeq(text, articleEn);
    score = r.score;
    missCount = r.total - r.hit;
  }

  function finish() {
    onSave({ score, mode, text, ref });
    setText(""); setGraded(false); setView(null);
  }
  const label = (m?: string) => (m === "en2cn" ? "译中" : m === "cn2en" ? "写英" : "默写");
  const tabs = (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {attempts.map((a, i) => (
        <button key={i} onClick={() => setView(i)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === i ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          第{i + 1}遍·{label(a.mode)} {a.score}%
        </button>
      ))}
      {(
        <button onClick={() => setView(null)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === null ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          ✏️ 第{attempts.length + 1}遍
        </button>
      )}
    </div>
  );
  if (view !== null && attempts[view]) {
    const a = attempts[view];
    const aRef = a.ref ?? (a.mode === "en2cn" ? articleCn : articleEn);
    return (
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {tabs}
        <p className="text-sm">第 {view + 1} 遍（{label(a.mode)}）命中 <b>{a.score}%</b></p>
        {a.text != null && <DictReview answer={a.text} refText={aRef} refLabel={a.mode === "en2cn" ? "中文原意" : "英文原文"} />}
      </div>
    );
  }
  const prompt = mode === "en2cn" ? "① 看英文，写中文翻译（意思到了就行）" : mode === "cn2en" ? "② 看中文，写出英文" : "凭记忆默写英文（什么都不看）";
  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      {tabs}
      <p className="mb-2 text-sm font-medium">{prompt}</p>
      {mode === "en2cn" && <p className="mb-2 whitespace-pre-wrap rounded-md border p-2.5 text-sm leading-relaxed" style={{ background: accent + "10", borderColor: accent + "33" }}>{articleEn}</p>}
      {mode === "cn2en" && <p className="mb-2 whitespace-pre-wrap rounded-md border p-2.5 text-sm leading-relaxed text-muted-foreground" style={{ background: accent + "10", borderColor: accent + "33" }}>{articleCn}</p>}
      <textarea data-draft="1" value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === "en2cn" ? "写中文翻译……" : "写英文……"} className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40" />
      {graded && (
        <div className="mt-2 text-sm">
          <p className="mb-1">
            命中 <b>{score}%</b>
            {mode === "en2cn" ? (
              <span className="text-muted-foreground">（中文按关键词覆盖，意思到了就算过）</span>
            ) : (
              <span className="text-muted-foreground">
                （按词序算{missCount === 0 ? "，全对，太棒了！" : `，还差 ${missCount} 个`}）
              </span>
            )}
          </p>
          <DictReview answer={text} refText={ref} refLabel={mode === "en2cn" ? "中文原意" : "英文原文"} />
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {!graded ? <Button size="sm" onClick={() => setGraded(true)}>批改</Button> : <Button size="sm" onClick={finish}>完成本遍</Button>}
      </div>
    </div>
  );
}

/** 英语精读卡：左文章（可展开整段中文 + 默写），右竖排单词本（可默写） */
export function ReadingCard({ entry, accent, onPatch }: { entry: Entry; accent: string; onPatch: (id: string, patch: EntryPatch) => void }) {
  const m = parseMetaObj(entry);
  const articleEn = (m.article_en as string) || entry.body || "";
  const articleCn = (m.article_cn as string) || "";
  const words = (m.words as Word[]) || [];
  const notes = (m.notes as string) || "";
  const recite = (m.recite as string) || "";
  const wordAtt = (m.wordAtt as WordAtt[]) || [];
  const artAtt = (m.artAtt as ArtAtt[]) || [];
  // 文章／单词本各自独立打勾，`done`＝该默的都默过（没配生词时只看文章）。规则唯一实现在 dictState
  const { hasWordBook, artOk, wordOk, allOk: done } = dictState(m);
  const [showCn, setShowCn] = useState(false);
  const [mode, setMode] = useState<"none" | "word" | "article">("none");
  const [noting, setNoting] = useState(false);
  const myNote = (m.myNote as string | undefined) ?? "";

  return (
    <div className={cn("group", CARD, done && "opacity-70")}>
      <div className="mb-2 flex items-center gap-2">
        {entry.kind && <span className="rounded-full px-2 py-0.5 text-xs" style={{ background: accent + "22", color: accent }}>{entry.kind}</span>}
        {entry.title && <span className={READ_TITLE}>{entry.title}</span>}
        <div className="ml-auto flex items-center gap-2">
          <NoteButton note={myNote} accent={accent} onOpen={() => setNoting(true)} />
          {/* 顶部这枚是**总状态**（两边都齐才变绿）；文章／单词各自的勾挂在各自那一块上，见下 */}
          <span
            className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs", done ? "bg-emerald-500 text-white" : "border text-muted-foreground")}
            title={hasWordBook ? "文章和单词本各记各的，两边都默过≥1遍才算看完" : "默写过≥1遍才算看完"}
          >
            {done
              ? "✓ 已默写"
              : hasWordBook
                ? `文章 ${artOk ? "✓" : "—"} · 单词 ${wordOk ? "✓" : "—"}`
                : "默写后算看完"}
          </span>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_190px]">
        <div className="min-w-0">
          {/* 默写文章时把原文/学习点/背诵句都高糊，杜绝偷看 */}
          <Blurred active={mode === "article"}>
            <p className={cn("whitespace-pre-wrap", READ_BODY)}>{articleEn}</p>
            {notes && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">📝 {notes}</p>}
            {recite && <p className="mt-1.5 text-sm" style={{ color: accent }}>🔖 背这句：{recite}</p>}
          </Blurred>
          {mode === "article" && (
            <p className="mt-2 text-xs text-muted-foreground">✍️ 默写中，原文已模糊——写完点「批改」再看。（点「收起默写」可退出）</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {articleCn && (
              <button onClick={() => setShowCn((v) => !v)} className="rounded-md border px-2.5 py-1 text-xs hover:bg-accent">
                {showCn ? "▴ 收起中文" : "▾ 展开中文翻译"}
              </button>
            )}
            <button onClick={() => setMode(mode === "article" ? "none" : "article")} className="rounded-md px-2.5 py-1 text-xs text-primary-foreground" style={{ background: accent }}>
              {mode === "article" ? "收起默写" : `默写文章${artAtt.length ? ` (${artAtt.length}/5)` : ""}`}
            </button>
            {artOk && <span className="self-center text-xs font-medium text-emerald-600">✓ 文章已默写</span>}
          </div>
          {showCn && articleCn && (
            <Blurred active={mode === "article"}>
              <p className={cn("mt-2 whitespace-pre-wrap rounded-md border p-2.5 text-muted-foreground", READ_BODY)} style={{ background: accent + "10", borderColor: accent + "33" }}>{articleCn}</p>
            </Blurred>
          )}
        </div>

        <WordBook
          words={words}
          wordAtt={wordAtt}
          dictated={wordOk}
          mode={mode}
          onSetMode={setMode}
          onWords={(w) => onPatch(entry.id, { words: w })}
          accent={accent}
        />
      </div>

      {mode === "word" && (
        <WordDictation words={words} attempts={wordAtt} accent={accent} onSave={(a) => onPatch(entry.id, appendAtt("wordAtt", a, 3))} />
      )}
      {mode === "article" && (
        <ReadingDictation articleEn={articleEn} articleCn={articleCn} attempts={artAtt} accent={accent} onSave={(a) => onPatch(entry.id, appendAtt("artAtt", a, 5))} />
      )}
      <MyNote note={myNote} accent={accent} editing={noting} setEditing={setNoting} onSave={(v) => onPatch(entry.id, { myNote: v })} />
      {/* 精读文章也会进复习队列，所以同样画曲线 */}
      <ReviewTrack entry={entry} accent={accent} />
    </div>
  );
}
