/** 时间轴用到的行和卡片：ThreeRowCard（当前）、ItemRow（本周）、CompactRow、就地编辑段落。 */
import { useState } from "react";
import { ExternalLink, Play, Trash2 } from "lucide-react";
import { DoneToggle, type PlanState } from "@/components/DoneToggle";
import { EditableText } from "@/components/EditableText";
import { cn } from "@/lib/utils";
import { CARD } from "@/lib/ui";
import { openLink } from "@/lib/openLink";
import { TRACKS, type PlanItem, type Track } from "./data";
import { TRACK_STYLE, detailScopeHint } from "./domains";

/** 多行就地编辑（详解用；EditableText 是单行的）。键位同日程编辑区：Enter 保存、
 *  Ctrl+Enter 换行、Esc 取消。允许存空（清掉说明后显示占位）。 */
function EditableParagraph({
  value,
  onSave,
  placeholder,
  className,
  inputClassName,
}: {
  value: string;
  onSave: (v: string) => void;
  placeholder: string;
  /** 传了就整体替换默认样式（标题复用这个组件时用） */
  className?: string;
  inputClassName?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const commit = () => {
    if (draft.trim() !== value.trim()) onSave(draft.trim());
    setEditing(false);
  };
  if (editing) {
    return (
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (e.ctrlKey) {
              const el = e.currentTarget;
              const s = el.selectionStart;
              setDraft(draft.slice(0, s) + "\n" + draft.slice(el.selectionEnd));
              requestAnimationFrame(() => {
                el.selectionStart = el.selectionEnd = s + 1;
              });
            } else {
              commit();
            }
          }
        }}
        rows={Math.max(2, draft.split("\n").length)}
        className={
          inputClassName ??
          "mt-2 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none ring-1 ring-primary/30"
        }
      />
    );
  }
  return (
    <p
      role="button"
      tabIndex={0}
      title="点击修改（Enter 保存 · Ctrl+Enter 换行）"
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className={className ?? "mt-2 cursor-text text-sm leading-relaxed whitespace-pre-line text-muted-foreground"}
    >
      {value || <span className="opacity-60">{placeholder}</span>}
    </p>
  );
}

/** 细进度条（左侧时间轴每站挂一条，把「完成了多少/一共多少」画在轴上） */
export function MiniBar({ done, total, color }: { done: number; total: number; color: string }) {
  return (
    <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-muted">
      <span
        className="block h-full rounded-full transition-all"
        style={{ width: total > 0 ? `${(done / total) * 100}%` : 0, background: color }}
      />
    </span>
  );
}

/* ColHead / DoneStrip 已删（2026-07-29）：按状态分栏那版被换成「单栏 + 换色沉底」，
   已决定的条目不再压缩成窄条，所以这两个组件没有调用方了。历史做法见 git log。 */
/** 「今天」紧凑清单的一行：时间｜标题｜详解截断｜状态键｜视频。刻意不放笔记框和详解全文——
 *  那是「当前」的活儿，这里只求一屏扫完 + 随手补勾。 */
export function CompactRow({
  title,
  timeSlot,
  detail,
  url,
  state,
  canCheck,
  onDone,
  onSkip,
  onClear,
}: {
  title: string;
  timeSlot: string | null;
  detail: string | null;
  url: string | null;
  state: PlanState;
  canCheck: boolean;
  onDone: () => void;
  onSkip: () => void;
  onClear: () => void;
}) {
  const done = state === "done";
  const skip = state === "skip";
  return (
    // 已决定的只换底色（完成绿 / 未完成黄），行高不变、内容不压缩——跟「当前」的卡片同一套语言
    <div
      className={cn(
        "grid items-center gap-3 border-b px-3 py-2 last:border-b-0",
        done ? "bg-emerald-50/50" : skip ? "bg-amber-50/50" : "hover:bg-accent/30",
      )}
      style={{ gridTemplateColumns: "94px minmax(0,1fr) minmax(0,1.1fr) auto auto" }}
    >
      <span className="text-[11px] tabular-nums text-muted-foreground">{timeSlot ?? "—"}</span>
      <span className={cn("truncate text-sm", done && "text-muted-foreground line-through decoration-1")}>
        {title}
      </span>
      <span className="truncate text-xs text-muted-foreground">{detail ?? ""}</span>
      <DoneToggle
        state={state}
        canComplete={canCheck}
        disabledHint="先去「当前」写一句「做了什么」才能打勾"
        size="sm"
        onDone={onDone}
        onSkip={onSkip}
        onClear={onClear}
      />
      {url ? (
        <button
          onClick={() => openLink(url)}
          className="shrink-0 rounded-md border px-2 py-1 text-xs text-primary hover:bg-accent"
          title={url}
        >
          视频
        </button>
      ) : (
        <span className="w-[42px]" />
      )}
    </div>
  );
}

