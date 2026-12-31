import { useEffect, useRef, useState } from "react";
import { Check, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CARD, CARD_BTN, CARD_TITLE, READ_BODY, SUBCARD } from "@/lib/ui";
import { todayStr } from "@/lib/dates";
import type { Entry } from "../data";
import { CodeEditor } from "./CodeEditor";
import { CodeBlock, LessonText } from "./LessonText";
import { listExercises, nextExercise, passedOn, readDraft, saveWork, writeDraft, type Exercise } from "./exercise";
import { explainError, findChinesePunct, loadPython, runPython, type PyError, type RunResult, type TestResult } from "./runner";

/** 跑了这么多次还没过，才露出「看参考答案」。太早给就没人自己想了 */
const PEEK_AFTER = 3;

function ErrorBox({ err }: { err: PyError }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
      <p className="font-medium">
        {err.line ? `第 ${err.line} 行出错了` : "出错了"}
      </p>
      <p className="mt-0.5">{explainError(err)}</p>
      {err.type !== "_Stop" && (
        <p className="mt-1.5 font-mono text-xs break-words text-amber-800">
          {err.type}: {err.msg}
        </p>
      )}
    </div>
  );
}

function TestRow({ t }: { t: TestResult }) {
  return (
    <li className="text-sm">
      <span className={cn("font-medium", t.pass ? "text-emerald-700" : "text-red-600")}>
        {t.pass ? "✓ 通过" : "✗ 没过"}
      </span>
      <span className="ml-2">{t.name}</span>
      {!t.pass && t.err && <p className="mt-1 text-muted-foreground">{t.err.line ? `第 ${t.err.line} 行：` : ""}{explainError(t.err)}</p>}
      {!t.pass && !t.err && t.want !== null && (
        <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">应该是</p>
            <CodeBlock code={t.want || "（什么都不输出）"} />
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">你的是</p>
            <CodeBlock code={t.got || "（什么都没有）"} />
          </div>
        </div>
      )}
    </li>
  );
}

