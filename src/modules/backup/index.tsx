import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Download, DatabaseBackup, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CARD, CARD_TITLE, PAGE } from "@/lib/ui";
import { daysBetween, formatDateCn, localDateOf, todayStr } from "@/lib/dates";
import { offlineState, storageKept, warmOffline, type OfflineState } from "@/lib/offline";
import type { AppModule } from "../types";
import {
  compare,
  lastBackup,
  liveCount,
  parseBackup,
  restore,
  saveFile,
  settle,
  snapshot,
  tableLabel,
  undoRestore,
  type Diff,
  type Kind,
  type Outcome,
  type Plan,
} from "./data";

function Card() {
  const last = lastBackup();
  return <p className="text-sm text-muted-foreground">{last ? `上次存在 ${formatDateCn(last)}` : "这台设备还没存过"}</p>;
}

/**
 * ⚠️ 恢复的过程放在模块级，不能只放组件 state：选完文件窗口重新获得焦点 ⇒ App 触发同步 ⇒
 * 拉到新数据就用 key 重挂载整个页面，刚读进来的文件会当场消失。撤销用的旧数据同理。
 *
 * ⚠️ 「正在做什么」和报错也放在这里（2027-01-01）：比对跑到一半页面被重挂载时，
 * 干活的是旧的那个组件实例，新实例要是自己记一份 busy，按钮就又能点了，比对结果和报错它也收不到。
 * 所以新旧实例读同一份（`useSyncExternalStore`），改动一律走 `put`。
 */
interface Kept {
  plan: Plan | null;
  picked: Set<string>;
  outcome: Outcome | null;
  undone: string;
  /** 正在做的事（「正在比对…」）；空串＝闲着 */
  busy: string;
  err: string;
}
let kept: Kept = { plan: null, picked: new Set(), outcome: null, undone: "", busy: "", err: "" };
const keptListeners = new Set<() => void>();
function put(p: Partial<Kept>): void {
  kept = { ...kept, ...p }; // 每次换一个新对象：useSyncExternalStore 靠引用变没变判断要不要重画
  for (const fn of [...keptListeners]) fn();
}
function subscribeKept(fn: () => void): () => void {
  keptListeners.add(fn);
  return () => {
    keptListeners.delete(fn);
  };
}
const readKept = (): Kept => kept;

const KINDS: { key: Kind; title: string; hint: string }[] = [
  { key: "missing", title: "现在没有的", hint: "备份里有，现在完全找不到" },
  { key: "deleted", title: "后来删掉的", hint: "备份之后你删了，想要回来再勾" },
  { key: "changed", title: "后来改过的", hint: "勾上会换回备份里的样子，现在的内容会被盖掉" },
];