export function TrackTag({ t }: { t: Track }) {
  const s = TRACK_STYLE[t];
  const name = TRACKS.find((x) => x.key === t)?.name ?? t;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px]", s.bg, s.text)}>
      <span className={cn("size-1.5 rounded-full", s.dot)} />
      {name}
    </span>
  );
}

export function ItemRow({
  item,
  withCheck,
  hideTag = false,
  state,
  noteVal,
  onNote,
  onDone,
  onSkip,
  onClear,
  onRename,
  onDelete,
  onSetDetail,
  noteGate = true,
}: {
  item: PlanItem;
  withCheck: boolean;
  hideTag?: boolean;
  state: PlanState;
  noteVal: string;
  onNote: (v: string) => void;
  onDone: () => void;
  onSkip: () => void;
  onClear: () => void;
  onRename: (v: string) => void;
  onDelete?: () => void; // 「今天不做这个」——所有条目都有（2026-09-22 起不再区分种子/计划外）
  /**
   * 写这条的「说明/备注」（plan_items.detail）。
   * ⚠️ 2026-09-22 她要的就是这个入口：「我发现我没办法写今天以外其他计划的详细信息」。
   * detail **挂在条目上、不挂在某一天**，所以只要这条是「每周这一天」，写一次每周都看得到
   * ——她自己确认过这个预期（「我备注了一次后每周的这天都应该可以看到详细信息」）。
   * 占位文案会按 days 区分「仅这一天」和「每周X」，让她当场看出这次写的会影响到哪些天。
   */
  onSetDetail?: (v: string) => void;
  noteGate?: boolean; // 补卡过去的天不门控笔记
}) {
  const done = state === "done";
  const decided = state !== "pending";
  const needsNote =
    item.track === "english" ||
    item.track === "cert" ||
    item.track === "ai" ||
    item.track === "reading";
  const canCheck = !noteGate || !needsNote || done || noteVal.trim().length > 0;
  const showNote = withCheck && needsNote;
  const notePlaceholder =
    item.track === "reading"
      ? "看到哪本书的哪里？如：《她对此感到厌烦》第3章"
      : item.track === "english"
        ? "今天做了什么？如：刷完001"
        : "看了哪个视频 / 做了什么？";
  return (
    <div className={cn("group rounded-lg border px-4 py-3.5", withCheck && decided && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        {withCheck && (
          <DoneToggle
            state={state}
            canComplete={canCheck}
            onDone={onDone}
            onSkip={onSkip}
            onClear={onClear}
            size="sm"
            disabledHint="先写「做了什么」才能标记完成"
          />
        )}
        <span className="shrink-0 text-sm text-muted-foreground sm:w-28">{item.time_slot}</span>
        {!hideTag && <TrackTag t={item.track} />}
        <div className="min-w-[7rem] flex-1">
          <EditableText
            value={item.title}
            onSave={onRename}
            className={cn("block text-[15px] font-medium", withCheck && done && "line-through")}
            inputClassName="w-full text-[15px]"
          />
          {onSetDetail ? (
            <EditableParagraph
              value={item.detail ?? ""}
              onSave={onSetDetail}
              placeholder={
                detailScopeHint(item) === "once"
                  ? "＋写点说明（只这一天看得到）"
                  : `＋写点说明（写一次，${detailScopeHint(item)}都看得到）`
              }
              className="mt-0.5 block text-[13px] leading-snug text-muted-foreground"
              inputClassName="w-full text-[13px]"
            />
          ) : (
            item.detail && (
              <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground" title={item.detail}>
                {item.detail}
              </p>
            )
          )}
        </div>
        {item.url && (
          <button
            className="flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm text-primary hover:bg-accent"
            title="打开跟练视频"
            onClick={() => openLink(item.url!)}
          >
            <ExternalLink className="size-4" /> 跟练
          </button>
        )}
        {onDelete && (
          <button
            className="invisible shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
            title="今天不做这个（只影响今天，明天照旧）"
            onClick={onDelete}
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      {showNote && (
        <input
          value={noteVal}
          onChange={(e) => onNote(e.target.value)}
          placeholder={done ? "已完成" : notePlaceholder + "（写了才能打勾）"}
          className="mt-2 h-8 w-full rounded-md border bg-background px-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/40"
        />
      )}
    </div>
  );
}

/** 今天视图的大卡片：完成状态 + 明细时间 + 标题 + 打开 / 详解 / 网址 / 我做了什么 */
export function ThreeRowCard({
  title,
  timeSlot,
  detail,
  url,
  state,
  noteRequired,
  notePlaceholder,
  noteVal,
  onNote,
  onDone,
  onSkip,
  onClear,
  onDelete,
  onSetUrl,
  onEditTitle,
  onEditDetail,
  onEditSlot,
}: {
  title: string;
  timeSlot?: string | null;
  detail: string | null;
  url: string | null;
  state: PlanState;
  noteRequired: boolean;
  notePlaceholder: string;
  noteVal: string;
  onNote: (v: string) => void;
  onDone: () => void;
  onSkip: () => void;
  onClear: () => void;
  onDelete?: () => void; // 「今天不做这个」——所有条目都有
  onSetUrl?: (v: string) => void; // 仅计划外传，点「＋加链接」就地写链接
  /** 2026-09-20 Rosie：「我未必按你安排的学一模一样」——计划卡的标题/详解/时间全部可就地改。
   *  三个都可选：工作卡（来自待办）不传就保持只读。 */
  onEditTitle?: (v: string) => void;
  onEditDetail?: (v: string) => void;
  onEditSlot?: (v: string) => void;
}) {
  const done = state === "done";
  const skip = state === "skip";
  const canCheck = !noteRequired || done || noteVal.trim().length > 0;
  return (
    // 已决定的**不压缩、不折叠**，只换颜色（2026-07-29 Rosie 定）：已完成绿、未完成黄。
    // 用淡底 + 左色条而不是实心色块——面积大但强度低，扫得见又不刺眼。
    // 也不再整卡 opacity-60：那会让笔记文字一起变灰、看不清。
    <div
      className={cn(
        CARD,
        "border-l-4",
        done && "border-emerald-300 border-l-emerald-500 bg-emerald-50/40",
        skip && "border-amber-300 border-l-amber-500 bg-amber-50/40",
        !done && !skip && "border-l-transparent",
      )}
    >
      {/* 一行的顺序（2026-07-29 Rosie 定）：时间 · 标题 …… 视频 · 状态键 · 删除。
          状态键从最左挪到最右——最好的位置该给标题，不该给每张卡都长一样的两个按钮。
          ⚠️ `flex-wrap` + 标题 `min-w-[7rem]` 是手机上的救命稻草：时段徽标 + 两个状态键 + 垃圾桶
          本来就占掉 272px，360px 的屏上留给标题只剩 ~30px，`min-w-0` 让它真的缩到那么窄
          ⇒ **中文标题被压成竖排、一行一个字**。给了最小宽度，放不下的按钮会自己换到第二行。
          宽屏上宽度绰绰有余，这两个类都不生效，桌面端一个像素不变。 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {onEditSlot ? (
          <EditableText
            value={timeSlot ?? ""}
            onSave={onEditSlot}
            placeholder="＋时间"
            className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground"
            inputClassName="w-28 text-xs"
          />
        ) : (
          timeSlot && (
            <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
              {timeSlot}
            </span>
          )
        )}
        {onEditTitle ? (
          // 标题用多行组件（2026-09-20 修）：原来是单行 EditableText，她粘贴三行会被浏览器
          // 压成一行。现在 Ctrl+Enter 换行、Enter 保存，保存时 Page 按行拆成多条（一行一个事件）
          <EditableParagraph
            value={title}
            onSave={onEditTitle}
            placeholder="条目名"
            className={cn("min-w-[7rem] flex-1 cursor-text text-base font-medium whitespace-pre-line", done && "line-through")}
            inputClassName="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-base font-medium outline-none ring-1 ring-primary/30"
          />
        ) : (
          <span className={cn("min-w-[7rem] flex-1 text-base font-medium", done && "line-through")}>{title}</span>
        )}
        {url && (
          <button
            onClick={() => openLink(url)}
            title={url}
            className="flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm text-primary hover:bg-accent"
          >
            <Play className="size-3.5" /> 视频
          </button>
        )}
        <DoneToggle
          state={state}
          canComplete={canCheck}
          onDone={onDone}
          onSkip={onSkip}
          onClear={onClear}
          disabledHint="先写「做了什么」才能标记完成"
        />
        {onDelete && (
          <button onClick={onDelete} title="今天不做这个（只影响今天，明天照旧）" className="shrink-0 text-muted-foreground hover:text-destructive">
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      {onEditDetail ? (
        <EditableParagraph value={detail ?? ""} onSave={onEditDetail} placeholder="＋写点说明（怎么学由你定，点击编辑）" />
      ) : (
        detail && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</p>
      )}
      {onSetUrl ? (
        // 计划外（自己加的）：给一行可就地编辑的链接，点一下即可写/改
        <div className="mt-1.5 flex items-center gap-2 text-xs">
          <span className="shrink-0 text-muted-foreground">链接</span>
          <EditableText
            value={url ?? ""}
            onSave={onSetUrl}
            placeholder="＋ 加个链接（可选）"
            className="min-w-0 flex-1 truncate text-primary/80"
            inputClassName="w-full text-xs"
          />
        </div>
      ) : null
      /* 原来这儿还会把整条网址用小字铺出来——跟右上角那个按钮完全重复，而且
         等宽长网址是整张卡最丑的一处（2026-07-29 Rosie 指出）。已删除，
         要打开就点「视频」，想看地址 hover 按钮有 title。 */
      }
      <input
        value={noteVal}
        onChange={(e) => onNote(e.target.value)}
        placeholder={done ? "已完成" : notePlaceholder + (noteRequired ? "（写了才能打勾）" : "（选填）")}
        className="mt-2.5 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-1 focus:ring-primary/40"
      />
    </div>
  );
}
