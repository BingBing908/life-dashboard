import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Copy, FolderKanban, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuickAdd } from "@/components/QuickAdd";
import { cn } from "@/lib/utils";
import { CARD, CARD_BTN, CARD_TITLE, PAGE, READ_BODY, SUBCARD } from "@/lib/ui";
import { formatDateCn, todayStr } from "@/lib/dates";
import { uuid } from "@/lib/db";
import { useSubPath } from "@/lib/hashRoute";
import type { AppModule } from "../types";
import {
  STAGES,
  createProject,
  editProject,
  latestLog,
  listProjects,
  loggedThisWeek,
  missingParts,
  removeProject,
  setStage,
  setTitle,
  storyText,
  type Project,
  type ProjectMeta,
  type Stage,
} from "./data";

function Card() {
  const [list, setList] = useState<Project[] | null>(null);
  useEffect(() => {
    listProjects().then(setList).catch(() => setList([]));
  }, []);
  if (list === null) return <p className="text-sm text-muted-foreground">加载中…</p>;
  return <p className="text-sm text-muted-foreground">{list.length ? `共 ${list.length} 个项目` : "每落地一块，记一笔"}</p>;
}

/**
 * 自动保存的输入框：停手 0.6 秒、失焦、离开页面各存一次（同备忘录）。
 * ⚠️ 非受控 + 刻意不跟 props 同步：云同步会冲掉她正在打的字。换项目靠外层的 key 重挂载。
 */
function AutoField({
  label,
  value,
  placeholder,
  rows = 3,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  rows?: number;
  onSave: (v: string) => void;
}) {
  const timer = useRef<number | null>(null);
  const pending = useRef<string | null>(null);
  const save = useRef(onSave);
  save.current = onSave;
  const flush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const v = pending.current;
    if (v === null) return;
    pending.current = null;
    save.current(v);
  }, []);
  useEffect(() => () => flush(), [flush]);
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <textarea
        defaultValue={value}
        rows={rows}
        placeholder={placeholder}
        onBlur={flush}
        onChange={(e) => {
          pending.current = e.target.value;
          if (timer.current !== null) clearTimeout(timer.current);
          timer.current = window.setTimeout(flush, 600);
        }}
        className={cn("field-sizing-content w-full resize-y rounded-lg border bg-card px-3 py-2 outline-none focus:border-primary/50", READ_BODY)}
      />
    </label>
  );
}

