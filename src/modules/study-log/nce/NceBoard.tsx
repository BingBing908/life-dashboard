import { useState } from "react";
import { Check, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CARD, CARD_BTN, CARD_TITLE } from "@/lib/ui";
import { todayStr } from "@/lib/dates";
import type { Entry } from "../data";
import { LessonText } from "../code/LessonText";
import { judge, judgeWord, type Verdict } from "./judge";
import {
  NCE_LAST,
  lessonName,
  listUnits,
  nextUnit,
  readNceDraft,
  saveUnit,
  writeNceDraft,
  type NceUnit,
  type NceWork,
} from "./unit";

/** 同一题错了这么多次，才给看答案 */
const PEEK_AFTER = 2;

type Saved = (id: string, patch: { meta: string; entry_date: string | null }) => void;

/** 浏览器自带的朗读，不用联网取音频。老设备没有就什么都不发生 */
function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-GB";
  u.rate = 0.85;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

/** 中文释义去掉音标：做题时音标等于把拼写告诉她了 */
const bareCn = (cnText: string) => cnText.replace(/\s*\/[^/]+\/\s*$/, "");

/** 题目里的 ___ 画成一条空 */
function QText({ text }: { text: string }) {
  return (
    <>
      {text.split("___").map((p, i) => (
        <span key={i}>
          {i > 0 && <span className="mx-1 inline-block w-14 border-b-2 border-primary/50 align-baseline" aria-label="空" />}
          {p}
        </span>
      ))}
    </>
  );
}