/** 一张表里同一类的行：一行汇总，点开逐条勾 */
function Group({ rows, picked, onPick }: { rows: Diff[]; picked: Set<string>; onPick: (ids: string[], on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const on = rows.filter((r) => picked.has(r.id)).length;
  const name = tableLabel(rows[0].table);
  return (
    <li className="border-t py-2 first:border-t-0">
      <div className="flex items-center gap-2.5">
        <input
          type="checkbox"
          aria-label={`全选${name}`}
          checked={on === rows.length}
          ref={(el) => {
            if (el) el.indeterminate = on > 0 && on < rows.length;
          }}
          onChange={() => onPick(rows.map((r) => r.id), on !== rows.length)}
          className="size-4 shrink-0 accent-primary"
        />
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left">
          <span className="min-w-0">{name}</span>
          <span className="shrink-0 text-sm text-muted-foreground">{on ? `${on}/${rows.length}` : rows.length} 条</span>
          <ChevronRight className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
        </button>
      </div>
      {open && (
        <ul className="mt-1 space-y-1.5 pl-6.5">
          {rows.map((r) => (
            <li key={r.id}>
              <label className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" checked={picked.has(r.id)} onChange={(e) => onPick([r.id], e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                <span className="min-w-0 break-words">
                  {r.label}
                  {r.detail && <span className="block text-muted-foreground">{r.detail}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function SaveCard({ unsynced }: { unsynced: number | null }) {
  const [msg, setMsg] = useState("");
  const [last, setLast] = useState(lastBackup);
  const [saving, setSaving] = useState(false);
  const days = last ? daysBetween(last, todayStr()) : null;
  return (
    <section className={CARD}>
      <h2 className={CARD_TITLE}>存一份</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        把所有记录存成一个文件，放在你自己手里。
        {days === null ? "这台设备还没存过。" : days === 0 ? "今天存过了。" : `上次是 ${days} 天前。`}
      </p>
      {!!unsynced && (
        <p className="mt-2 text-sm text-amber-700">有 {unsynced} 张表没连上云端。现在存的只有这台设备上的内容，别的设备上新记的可能不在里面。</p>
      )}
      <Button
        className="mt-3"
        disabled={unsynced === null || saving}
        onClick={() => {
          setMsg("");
          setSaving(true); // 读库 + 弹分享面板要一会儿，这期间再点会存出两份
          snapshot()
            .then(async (b) => {
              if (!(await saveFile(b))) return;
              setLast(lastBackup());
              setMsg(`存出去 ${liveCount(b)} 条记录。电脑上去「下载」文件夹里找。`);
            })
            .catch((e: unknown) => setMsg(`没存成：${String(e)}`))
            .finally(() => setSaving(false));
        }}
      >
        <Download className="size-4" /> {unsynced === null ? "正在和云端对齐…" : "存成文件"}
      </Button>
      {msg && <p className="mt-2 text-sm">{msg}</p>}
      <p className="mt-3 text-sm text-muted-foreground">文件没有加密，谁拿到都能打开看，别发到群里。</p>
    </section>
  );
}

function RestoreCard({ unsynced, onRecheck }: { unsynced: number | null; onRecheck: () => Promise<number> }) {
  const st = useSyncExternalStore(subscribeKept, readKept);
  const input = useRef<HTMLInputElement>(null);
  const { plan, picked, outcome, undone, busy, err } = st;

  // ⚠️ 三个动作开头都看模块级的 `kept.busy`，不看这次渲染拿到的那份：
  // 按钮的 disabled 要等重画才生效，而「已经有一个在跑」必须当场就拦得住。
  async function open(file: File) {
    if (kept.busy) return;
    put({ err: "", busy: "正在比对…" });
    try {
      const b = parseBackup(await file.text());
      if ((await onRecheck()) > 0) throw new Error("云端没连上，现在不能恢复：不知道别的设备上改过什么。等同步好了再试。");
      const next = await compare(b);
      put({ plan: next, picked: new Set(next.diffs.filter((d) => d.kind === "missing").map((d) => d.id)), outcome: null, undone: "" });
    } catch (e) {
      put({ plan: null, err: e instanceof Error ? e.message : String(e) });
    } finally {
      put({ busy: "" });
    }
  }

  async function apply() {
    if (!plan || kept.busy) return;
    const rows = plan.diffs.filter((d) => picked.has(d.id));
    const over = rows.filter((d) => d.kind === "changed").length;
    if (!window.confirm(`恢复 ${rows.length} 条？${over ? `其中 ${over} 条会盖掉现在的内容。` : ""}`)) return;
    put({ err: "", busy: "正在恢复…" });
    try {
      const r = await restore(rows);
      put({ plan: null, picked: new Set(), outcome: r });
    } catch (e) {
      put({ err: `恢复中断了：${String(e)}` });
    } finally {
      put({ busy: "" });
    }
  }

  async function undo() {
    if (!outcome || kept.busy) return;
    put({ busy: "正在撤销…" });
    try {
      const r = await undoRestore(outcome.undo);
      put({ outcome: null, undone: `撤销了 ${r.done} 条。${r.skipped ? `有 ${r.skipped} 条在恢复之后又改过，没动。` : ""}` });
    } catch (e) {
      put({ err: `撤销中断了：${String(e)}` });
    } finally {
      put({ busy: "" });
    }
  }

  return (
    <section className={CARD}>
      <h2 className={CARD_TITLE}>从文件恢复</h2>
      <p className="mt-1 text-sm text-muted-foreground">选了文件只是先比对，列出哪些不一样，由你挑要恢复哪些。备份之后新记的内容不会动。</p>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // 同一个文件再选一次也要触发
          if (f) void open(f);
        }}
      />
      <Button variant="outline" className="mt-3" disabled={!!busy || unsynced === null} onClick={() => input.current?.click()}>
        <Upload className="size-4" /> {busy || "选备份文件"}
      </Button>
      {err && <p className="mt-2 text-sm text-destructive">{err}</p>}

      {plan && (
        <div className="mt-4 space-y-4">
          <p className="text-sm">
            {/* 文件里的 at 缺了或者不是日期时，别显示「NaN月NaN日」 */}
            {localDateOf(plan.at) ? `这份存在 ${formatDateCn(localDateOf(plan.at))}，` : "这份文件里没写是哪天存的，"}里面有 {plan.count} 条记录。
            {plan.diffs.length === 0 && "现在的内容都和它对得上，没有要恢复的。"}
          </p>
          {KINDS.map((k) => {
            const rows = plan.diffs.filter((d) => d.kind === k.key);
            if (rows.length === 0) return null;
            const tables = [...new Set(rows.map((d) => d.table))];
            return (
              <div key={k.key}>
                <p className="font-medium">
                  {k.title} <span className="font-normal text-muted-foreground">{rows.length} 条</span>
                </p>
                <p className="mb-1 text-sm text-muted-foreground">{k.hint}</p>
                <ul>
                  {tables.map((t) => (
                    <Group
                      key={t}
                      rows={rows.filter((d) => d.table === t)}
                      picked={picked}
                      onPick={(ids, on) => {
                        const next = new Set(picked);
                        for (const id of ids) {
                          if (on) next.add(id);
                          else next.delete(id);
                        }
                        put({ picked: next });
                      }}
                    />
                  ))}
                </ul>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            {plan.diffs.length > 0 && (
              <Button disabled={picked.size === 0 || !!busy} onClick={() => void apply()}>
                恢复勾选的 {picked.size} 条
              </Button>
            )}
            <Button variant="ghost" disabled={!!busy} onClick={() => put({ plan: null, picked: new Set() })}>
              不恢复了
            </Button>
          </div>
        </div>
      )}

      {outcome && (
        <div className="mt-4 space-y-2 text-sm">
          <p>
            恢复了 {outcome.done} 条。
            {outcome.skipped > 0 && `有 ${outcome.skipped} 条刚刚又被改过，没动。`}
            {outcome.failed > 0 && `有 ${outcome.failed} 条没写进去。`}
          </p>
          {outcome.unsynced > 0 && <p className="text-amber-700">这台设备上已经恢复，但云端没连上，别的设备要等同步好了才看得到。</p>}
          {outcome.done > 0 && (
            <p className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void undo()}>
                撤销这次恢复
              </Button>
              <span className="text-muted-foreground">刷新页面之后就不能撤销了</span>
            </p>
          )}
        </div>
      )}
      {undone && <p className="mt-3 text-sm">{undone}</p>}
    </section>
  );
}

function Page() {
  /** null＝还在同步；数字＝没同步上的表数 */
  const [unsynced, setUnsynced] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void settle()
      .catch(() => 1)
      .then((n) => alive && setUnsynced(n));
    return () => {
      alive = false;
    };
  }, []);
  const recheck = async () => {
    const n = await settle();
    setUnsynced(n);
    return n;
  };
  return (
    <div className={cn(PAGE, "space-y-6")}>
      <h1 className="text-2xl font-semibold">备份</h1>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <SaveCard unsynced={unsynced} />
        <RestoreCard unsynced={unsynced} onRecheck={recheck} />
      </div>
      <OfflineCard />
      {/* 随站分发的开源组件的名称和许可证（public/ 下的静态文件；地址跟着站点的子路径走） */}
      <p className="text-xs text-muted-foreground">
        这个站带着一些开源组件，名称和许可证见
        <a href={`${import.meta.env.BASE_URL}THIRD-PARTY-NOTICES.txt`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          第三方声明
        </a>
        。
      </p>
    </div>
  );
}

/**
 * 这台设备断网时能不能用（lib/offline.ts）。
 * 文件平时会自己存好，这张卡只负责让她出门前能确认一眼；差了的可以当场补。
 * 另有一行说浏览器答没答应长期保留这台设备上的数据（storageKept）——那只是浏览器的表态，文案别写成保证。
 */
function OfflineCard() {
  const [st, setSt] = useState<OfflineState | null>(null);
  const [busy, setBusy] = useState(false);
  const [durable, setDurable] = useState<Awaited<ReturnType<typeof storageKept>> | null>(null);
  useEffect(() => {
    let alive = true;
    void offlineState().then((s) => {
      if (alive) setSt(s);
    });
    void storageKept().then((d) => {
      if (alive) setDurable(d);
    });
    return () => {
      alive = false;
    };
  }, []);
  const missing = st ? st.total - st.cached : 0;
  return (
    <section className={CARD}>
      <h2 className={CARD_TITLE}>断网时能不能用</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {st === null
          ? "正在看…"
          : st.kind === "desktop"
            ? "桌面版的程序本来就在这台电脑上，断网照常能用。"
            : st.kind === "unsupported"
              ? "这个浏览器存不了离线要用的文件，断网时打不开。"
              : st.kind === "unknown"
                ? "现在拿不到文件清单，多半是没联网、而且这台设备还没存过。联网后再来看。"
                : missing === 0
                  ? "这台设备已经存好了。断网也能打开、能记东西，代码题和新概念照常能做；联网后自动同步。"
                  : `还差 ${missing} 个文件没存（共 ${st.total} 个）。联网开着这个站它会自己补齐，也可以现在存。`}
      </p>
      {st?.kind === "ok" && missing > 0 && (
        <Button
          className="mt-3"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void warmOffline()
              .then(setSt)
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "正在存…" : "现在存好"}
        </Button>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        每台设备各存各的，第一次要在有网的时候打开一次。断网期间记的东西先留在这台设备上；
        要是两台设备都改了同一条，联网后以后改的那次为准。
      </p>
      {/* 桌面版的数据在本机的文件里，不归浏览器管，不显示这一行 */}
      {st !== null && st.kind !== "desktop" && durable !== null && (
        <p className="mt-2 text-xs text-muted-foreground">
          {durable === "yes"
            ? "浏览器答应了长期保留这台设备上的数据，一般不会自己清掉；手动清浏览器数据、删掉主屏幕图标还是会没。"
            : durable === "no"
              ? "浏览器没答应长期保留这台设备上的数据：很久不打开这个站，它可能自己清掉这里的记录和离线文件（Safari 大约是 7 天）。已经同步到云端的不会丢，断网时记的、还没同步上去的会丢。建议隔几天联网打开一次。"
              : "这个浏览器查不到它会不会自动清理这台设备上的数据。"}
        </p>
      )}
    </section>
  );
}

const backupModule: AppModule = {
  manifest: {
    id: "backup",
    name: "备份",
    icon: DatabaseBackup,
    description: "把所有记录存成一个文件，需要时挑着恢复",
    defaultSize: { w: 1, h: 1 },
  },
  Card,
  Page,
};

export default backupModule;