function StagePicker({ value, onPick }: { value: Stage; onPick: (s: Stage) => void }) {
  return (
    <div className="flex shrink-0 overflow-hidden rounded-md border">
      {STAGES.map((s) => (
        <button
          key={s.key}
          onClick={() => onPick(s.key)}
          aria-pressed={value === s.key}
          className={cn("px-3 py-1 text-sm transition-colors", value === s.key ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
        >
          {s.name}
        </button>
      ))}
    </div>
  );
}

function StoryPage({ p, onBack }: { p: Project; onBack: () => void }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const text = storyText(p);
  const miss = missingParts(p);
  const copy = () => {
    // 没有剪贴板权限、或者页面不是 https 时 `navigator.clipboard` 本身就不存在，那种是当场抛、不走 .catch
    try {
      navigator.clipboard
        .writeText(text)
        .then(() => setCopied("ok"))
        .catch(() => setCopied("fail"));
    } catch {
      setCopied("fail");
    }
  };
  return (
    <div className={PAGE}>
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft className="size-4" /> {p.title}
      </Button>
      {miss.length > 0 && <p className="mt-3 text-sm text-amber-700">还缺：{miss.join("、")}。补上之后这段才讲得完整。</p>}
      <div className={cn(CARD, "mt-3")}>
        <p className={cn("whitespace-pre-wrap", READ_BODY)}>{text}</p>
      </div>
      <Button size="lg" className="mt-3" onClick={copy}>
        <Copy className="size-4" /> {copied === "ok" ? "已复制" : "复制全文"}
      </Button>
      {copied === "fail" && <p className="mt-2 text-sm text-destructive">没复制上。在上面那段文字上长按或拖选，手动复制。</p>}
    </div>
  );
}

function ProjectPage({
  p,
  onBack,
  onStory,
  onEdit,
  onStage,
  onTitle,
  onDelete,
}: {
  p: Project;
  onBack: () => void;
  onStory: () => void;
  /** 返回的 Promise 在这次改动落库之后才结束（「写一段」要靠它知道什么时候能再点） */
  onEdit: (fn: (m: ProjectMeta) => Partial<ProjectMeta>) => Promise<unknown>;
  onStage: (s: Stage) => void;
  onTitle: (t: string) => void;
  onDelete: () => void;
}) {
  const m = p.m;
  // 「写一段」落库要一小会儿，这期间按钮先停用：连点两下会多出好几条空日志
  const [adding, setAdding] = useState(false);
  const field = (key: "problem" | "how" | "before" | "after" | "mine") => (v: string) => onEdit(() => ({ [key]: v }));
  const logs = [...m.logs].sort((a, b) => b.on.localeCompare(a.on));
  return (
    <div className={cn(PAGE, "space-y-6")}>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" /> 项目台账
        </Button>
        <input
          defaultValue={p.title}
          aria-label="项目名"
          onBlur={(e) => {
            const t = e.target.value.trim();
            if (t && t !== p.title) onTitle(t);
            else e.target.value = p.title;
          }}
          className="min-w-[10rem] flex-1 rounded-md bg-transparent px-2 py-1 text-xl font-semibold outline-none hover:bg-muted focus:bg-muted"
        />
        <StagePicker value={p.stage} onPick={onStage} />
        <Button variant="outline" onClick={onStory}>拼成一段故事</Button>
        <Button variant="ghost" size="icon" title="删除这个项目" className="text-muted-foreground hover:text-destructive" onClick={onDelete}>
          <Trash2 className="size-4" />
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <section className={cn(CARD, "space-y-4")}>
            <AutoField label="解决什么问题" value={m.problem} placeholder="谁、在什么时候、被什么卡住了" onSave={field("problem")} />
            <AutoField label="怎么做的" value={m.how} placeholder="用一个不懂技术的人听得懂的话写" onSave={field("how")} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <AutoField label="落地前" value={m.before} placeholder="比如：每单要人工处理半小时" onSave={field("before")} />
              <AutoField label="落地后" value={m.after} placeholder="比如：七成不用人碰" onSave={field("after")} />
            </div>
          </section>

          <section className={cn(CARD, "space-y-4")}>
            <AutoField label="我亲手写的部分" value={m.mine} placeholder="哪几行、哪个脚本、哪段配置是自己写的。还没有就空着" onSave={field("mine")} />
            <div className="space-y-2 text-sm">
              <p className="font-medium">不开 AI 的时候</p>
              {([["canExplain", "能从头到尾讲清它怎么跑"], ["canChange", "能自己改动它"]] as const).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 py-1">
                  <input type="checkbox" checked={m[k]} onChange={(e) => { const v = e.target.checked; onEdit(() => ({ [k]: v })); }} className="size-4 accent-primary" />
                  {label}
                </label>
              ))}
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className={CARD}>
            <h2 className={cn("mb-1", CARD_TITLE)}>每周一段</h2>
            <p className="mb-3 text-sm text-muted-foreground">这周做了哪个决定、为什么、卡在哪。三五句就行。</p>
            <Button
              variant="outline"
              disabled={adding}
              onClick={() => {
                setAdding(true);
                void onEdit((cur) => ({ logs: [{ id: uuid(), on: todayStr(), text: "" }, ...cur.logs] })).finally(() => setAdding(false));
              }}
            >
              <Plus className="size-4" /> 写一段
            </Button>
            <ul className="mt-3 space-y-3">
              {logs.map((l) => (
                <li key={l.id} className="relative">
                  <AutoField
                    label={formatDateCn(l.on)}
                    value={l.text}
                    placeholder="这周……"
                    onSave={(v) => onEdit((cur) => ({ logs: cur.logs.map((x) => (x.id === l.id ? { ...x, text: v } : x)) }))}
                  />
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title="删掉这一段"
                    className="absolute top-0 right-0 text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      if (!l.text.trim() || window.confirm("删掉这一段？")) onEdit((cur) => ({ logs: cur.logs.filter((x) => x.id !== l.id) }));
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          </section>

          <section className={CARD}>
            <h2 className={cn("mb-1", CARD_TITLE)}>关键决定</h2>
            <p className="mb-3 text-sm text-muted-foreground">别人最常追问的就是这里：当初为什么这么定。</p>
            <ul className="space-y-3">
              {m.decisions.map((d, i) => {
                const save = (key: "what" | "why" | "cost") => (v: string) =>
                  onEdit((cur) => ({ decisions: cur.decisions.map((x) => (x.id === d.id ? { ...x, [key]: v } : x)) }));
                return (
                  <li key={d.id} className={cn(SUBCARD, "space-y-2.5")}>
                    <div className="flex items-center">
                      <span className="text-sm text-muted-foreground">决定 {i + 1}</span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        title="删掉这个决定"
                        className="ml-auto text-muted-foreground hover:text-destructive"
                        onClick={() => {
                          if (!(d.what + d.why + d.cost).trim() || window.confirm("删掉这个决定？"))
                            onEdit((cur) => ({ decisions: cur.decisions.filter((x) => x.id !== d.id) }));
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                    <AutoField label="定了什么" rows={1} value={d.what} onSave={save("what")} />
                    <AutoField label="为什么" rows={2} value={d.why} onSave={save("why")} />
                    <AutoField label="代价是什么" rows={1} value={d.cost} onSave={save("cost")} />
                  </li>
                );
              })}
            </ul>
            <Button variant="outline" className="mt-3" onClick={() => onEdit((cur) => ({ decisions: [...cur.decisions, { id: uuid(), what: "", why: "", cost: "" }] }))}>
              <Plus className="size-4" /> 加一个决定
            </Button>
          </section>
        </div>
      </div>
    </div>
  );
}

function Page() {
  const [list, setList] = useState<Project[] | null>(null);
  const [sub, nav] = useSubPath("projects");
  useEffect(() => {
    listProjects().then(setList).catch(() => setList([]));
  }, []);

  if (list === null)
    return (
      <div className={PAGE}>
        <p className="text-sm text-muted-foreground">加载中…</p>
      </div>
    );

  const patch = (id: string, p: Partial<Project>) => setList((l) => (l ?? []).map((x) => (x.id === id ? { ...x, ...p } : x)));

  if (sub[0]) {
    const p = list.find((x) => x.id === sub[0]);
    if (!p)
      return (
        <div className={PAGE}>
          <Button variant="ghost" size="sm" onClick={() => nav([])}>
            <ArrowLeft className="size-4" /> 项目台账
          </Button>
          <p className="mt-4 text-sm text-muted-foreground">这个项目不在了，可能已经删除。</p>
        </div>
      );
    if (sub[1] === "story") return <StoryPage p={p} onBack={() => nav([p.id])} />;
    return (
      <ProjectPage
        key={p.id}
        p={p}
        onBack={() => nav([])}
        onStory={() => nav([p.id, "story"])}
        onEdit={(fn) => editProject(p.id, fn).then((m) => patch(p.id, { m }))}
        onStage={(stage) => {
          patch(p.id, { stage });
          void setStage(p.id, stage);
        }}
        onTitle={(title) => {
          patch(p.id, { title });
          void setTitle(p.id, title);
        }}
        onDelete={() => {
          if (!window.confirm(`删除「${p.title}」？里面写的内容会一起没掉。`)) return;
          setList(list.filter((x) => x.id !== p.id));
          void removeProject(p.id);
          nav([]);
        }}
      />
    );
  }

  const doing = list.filter((p) => p.stage === "doing");
  return (
    <div className={cn(PAGE, "space-y-6")}>
      <div>
        <h1 className="text-2xl font-semibold">项目台账</h1>
        <p className="mt-1 text-sm text-muted-foreground">AI 项目每落地一块，记在这里。以后复盘、讲项目都从这儿拼。</p>
      </div>
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
        这里的内容会同步到云端，而云端目前谁都能读。别写客户名、账号、内部链接，没公开的数字用比例代替。
      </p>
      <QuickAdd
        placeholder="新项目叫什么，比如：客服邮件自动分类"
        cta="建一个"
        onAdd={(t) => void createProject(t).then((p) => { setList([p, ...list]); nav([p.id]); })}
      />
      {doing.length > 0 && !loggedThisWeek(list) && (
        <p className="text-sm">
          这周还没写项目日志。{" "}
          <button onClick={() => nav([doing[0].id])} className="text-primary hover:underline">
            给「{doing[0].title}」写一段
          </button>
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((p) => {
          const log = latestLog(p);
          const miss = missingParts(p);
          return (
            <button key={p.id} onClick={() => nav([p.id])} className={cn(CARD_BTN, "flex flex-col gap-1.5")}>
              <span className="flex w-full items-start gap-2">
                <span className={cn("min-w-0 flex-1 break-words", CARD_TITLE)}>{p.title}</span>
                <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs">{STAGES.find((s) => s.key === p.stage)?.name}</span>
              </span>
              {log && <span className="line-clamp-2 text-sm text-muted-foreground">{formatDateCn(log.on)}：{log.text}</span>}
              <span className="mt-auto pt-1 text-xs text-muted-foreground">{miss.length ? `还缺：${miss.join("、")}` : "故事齐了"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const projectsModule: AppModule = {
  manifest: {
    id: "projects",
    name: "项目台账",
    icon: FolderKanban,
    description: "每落地一块，记下问题、数字和决定",
    defaultSize: { w: 1, h: 1 },
  },
  Card,
  Page,
};

export default projectsModule;
