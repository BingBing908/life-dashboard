/** 板块页的骨架：按日期折叠的看板、通用学习板块、英语板块、手动加一条。 */
import { useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Collapse } from "@/components/Collapse";
import { cn } from "@/lib/utils";
import { todayStr } from "@/lib/dates";
import { type Entry } from "./data";
import { type BoardCfg } from "./boardCfg";
import { EntryDoc } from "./EntryDoc";
import { ReadingCard } from "./Dictation";

/** 通用板块（英语/语文/AI/历史）：当天展开，历史按日期折叠 */
/** 按日期分组的折叠看板（日日学各板块共用）：今天/最新那天默认展开，每条用 renderItem 渲染 */
function DateGroupedBoard({
  entries,
  cfg,
  renderItem,
  emptyText,
}: {
  entries: Entry[];
  cfg: BoardCfg;
  renderItem: (e: Entry) => React.ReactNode;
  emptyText?: string;
}) {
  const today = todayStr();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const byDate = new Map<string, Entry[]>();
  for (const e of entries) {
    const d = e.entry_date || "未标日期";
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(e);
  }
  const dates = [...byDate.keys()].sort((a, b) => (a < b ? 1 : -1));
  const primary = dates.includes(today) ? today : dates[0];
  if (dates.length === 0) {
    return emptyText ? <p className="py-10 text-sm text-muted-foreground">{emptyText}</p> : null;
  }
  return (
    <div className="space-y-3">
      {dates.map((d) => {
        const isToday = d === today;
        const isOpen = open[d] ?? d === primary;
        const items = byDate.get(d)!;
        return (
          <section key={d} className="rounded-xl border bg-card">
            <button
              onClick={() => setOpen((o) => ({ ...o, [d]: !isOpen }))}
              className="flex w-full items-center gap-2 px-4 py-3 text-left"
            >
              {isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
              <span className="text-sm font-medium" style={{ color: isToday ? cfg.c.sub : undefined }}>
                {isToday ? "今天" : d}
              </span>
              <span className="text-xs text-muted-foreground">
                {items.map((i) => i.kind).filter(Boolean).join(" · ")}
              </span>
              {isToday && (
                <span className="ml-auto rounded-full px-2 py-0.5 text-xs" style={{ background: cfg.c.bg, color: cfg.c.text }}>
                  今日
                </span>
              )}
            </button>
            {isOpen && <div className="space-y-2 px-4 pb-4">{items.map(renderItem)}</div>}
          </section>
        );
      })}
    </div>
  );
}

/** 通用学习板块（AI/历史/金融/PM/语文）：加一条 + 按日期折叠（DateGroupedBoard） */
export function LearningBoard({
  cfg,
  entries,
  onAdd,
  onPatch,
}: {
  cfg: BoardCfg;
  entries: Entry[];
  onAdd: (kind: string, title: string, body: string) => void;
  onPatch: (id: string, patch: Record<string, unknown>) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">平时内容我帮你更新；也可以自己加一条</p>
        <Button size="sm" variant="outline" onClick={() => setAdding((v) => !v)}>
          <Plus className="size-4" /> 加一条
        </Button>
      </div>
      {adding && <AddEntryForm kinds={cfg.kinds!} onAdd={(k, t, b) => { onAdd(k, t, b); setAdding(false); }} />}
      <DateGroupedBoard
        entries={entries}
        cfg={cfg}
        emptyText={adding ? undefined : `还没有内容。晚上发我「${cfg.name}学完了，换新的」，我更新进来；你打开就能看到。`}
        renderItem={(e) => <EntryDoc key={e.id} entry={e} accent={cfg.c.accent} onPatch={onPatch} />}
      />
    </div>
  );
}

/** 英语板块：精读卡（ReadingCard）+ 其它（谚语等用 EntryDoc）；按日期折叠，今天展开 */
export function EnglishBoard({ cfg, entries, onPatch }: { cfg: BoardCfg; entries: Entry[]; onPatch: (id: string, patch: Record<string, unknown>) => void }) {
  return (
    // 当天新加了内容才自己展开；平时让位给上面的新概念
    <Collapse
      title="之前的内容"
      count={entries.length}
      hint="短文、谚语、场景对话和批改过的练习"
      defaultOpen={entries.some((e) => e.entry_date === todayStr())}
    >
      <DateGroupedBoard
        entries={entries}
        cfg={cfg}
        renderItem={(e) =>
          e.kind === "精读文章" ? (
            <ReadingCard key={e.id} entry={e} accent={cfg.c.accent} onPatch={onPatch} />
          ) : (
            <EntryDoc key={e.id} entry={e} accent={cfg.c.accent} onPatch={onPatch} />
          )
        }
      />
    </Collapse>
  );
}

function AddEntryForm({ kinds, onAdd }: { kinds: string[]; onAdd: (k: string, t: string, b: string) => void }) {
  const [kind, setKind] = useState(kinds[0]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <div className="mb-4 rounded-xl border bg-muted/30 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-md border">
          {kinds.map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={cn("px-3 py-1 text-sm", kind === k ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
            >
              {k}
            </button>
          ))}
        </div>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题（可选）" className="min-w-40 flex-1" />
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="内容"
        className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary/40"
      />
      <div className="mt-2 flex justify-end">
        <Button size="sm" onClick={() => { if (title.trim() || body.trim()) { onAdd(kind, title.trim(), body.trim()); setTitle(""); setBody(""); } }}>
          <Plus className="size-4" /> 添加
        </Button>
      </div>
    </div>
  );
}