/** 编辑区 + 运行 + 结果。题目和草稿纸共用 */
function Runner({
  draftId,
  initial,
  stdin0,
  files,
  tests,
  onResult,
}: {
  draftId: string;
  initial: string;
  stdin0: string;
  files: Record<string, string>;
  tests: Exercise["tests"];
  onResult?: (src: string, passed: boolean) => void;
}) {
  const [src, setSrc] = useState(() => readDraft(draftId) ?? initial);
  const [stdin, setStdin] = useState(stdin0);
  const [res, setRes] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState("");
  const [py, setPy] = useState<"loading" | "ready" | "off">("loading");
  const alive = useRef(true);

  // 一进页面就开始加载 Python，读题的工夫正好下完
  useEffect(() => {
    alive.current = true;
    loadPython()
      .then(() => alive.current && setPy("ready"))
      .catch(() => alive.current && setPy("off"));
    return () => {
      alive.current = false;
    };
  }, []);

  const usesInput = /\binput\s*\(/.test(src);
  const punct = findChinesePunct(src);

  async function run() {
    if (busy) return;
    setBusy(true);
    setFail("");
    try {
      const r = await runPython({ src, stdin, files, tests });
      if (!alive.current) return;
      setPy("ready");
      setRes(r);
      onResult?.(src, tests.length > 0 && !r.run.err?.type.match(/Syntax|Indentation|Tab/) && r.tests.every((t) => t.pass));
    } catch (e) {
      if (!alive.current) return;
      setRes(null);
      setFail(e instanceof Error ? e.message : String(e));
      loadPython()
        .then(() => alive.current && setPy("ready"))
        .catch(() => alive.current && setPy("off"));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const passN = res?.tests.filter((t) => t.pass).length ?? 0;
  return (
    <div className="space-y-3">
      <CodeEditor
        value={src}
        errorLine={res?.run.err?.line}
        onRun={() => void run()}
        onChange={(v) => {
          setSrc(v);
          writeDraft(draftId, v);
        }}
      />
      {punct && (
        <p className="text-sm text-amber-700">
          第 {punct.line} 行有个中文标点「{punct.ch}」，要换成英文的。
        </p>
      )}
      {usesInput && (
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">程序运行时输入的内容，一行一个</span>
          <textarea
            value={stdin}
            onChange={(e) => setStdin(e.target.value)}
            rows={2}
            className="w-full rounded-lg border bg-card px-3 py-2 font-mono text-base outline-none focus:border-primary/50"
          />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={() => void run()} disabled={busy || !src.trim()}>
          <Play className="size-4" /> {busy ? (py === "loading" ? "正在准备 Python…" : "运行中…") : "运行"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {py === "loading" ? "正在加载 Python，第一次大约 6 MB，之后就快了" : py === "off" ? "Python 没加载起来，检查网络后再点一次运行" : "Ctrl + Enter 也能运行"}
        </span>
      </div>
      {fail && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">{fail}</p>}
      {res && (
        <div className="space-y-3" aria-live="polite">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">屏幕输出</p>
            <CodeBlock code={res.run.out || (res.run.err ? "（还没输出就停下了）" : "（没有输出。想看到东西要用 print）")} />
          </div>
          {res.run.err && <ErrorBox err={res.run.err} />}
          {res.tests.length > 0 && (
            <div className={CARD}>
              <p className="mb-2 text-sm font-medium">
                {passN === res.tests.length ? "全部通过" : `通过 ${passN}/${res.tests.length} 项`}
              </p>
              <ul className="space-y-3">
                {res.tests.map((t, i) => (
                  <TestRow key={i} t={t} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 过了之后用一句话说清楚。选填；草稿自持，点保存才写 */
function SayIt({ initial, onSave }: { initial: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(initial);
  const dirty = v.trim() !== initial.trim();
  return (
    <div>
      <p className="mb-1.5 text-sm">用自己的话说一句：这段代码在干什么？（选填）</p>
      <div className="flex flex-wrap gap-2">
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="说得出来，就是真的会了"
          className="h-9 min-w-[12rem] flex-1 rounded-lg border bg-card px-3 text-base outline-none focus:border-primary/50"
        />
        <Button size="lg" variant={dirty ? "default" : "outline"} disabled={!dirty} onClick={() => onSave(v.trim())}>
          {dirty || !initial ? "保存" : "已保存"}
        </Button>
      </div>
    </div>
  );
}

function ExercisePage({
  x,
  no,
  next,
  onSaved,
  onOpen,
  onBack,
}: {
  x: Exercise;
  no: number;
  next: Exercise | null;
  onSaved: (id: string, patch: { meta: string; entry_date: string | null }) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const [hintN, setHintN] = useState(0);
  const [showSol, setShowSol] = useState(false);
  const id = x.entry.id;
  const runs = x.work?.runs ?? 0;

  async function record(src: string, passed: boolean) {
    // 过了以后再改着玩：没通过的版本不存，免得把能跑的那版盖掉
    const keep = x.passed && !passed ? {} : { src };
    onSaved(id, await saveWork(id, { ...keep, runs: runs + 1 }, { passed }));
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <div className={CARD}>
          <p className="text-xs text-muted-foreground">
            第 {no} 题 · {x.stage}
          </p>
          <h2 className={cn("mt-0.5 mb-3", CARD_TITLE)}>{x.entry.title}</h2>
          <LessonText text={x.lesson} />
        </div>
        <div className={cn(CARD, "border-primary/40")}>
          <h3 className="mb-2 text-base font-semibold">题目</h3>
          <LessonText text={x.task} />
          {Object.entries(x.files).map(([name, text]) => (
            <div key={name} className="mt-3">
              <p className="mb-1 text-xs text-muted-foreground">
                带的文件 <span className="font-mono">{name}</span>
              </p>
              <CodeBlock code={text.replace(/\n$/, "")} />
            </div>
          ))}
          {hintN > 0 && (
            <ul className="mt-3 space-y-2">
              {x.hints.slice(0, hintN).map((h, i) => (
                <li key={i} className={SUBCARD}>
                  <LessonText text={h} />
                </li>
              ))}
            </ul>
          )}
          {!x.passed && hintN < x.hints.length && (
            <button onClick={() => setHintN((n) => n + 1)} className="mt-3 text-sm text-primary hover:underline">
              {hintN === 0 ? "给个提示" : "再给一个提示"}（{hintN}/{x.hints.length}）
            </button>
          )}
        </div>
      </div>

      <div className="min-w-0 space-y-4">
        {x.passed && (
          <div className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-semibold text-emerald-800">这道过了</p>
              <span className="ml-auto flex gap-2">
                {next ? (
                  <Button size="lg" onClick={() => onOpen(next.entry.id)}>下一道</Button>
                ) : (
                  <Button size="lg" variant="outline" onClick={onBack}>回目录</Button>
                )}
              </span>
            </div>
            <SayIt key={x.work?.say ?? ""} initial={x.work?.say ?? ""} onSave={(say) => void saveWork(id, { say }).then((p) => onSaved(id, p))} />
          </div>
        )}
        {x.fb && (
          <div className={CARD}>
            <h3 className="mb-2 text-base font-semibold">点评</h3>
            <LessonText text={x.fb} />
          </div>
        )}
        <Runner
          draftId={id}
          initial={x.work?.src || x.starter}
          stdin0={x.stdin}
          files={x.files}
          tests={x.tests}
          onResult={(src, passed) => void record(src, passed)}
        />
        {x.solution && (x.passed || runs >= PEEK_AFTER) && (
          <div>
            <button
              onClick={() => {
                if (!showSol && !x.passed) void saveWork(id, { peeked: true }).then((p) => onSaved(id, p));
                setShowSol((v) => !v);
              }}
              className="text-sm text-primary hover:underline"
            >
              {showSol ? "收起参考答案" : x.passed ? "对照参考答案" : "卡住了，看参考答案"}
            </button>
            {showSol && (
              <div className="mt-2 space-y-2">
                <CodeBlock code={x.solution} />
                {!x.passed && <p className="text-sm text-muted-foreground">看懂之后把它收起来，自己重新敲一遍。</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 代码板块。地址：`#/study-log/code`（目录）／`/code/<题 id>`／`/code/scratch`（草稿纸）。
 */
export function CodeBoard({
  entries,
  loaded,
  openId,
  onOpen,
  onSaved,
}: {
  entries: Entry[];
  loaded: boolean;
  openId: string | null;
  onOpen: (id: string | null) => void;
  onSaved: (id: string, patch: { meta: string; entry_date: string | null }) => void;
}) {
  if (!loaded) return <p className="text-sm text-muted-foreground">加载中…</p>;
  const list = listExercises(entries);

  if (openId === "scratch")
    return (
      <div>
        <button onClick={() => onOpen(null)} className="mb-4 text-sm text-primary hover:underline">← 目录</button>
        <p className={cn("mb-3 text-muted-foreground", READ_BODY)}>随便写、随便跑，没有对错。看书跟着敲的例子也可以写在这里。</p>
        <Runner draftId="scratch" initial={'print("你好")\n'} stdin0="" files={{}} tests={[]} />
      </div>
    );

  if (openId) {
    const i = list.findIndex((x) => x.entry.id === openId);
    return (
      <div>
        <button onClick={() => onOpen(null)} className="mb-4 text-sm text-primary hover:underline">← 目录</button>
        {i < 0 ? (
          <p className="text-sm text-muted-foreground">这道题不在了，回目录挑一道。</p>
        ) : (
          <ExercisePage
            key={openId}
            x={list[i]}
            no={i + 1}
            next={nextExercise(list.filter((x) => x.entry.id !== openId))}
            onSaved={onSaved}
            onOpen={onOpen}
            onBack={() => onOpen(null)}
          />
        )}
      </div>
    );
  }

  const cur = nextExercise(list);
  const passed = list.filter((x) => x.passed).length;
  const today = passedOn(list, todayStr());
  const stages = [...new Set(list.map((x) => x.stage))];
  return (
    <div className="space-y-6">
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">题目还没同步下来，刷新一下。也可以先去草稿纸写着玩。</p>
      ) : cur ? (
        <div className={cn(CARD, "flex flex-wrap items-center gap-4 border-primary/40")}>
          <div className="min-w-[12rem] flex-1">
            <p className="text-sm text-muted-foreground">
              {today > 0 ? `今天过了 ${today} 道，够了。还想写的话：` : cur.work ? "接着上次的写" : "今天这一道"}
            </p>
            <h2 className={CARD_TITLE}>{cur.entry.title}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              已经过了 {passed}/{list.length} 道 · {cur.stage}
            </p>
          </div>
          <Button size="lg" variant={today > 0 ? "outline" : "default"} onClick={() => onOpen(cur.entry.id)}>
            打开
          </Button>
        </div>
      ) : (
        <div className={CARD}>
          <h2 className={CARD_TITLE}>{list.length} 道全过了</h2>
          <p className="mt-1 text-sm text-muted-foreground">跟我说一声「代码题写完了」，我出下一批。</p>
        </div>
      )}

      <button onClick={() => onOpen("scratch")} className="text-sm text-primary hover:underline">
        打开草稿纸，随便写点 Python →
      </button>

      {stages.map((s) => (
        <section key={s}>
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">{s}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((x, i) =>
              x.stage !== s ? null : (
                <button
                  key={x.entry.id}
                  onClick={() => onOpen(x.entry.id)}
                  className={cn(CARD_BTN, "flex items-center gap-3 px-3 py-2.5", x === cur && "border-primary/50")}
                >
                  <span className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{i + 1}</span>
                  <span className={cn("min-w-0 flex-1 text-sm", !x.passed && x !== cur && "text-muted-foreground")}>{x.entry.title}</span>
                  {x.fb && <span className="shrink-0 text-xs text-primary">有点评</span>}
                  {x.passed && <Check className="size-4 shrink-0 text-emerald-600" aria-label="已通过" />}
                </button>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
