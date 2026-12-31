/** 每条内容底下「我的笔记」：按钮 + 编辑框。 */
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { READ_BODY } from "@/lib/ui";

/**
 * 「我的备注」——每条内容里她自己的自留地（2026-09-21 Rosie：「不然我现在只能读，不能选择记录什么」）。
 *
 * ⚠️ 存 `meta.myNote`，**别跟 `meta.notes` 混**：`notes` 是我注入的学习点（英语精读卡里那行 📝），
 * 这个 myNote 才是她自己敲的。两者显示位置、颜色都不同，改的时候别串。
 *
 * ⚠️ **入口必须在卡片顶部**（2026-09-21 当天返工）：第一版只把「加备注」放在卡片最底下，
 * 结果素养线那些千字长文她根本滚不到底、以为功能没做——**长内容的操作入口一律放顶部**，
 * 所以编辑状态由外层 EntryDoc/ReadingCard 持有（`noting`），顶部按钮点开、编辑框展示在正文下。
 *
 * ⚠️ 刻意**不参与 `done` 判定**：记不记是她的自由，不该又变成一个打卡负担
 * （默写/交作业已经各自管着完成状态了）。
 */
export function NoteButton({ note, accent, onOpen }: { note: string; accent: string; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      title="记一笔自己的想法：想到什么、跟工作怎么对上、哪里还没懂"
      className="shrink-0 rounded-full px-2.5 py-0.5 text-xs transition-colors hover:opacity-80"
      style={
        note
          ? { background: accent + "22", color: accent }
          : { border: "1px dashed " + accent + "77", color: accent }
      }
    >
      {note ? "✎ 备注" : "✎ 加备注"}
    </button>
  );
}

export function MyNote({
  note,
  accent,
  editing,
  setEditing,
  onSave,
}: {
  note: string;
  accent: string;
  editing: boolean;
  setEditing: (v: boolean) => void;
  onSave: (v: string) => void;
}) {
  const [draft, setDraft] = useState(note);
  // 云端同步把这条冲回来时草稿跟上；她正在编辑就别抢她的字
  useEffect(() => {
    if (!editing) setDraft(note);
  }, [note, editing]);

  function commit(v: string) {
    onSave(v.trim());
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="mt-3">
        <p className="mb-1 text-xs font-medium" style={{ color: accent }}>✎ 我的备注</p>
        <textarea
          data-draft="1"
          autoFocus
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft(note);
              setEditing(false);
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit(draft);
            }
          }}
          placeholder="随手记：想到什么、跟工作怎么对上、哪里还没懂…"
          className={cn("w-full resize-y rounded-lg border p-2.5 outline-none", READ_BODY)}
          style={{ borderColor: accent + "66", background: accent + "08" }}
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => commit(draft)}
            className="rounded-md px-2.5 py-1 text-xs text-primary-foreground"
            style={{ background: accent }}
          >
            保存
          </button>
          <button
            onClick={() => {
              setDraft(note);
              setEditing(false);
            }}
            className="rounded-md border px-2.5 py-1 text-xs hover:bg-accent"
          >
            取消
          </button>
          <span className="text-xs text-muted-foreground">Ctrl+Enter 保存 · Esc 取消 · 换行直接回车</span>
        </div>
      </div>
    );
  }

  if (!note) return null; // 空备注不占地方，入口在顶部那枚「✎ 加备注」

  return (
    <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: accent + "99", background: accent + "0a" }}>
      <div className="mb-1 flex items-center gap-2">
        <span className="text-xs font-medium" style={{ color: accent }}>✎ 我的备注</span>
        <button onClick={() => setEditing(true)} className="ml-auto text-xs text-muted-foreground hover:text-foreground">
          编辑
        </button>
      </div>
      <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>{note}</p>
    </div>
  );
}