/** 先看：讲解 + 单词 */
function StudyView({ u, onDo, onBack }: { u: NceUnit; onDo: () => void; onBack: () => void }) {
  return (
    <div className="space-y-4">
      <div className={cn(CARD, "bg-muted/40 text-sm")}>
        先把课本第 {u.n} 课学完，听一遍、跟读一遍，再看下面这些。
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className={CARD}>
          <h3 className={cn(CARD_TITLE, "mb-3")}>{u.focus}</h3>
          <LessonText text={u.entry.body ?? ""} />
        </div>
        <div className={CARD}>
          <h3 className={cn(CARD_TITLE, "mb-1")}>单词 {u.words.length} 个</h3>
          <p className="mb-2 text-xs text-muted-foreground">点一下听发音</p>
          <ul className="divide-y">
            {u.words.map((w) => (
              <li key={w.en}>
                <button onClick={() => speak(w.en)} className="flex w-full items-center gap-3 py-2 text-left hover:text-primary">
                  <Volume2 className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-[7rem] flex-1 text-base font-medium">{w.en}</span>
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground">{w.cn}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={onDo}>
          {u.done ? "看我做的" : u.work ? "接着做题" : "看完了，做题"}
        </Button>
        <button onClick={onBack} className="text-sm text-muted-foreground hover:text-foreground">
          回目录
        </button>
      </div>
    </div>
  );
}

interface RowProps {
  label: React.ReactNode;
  value: string;
  ok: boolean;
  /** 刚刚这次对答案的结果 */
  verdict: Verdict | null;
  misses: number;
  answer: string;
  peek: boolean;
  onChange: (v: string) => void;
  onEnter: () => void;
  onPeek: () => void;
  onMine: () => void;
}

/** 一道题：题目 + 输入框 + 判定。组件必须留在模块顶层，否则敲一个字就失焦 */
function Row({ label, value, ok, verdict, misses, answer, peek, onChange, onEnter, onPeek, onMine }: RowProps) {
  const wrong = verdict !== null && !verdict.ok;
  return (
    <li className="py-3">
      <div className="mb-1.5 text-base leading-relaxed">{label}</div>
      <div className="flex items-center gap-2">
        <input
          value={value}
          disabled={ok}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter();
          }}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className={cn(
            "h-10 min-w-0 flex-1 rounded-lg border bg-card px-3 text-base outline-none focus:border-primary/50",
            ok && "border-emerald-300 bg-emerald-50 text-emerald-900",
            wrong && !ok && "border-amber-400",
          )}
        />
        {ok && <Check className="size-5 shrink-0 text-emerald-600" aria-label="对了" />}
      </div>
      {ok && verdict?.tip && <p className="mt-1 text-sm text-emerald-700">{verdict.tip}</p>}
      {!ok && wrong && <p className="mt-1 text-sm text-amber-700">{verdict.tip}</p>}
      {!ok && misses >= PEEK_AFTER && (
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {peek ? (
            <span>
              答案：<span className="font-medium">{answer}</span>
              <span className="ml-2 text-muted-foreground">照着写一遍</span>
            </span>
          ) : (
            <button onClick={onPeek} className="text-primary hover:underline">
              看答案
            </button>
          )}
          {value.trim() && (
            <button onClick={onMine} className="text-muted-foreground hover:text-foreground hover:underline">
              我觉得我写的也对
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** 做题：单词 + 句子，对完只留错的继续改，全对这一组就过了 */
function DoView({ u, next, onSaved, onOpen, onBack }: { u: NceUnit; next: NceUnit | null; onSaved: Saved; onOpen: (id: string) => void; onBack: () => void }) {
  const id = u.entry.id;
  // 已经对了的以云端为准，草稿只补没对的：别的设备上做过之后，这台的旧草稿不能把对的答案盖回去
  const [ans, setAns] = useState<Record<string, string>>(() => {
    const done = u.work?.ok ?? [];
    const draft = Object.entries(readNceDraft(id)).filter(([k]) => !done.includes(k));
    return { ...u.work?.ans, ...Object.fromEntries(draft) };
  });
  const [ok, setOk] = useState<Set<string>>(() => new Set(u.work?.ok ?? []));
  const [miss, setMiss] = useState<Record<string, number>>(() => ({ ...u.work?.miss }));
  const [mine, setMine] = useState<Record<string, string>>(() => ({ ...u.work?.mine }));
  /**
   * `seen[k]`＝这道题**现在框里这份答案**已经判过了（存的是那次的判定）。改一个字就清掉（见 change）。
   * 它管两件事：「对答案」只判没判过的；判过没改的不重复计错。
   *
   * ⚠️ 打开时要把「上次判错、之后没动过」的题先放进来（2027-01-01）：`seen` 只活在这个组件里，
   * 离开再回来（或同步把页面重挂）就空了，于是那几道没碰过的错题点一下「对答案」又各记一次错，
   * 错两次就能看答案。判据＝有错次、还没对、框里的答案和库里存着的一字不差。
   * 判定不存库，这里现判一次（纯函数、不计错次）：如果现在判出来是对的
   * （比如我后来把她的写法补进了标准答案），就不放进来，让她点「对答案」过掉。
   */
  const [seen, setSeen] = useState<Record<string, Verdict>>(() => {
    const saved: Record<string, string> = u.work?.ans ?? {};
    const out: Record<string, Verdict> = {};
    for (const k of Object.keys(miss)) {
      const cur = ans[k];
      if (!((miss[k] ?? 0) > 0) || ok.has(k) || !cur?.trim() || cur !== saved[k]) continue;
      const i = Number(k.slice(1));
      const w = k[0] === "w" ? u.words[i] : undefined;
      const q = k[0] === "q" ? u.qs[i] : undefined;
      const v = w ? judgeWord(w.en, cur) : q ? judge(q, cur) : null;
      if (v && !v.ok) out[k] = v;
    }
    return out;
  });
  const [peek, setPeek] = useState<Set<string>>(new Set());

  const keys = [...u.words.map((_, i) => `w${i}`), ...u.qs.map((_, i) => `q${i}`)];
  const left = keys.filter((k) => !ok.has(k));
  const written = left.filter((k) => ans[k]?.trim() && !seen[k]);

  function change(k: string, v: string) {
    const n = { ...ans, [k]: v };
    setAns(n);
    writeNceDraft(id, n);
    // 正在改的这题，上一次的判定先收起来
    if (seen[k]) {
      const s = { ...seen };
      delete s[k];
      setSeen(s);
    }
  }

  async function save(nextOk: Set<string>, nextMiss: Record<string, number>, nextMine: Record<string, string>) {
    const work: Omit<NceWork, "at"> = { ans, ok: [...nextOk], miss: nextMiss, mine: nextMine };
    onSaved(id, await saveUnit(id, work, keys.every((k) => nextOk.has(k))));
  }

  /** 只判写了的，没写的不算错；一题回车就判这一题 */
  function check(list: string[]) {
    const nOk = new Set(ok);
    const nMiss = { ...miss };
    const nSeen = { ...seen };
    for (const k of list) {
      // 判过了、还没改的不再判：否则连点两下就算「错两次」，直接能看答案
      if (ok.has(k) || !ans[k]?.trim() || seen[k]) continue;
      const i = Number(k.slice(1));
      const v = k[0] === "w" ? judgeWord(u.words[i].en, ans[k]) : judge(u.qs[i], ans[k]);
      nSeen[k] = v;
      if (v.ok) nOk.add(k);
      else nMiss[k] = (nMiss[k] ?? 0) + 1;
    }
    setOk(nOk);
    setMiss(nMiss);
    setSeen(nSeen);
    void save(nOk, nMiss, mine);
  }

  function acceptMine(k: string) {
    const nOk = new Set(ok).add(k);
    const nMine = { ...mine, [k]: ans[k] };
    setOk(nOk);
    setMine(nMine);
    void save(nOk, miss, nMine);
  }

  const row = (k: string, label: React.ReactNode, answer: string) => (
    <Row
      key={k}
      label={label}
      value={ans[k] ?? ""}
      ok={ok.has(k)}
      verdict={seen[k] ?? null}
      misses={miss[k] ?? 0}
      answer={answer}
      peek={peek.has(k)}
      onChange={(v) => change(k, v)}
      onEnter={() => check([k])}
      onPeek={() => setPeek((s) => new Set(s).add(k))}
      onMine={() => acceptMine(k)}
    />
  );

  const missed = u.words.filter((_, i) => (miss[`w${i}`] ?? 0) > 0);
  return (
    <div className="space-y-4">
      {left.length === 0 && (
        <div className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-semibold text-emerald-800">{lessonName(u.n)} 做完了</p>
            <span className="ml-auto flex gap-2">
              {next && (
                <Button size="lg" variant="outline" onClick={() => onOpen(next.entry.id)}>
                  看下一组
                </Button>
              )}
              <Button size="lg" onClick={onBack}>
                回目录
              </Button>
            </span>
          </div>
          {missed.length > 0 && (
            <p className="text-sm text-emerald-900">错过的 {missed.length} 个单词，明天起会出现在复习里：{missed.map((w) => w.en).join("、")}</p>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className={CARD}>
          <h3 className={CARD_TITLE}>单词</h3>
          <ul className="divide-y">{u.words.map((w, i) => row(`w${i}`, bareCn(w.cn), w.en))}</ul>
        </div>
        <div className={CARD}>
          <h3 className={CARD_TITLE}>句子</h3>
          <ul className="divide-y">
            {u.qs.map((q, i) =>
              row(
                `q${i}`,
                <>
                  <span className="mr-2 text-xs text-muted-foreground">{q.t}</span>
                  <QText text={q.q} />
                </>,
                q.a[0],
              ),
            )}
          </ul>
        </div>
      </div>
      {left.length > 0 && (
        <div className="sticky -bottom-2 -mx-1 flex flex-wrap items-center gap-3 border-t bg-background px-1 pt-3 pb-5">
          <Button size="lg" disabled={written.length === 0} onClick={() => check(left)}>
            对答案
          </Button>
          <span className="text-sm text-muted-foreground">
            对了 {keys.length - left.length}/{keys.length}。写几道对几道都行，下次接着做
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * 英语板块上半截：新概念第一册的进度。
 * 地址：`#/study-log/english`（目录）／`/english/<id>`（先看）／`/english/<id>/do`（做题）。
 */
export function NceBoard({
  entries,
  loaded,
  openId,
  doing,
  onNav,
  onSaved,
}: {
  entries: Entry[];
  loaded: boolean;
  openId: string | null;
  doing: boolean;
  onNav: (id: string | null, doing?: boolean) => void;
  onSaved: Saved;
}) {
  if (!loaded) return <p className="text-sm text-muted-foreground">加载中…</p>;
  const list = listUnits(entries);
  const cur = nextUnit(list);

  if (openId) {
    const u = list.find((x) => x.entry.id === openId);
    return (
      <div>
        <button onClick={() => onNav(null)} className="mb-4 text-sm text-primary hover:underline">
          ← 目录
        </button>
        {!u ? (
          <p className="text-sm text-muted-foreground">这一组不在了，回目录挑一组。</p>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-xl font-semibold">
                {lessonName(u.n)} {u.entry.title}
              </h2>
              {doing && (
                <button onClick={() => onNav(u.entry.id)} className="text-sm text-primary hover:underline">
                  回去看讲解和单词
                </button>
              )}
            </div>
            {doing ? (
              <DoView
                key={u.entry.id}
                u={u}
                next={nextUnit(list.filter((x) => x.entry.id !== u.entry.id))}
                onSaved={onSaved}
                onOpen={(id) => onNav(id)}
                onBack={() => onNav(null)}
              />
            ) : (
              <StudyView u={u} onDo={() => onNav(u.entry.id, true)} onBack={() => onNav(null)} />
            )}
          </>
        )}
      </div>
    );
  }

  if (list.length === 0) return <p className="text-sm text-muted-foreground">新概念的课组还没同步下来，刷新一下。</p>;

  const today = list.some((u) => u.doneOn === todayStr());
  const first = list[0].n;
  return (
    <div className="space-y-4">
      {cur ? (
        <div className={cn(CARD, "flex flex-wrap items-center gap-4 border-primary/40")}>
          <div className="min-w-[12rem] flex-1">
            <p className="text-sm text-muted-foreground">
              {today ? "今天做完一组了，够了。还想往前的话：" : cur.work ? "接着上次的做" : "新概念第一册，下一组"}
            </p>
            <h2 className={CARD_TITLE}>
              {lessonName(cur.n)} {cur.entry.title}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {cur.focus} · 前面学到第 {cur.n - 1} 课，全册 {NCE_LAST} 课
            </p>
          </div>
          <Button size="lg" variant={today ? "outline" : "default"} onClick={() => onNav(cur.entry.id, !!cur.work)}>
            打开
          </Button>
        </div>
      ) : (
        <div className={CARD}>
          <h2 className={CARD_TITLE}>备好的都做完了</h2>
          <p className="mt-1 text-sm text-muted-foreground">跟我说一声「新概念做完了」，我接着往后备。</p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((u) => (
          <button
            key={u.entry.id}
            onClick={() => onNav(u.entry.id)}
            className={cn(CARD_BTN, "flex items-center gap-3 px-3 py-2.5", u === cur && "border-primary/50")}
          >
            <span className="w-16 shrink-0 text-sm text-muted-foreground tabular-nums">{lessonName(u.n)}</span>
            <span className={cn("min-w-0 flex-1 text-sm", !u.done && u !== cur && "text-muted-foreground")}>
              {u.entry.title}
              <span className="block text-xs text-muted-foreground">{u.focus}</span>
            </span>
            {u.done && <Check className="size-4 shrink-0 text-emerald-600" aria-label="做完了" />}
          </button>
        ))}
      </div>
      {first > 1 && <p className="text-xs text-muted-foreground">第 1–{first - 1} 课之前做过，批改在下面的旧内容里。</p>}
    </div>
  );
}
