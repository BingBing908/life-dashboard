import { getDb, getDeviceId, nowIso } from "@/lib/db";
import { formatDateCn, todayStr } from "@/lib/dates";
import { TABLES, getSyncFailures, isSyncing, runSync, syncDiagnostics, syncEnabled, upsertLocal, type Row } from "@/lib/sync";

/**
 * 整站备份和恢复（2026-12-30）。备份＝把本地库 15 张表原样写进一个 JSON 文件（含软删的行）。
 *
 * ⚠️⚠️ **恢复绝不能做成「整库换回备份」**：那就是被删掉的「一键同步」换个名字，三次覆盖事故都是它。
 * 现在的规矩，一条都别松：
 *   · 先和云端同步成功、再比对；没同步上就不许恢复（不知道别的设备改过什么）。
 *   · **默认只勾「现在彻底没有的」**；后来删掉的、后来改过的，要她自己勾。
 *   · 备份之后新增的内容一律不碰，恢复永远不删东西。
 *   · 写进去的行用**此刻的真实时间**，否则下一轮同步又被云端盖回去。
 *   · 恢复前的样子留在内存里，能撤销。
 */

export interface BackupFile {
  app: "life-dashboard";
  format: 1;
  at: string;
  tables: Record<string, Row[]>;
}

const TABLE_NAME: Record<string, string> = {
  mini_tables: "小表格",
  mini_table_rows: "小表格的行",
  study_subjects: "学习科目（旧）",
  study_sessions: "学习计时（旧）",
  habits: "打卡习惯",
  habit_checkins: "打卡记录",
  plan_items: "日程安排",
  plan_checks: "日程完成记录",
  plan_notes: "日程和待办的笔记",
  treat_log: "饮品零食",
  meal_log: "三餐",
  todos: "待办",
  study_entries: "日日学、书架和项目台账",
  notes: "备忘录",
  app_settings: "体重、补剂和各种设置",
};

/** 除主键外还有唯一约束的表：两台设备可能给同一天各建过一行，按 id 找不到时还要按这个找 */
const NATURAL: Record<string, string[]> = {
  habit_checkins: ["habit_id", "date"],
  plan_checks: ["item_id", "date"],
  plan_notes: ["item_id", "date"],
  meal_log: ["date", "meal"],
};

/** 程序自己用的标记，换回旧值没有意义 */
const SKIP_KEYS = new Set(["plan_seed_version"]);
/** 这几列不算内容 */
const NOT_CONTENT = new Set(["id", "created_at", "updated_at", "device_id"]);

/* ───────── 备份 ───────── */

/** 等正在跑的那轮同步结束，再自己跑一轮。返回没同步上的表数 */
export async function settle(): Promise<number> {
  if (!syncEnabled()) return 0;
  // ⚠️ 断网、或者等了半分钟前一轮还没跑完时，runSync 是「没跑就返回」，不是「跑完了没变化」。
  // 下面两项查的都是以前留下的记录（失败名单、本次会话同步过没有），这一轮没跑它们照样是干净的，
  // 会把「根本没同步」当成「都同步上了」放行恢复。所以没跑＝全部算没同步上。
  //
  // 这两种「没跑」在调用之前自己判，不去读 sync 里那个全局的 lastRunSkipped：
  // 我们这一轮正跑着的时候，App 的定时同步再调一次 runSync 会被拒、把那个标志改成「跳过了」，
  // 读到的就是别人那次的结果（明明同步成功了，却报「云端没连上」）。
  // 下面 isSyncing() 为假之后到 runSync 把自己标成「在跑」之间没有任何等待，别人插不进来。
  if (typeof navigator !== "undefined" && navigator.onLine === false) return TABLES.length;
  await waitIdle();
  if (isSyncing()) return TABLES.length;
  await runSync();
  const bad = new Set(getSyncFailures().map((f) => f.table));
  for (const d of await syncDiagnostics()) if (!d.syncedNow) bad.add(d.table);
  return bad.size;
}

async function waitIdle(): Promise<void> {
  for (let i = 0; i < 100 && isSyncing(); i++) await new Promise((r) => setTimeout(r, 300));
}

export async function snapshot(): Promise<BackupFile> {
  const db = await getDb();
  const tables: Record<string, Row[]> = {};
  for (const t of TABLES) tables[t.name] = await db.select<Row[]>(`SELECT * FROM ${t.name}`);
  return { app: "life-dashboard", format: 1, at: nowIso(), tables };
}

/** 没删的行数，给她看的那个数 */
export function liveCount(b: BackupFile): number {
  // 文件是外面读进来的：某张表不是数组、某一行不是对象都不算数，别在这里抛英文报错
  return Object.values(b.tables).reduce(
    (n, rows) => n + (Array.isArray(rows) ? rows.filter((r) => !!r && typeof r === "object" && !r.deleted_at).length : 0),
    0,
  );
}

const LAST_KEY = "pwt-last-backup";
export function lastBackup(): string | null {
  return localStorage.getItem(LAST_KEY);
}

/**
 * 存成文件。手机和 iPad 走系统分享面板（装成 app 之后点下载链接没有反应），其余走普通下载。
 * 返回 false＝她在分享面板里点了取消。
 */
export async function saveFile(b: BackupFile): Promise<boolean> {
  const name = `个人工具备份-${todayStr()}.json`;
  const file = new File([JSON.stringify(b)], name, { type: "application/json" });
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return false;
      download(file, name);
    }
  } else download(file, name);
  try {
    localStorage.setItem(LAST_KEY, todayStr());
  } catch {
    // 记不住上次是哪天而已
  }
  return true;
}

function download(file: File, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ───────── 比对 ───────── */

export type Kind = "missing" | "deleted" | "changed";

export interface Diff {
  /** 表名 + 主键 */
  id: string;
  table: string;
  kind: Kind;
  label: string;
  /** 「现在 → 备份里」，只有 changed 有 */
  detail: string;
  /** 要写回去的行（还没换时间戳） */
  row: Row;
  /** 比对时这一行的 updated_at；恢复前再核一次，变了就跳过 */
  seenAt: string | null;
}

export interface Plan {
  at: string;
  count: number;
  diffs: Diff[];
}

export function parseBackup(text: string): BackupFile {
  let b: Partial<BackupFile> | null = null;
  try {
    b = JSON.parse(text) as Partial<BackupFile>;
  } catch {
    throw new Error("这个文件打不开，可能没下载完整。");
  }
  if (!b || b.app !== "life-dashboard" || !b.tables || typeof b.tables !== "object") throw new Error("这不是从这里存出去的备份文件。");
  if (b.format !== 1) throw new Error("这份备份是更新的版本存的，先刷新页面再试。");
  // 存出去的文件每张表都是一个数组。不是数组＝文件被改过或者坏了，比对出来的结果不可信，直接不收
  if (
    Array.isArray(b.tables) ||
    Object.values(b.tables).some((rows) => !Array.isArray(rows) || rows.some((r) => !r || typeof r !== "object"))
  )
    throw new Error("这份备份文件里的内容不完整，可能被改过或者没存完整，读不了。");
  return b as BackupFile;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const clip = (v: string, n = 40) => {
  const one = v.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n)}…` : one;
};

const COL_NAME: Record<string, string> = {
  title: "标题", body: "正文", content: "内容", note: "笔记", name: "名字", detail: "说明", calories: "热量",
  time_slot: "时间", days: "星期", status: "状态", done: "完成", due_date: "日期", entry_date: "日期",
  valid_from: "开始日", valid_to: "结束日", value: "值", quadrant: "象限", sugar: "糖度", brand: "牌子",
};

/** 库里存的是代号，给她看的要是人话 */
function show(col: string, v: unknown): string {
  const t = s(v);
  if (col === "status") return ({ done: "做完了", skip: "今天做不了" } as Record<string, string>)[t] ?? t;
  if (col === "done") return t === "1" ? "做完了" : "没做完";
  return t;
}

function changedText(cur: Row, old: Row, cols: string[]): string {
  const named = cols.filter((c) => COL_NAME[c]);
  if (named.length === 0) return "里面的记录不一样";
  const c = named[0];
  const more = cols.length > 1 ? `，另有 ${cols.length - 1} 处不同` : "";
  // 长文章只差中间几个字时，两边开头一样，列出来等于没说
  const a = clip(show(c, cur[c]), 24) || "空";
  const b = clip(show(c, old[c]), 24) || "空";
  return a === b ? `${COL_NAME[c]}有改动${more}` : `${COL_NAME[c]}：现在「${a}」，备份里「${b}」${more}`;
}

function settingLabel(key: string): string {
  const w = key.match(/^weight:(\d{4}-\d{2}-\d{2}):(am|pm)$/);
  if (w) return `体重 · ${formatDateCn(w[1])}${w[2] === "am" ? "早" : "晚"}`;
  const p = key.match(/^supp:(\d{4}-\d{2}-\d{2}):\w+:(.+)$/);
  if (p) return `补剂 · ${formatDateCn(p[1])} ${p[2]}`;
  if (key.startsWith("goal:")) return "四条线的目标";
  if (key.startsWith("roadmap:")) return "2027 路线的进度";
  if (key.startsWith("board:")) return "日日学首页放哪些板块";
  const known: Record<string, string> = { cal_target: "卡路里目标", plan_period_on: "经期模式", plan_cycle_start: "周期开始日" };
  return known[key] ?? key;
}

export async function compare(b: BackupFile): Promise<Plan> {
  const db = await getDb();
  const diffs: Diff[] = [];
  const nameOf = new Map<string, string>(); // 习惯／日程／待办／小表格 id → 名字，给记录类的行起标签用
  const now: Record<string, Row[]> = {};
  for (const t of TABLES) {
    now[t.name] = await db.select<Row[]>(`SELECT * FROM ${t.name}`);
    if (["habits", "plan_items", "todos", "mini_tables"].includes(t.name))
      for (const r of [...(Array.isArray(b.tables[t.name]) ? b.tables[t.name] : []), ...now[t.name]]) nameOf.set(s(r.id), s(r.title ?? r.name));
  }

  const labelOf = (table: string, r: Row): string => {
    const day = r.date ? `${formatDateCn(s(r.date))} · ` : "";
    switch (table) {
      case "habit_checkins":
        return day + (nameOf.get(s(r.habit_id)) ?? "已删的习惯");
      case "plan_checks":
        return day + (nameOf.get(s(r.item_id)) ?? "已删的安排");
      case "plan_notes":
        return day + clip(s(r.note));
      case "meal_log":
        return `${day}${s(r.meal)} ${clip(s(r.content))}`;
      case "treat_log":
        return day + (clip([s(r.brand), s(r.name)].join(" ")) || clip(s(r.note)) || "没写名字");
      case "mini_table_rows": {
        let first = "";
        try {
          first = Object.values(JSON.parse(s(r.data)) as Row).map(s).find((v) => v.trim()) ?? "";
        } catch {
          // 不是合法 JSON：不显示内容
        }
        return `${nameOf.get(s(r.table_id)) ?? "表"} · ${clip(first) || "空行"}`;
      }
      case "app_settings":
        return settingLabel(s(r.key));
      default:
        return clip(s(r.title ?? r.name ?? r.body)) || s(r.entry_date) || "没有标题";
    }
  };

  for (const t of TABLES) {
    const rows = b.tables[t.name];
    if (!Array.isArray(rows)) continue;
    // ⚠️ 列名只认本机表里真有的：备份可能是旧版本存的，文件内容也不该能决定 SQL 长什么样
    const info = await db.select<{ name: string }[]>(`PRAGMA table_info(${t.name})`);
    const cols = info.map((c) => c.name);
    const byPk = new Map(now[t.name].map((r) => [s(r[t.pk]), r]));
    const nat = NATURAL[t.name];
    const natKey = (r: Row) => (nat ?? []).map((c) => s(r[c])).join("|");
    const byNat = new Map(nat ? now[t.name].map((r) => [natKey(r), r]) : []);

    for (const raw of rows) {
      const pk = raw && typeof raw === "object" ? s(raw[t.pk]) : "";
      if (!pk || raw.deleted_at || (t.name === "app_settings" && SKIP_KEYS.has(pk))) continue;
      const row: Row = {};
      for (const c of cols) if (c in raw) row[c] = raw[c];
      const cur = byPk.get(pk) ?? (nat ? byNat.get(natKey(row)) : undefined);
      if (cur) row[t.pk] = cur[t.pk];
      const base = { id: `${t.name}:${s(row[t.pk])}`, table: t.name, label: labelOf(t.name, row), row, seenAt: cur ? s(cur.updated_at) : null };
      if (!cur) diffs.push({ ...base, kind: "missing", detail: "" });
      else if (cur.deleted_at) diffs.push({ ...base, kind: "deleted", detail: "" });
      else {
        const diff = cols.filter((c) => c in row && !NOT_CONTENT.has(c) && s(cur[c]) !== s(row[c]));
        if (diff.length === 0) continue;
        // 改日程＝旧行封存 + 新建一行。把旧行恢复成没封存的样子，新的那条还在，两条会同时出现
        const split = t.name === "plan_items" && !!cur.valid_to && !row.valid_to;
        diffs.push({ ...base, kind: "changed", detail: changedText(cur, row, diff) + (split ? "。这条后来改成了新的一条，恢复后两条会同时在" : "") });
      }
    }
  }
  return { at: b.at, count: liveCount(b), diffs };
}

export function tableLabel(table: string): string {
  return TABLE_NAME[table] ?? table;
}

/* ───────── 恢复和撤销 ───────── */

export interface Undo {
  items: { table: string; pk: string; id: string; prev: Row | null; wroteAt: string }[];
}

export interface Outcome {
  done: number;
  /** 比对之后又被改过，没动 */
  skipped: number;
  failed: number;
  /** 写在本机了，但云端没推上去的表数 */
  unsynced: number;
  undo: Undo;
}

async function currentRow(table: string, pk: string, id: string): Promise<Row | null> {
  const db = await getDb();
  return (await db.select<Row[]>(`SELECT * FROM ${table} WHERE ${pk} = $1`, [id]))[0] ?? null;
}

export async function restore(diffs: Diff[]): Promise<Outcome> {
  await waitIdle(); // 同步跑到一半时写，会被它手里那份旧的盖掉
  const db = await getDb();
  const out: Outcome = { done: 0, skipped: 0, failed: 0, unsynced: 0, undo: { items: [] } };
  // 按 TABLES 的顺序写：桌面版开着外键，习惯／安排要先于它们的记录
  for (const t of TABLES) {
    for (const d of diffs.filter((x) => x.table === t.name)) {
      const id = s(d.row[t.pk]);
      try {
        const cur = await currentRow(t.name, t.pk, id);
        if ((cur ? s(cur.updated_at) : null) !== d.seenAt) {
          out.skipped++;
          continue;
        }
        const ts = nowIso();
        const row: Row = { ...d.row, updated_at: ts };
        if ("device_id" in row) row.device_id = getDeviceId();
        await upsertLocal(db, t.name, t.pk, row);
        out.undo.items.push({ table: t.name, pk: t.pk, id, prev: cur, wroteAt: ts });
        out.done++;
      } catch (e) {
        console.error("[backup] 恢复失败", d.id, e);
        out.failed++;
      }
    }
  }
  out.unsynced = await settle();
  return out;
}

/** 撤销：换回恢复前的样子。恢复之后她又改过的行不动 */
export async function undoRestore(u: Undo): Promise<{ done: number; skipped: number }> {
  await waitIdle();
  const db = await getDb();
  let done = 0;
  let skipped = 0;
  for (const it of [...u.items].reverse()) {
    const cur = await currentRow(it.table, it.pk, it.id);
    if (!cur || s(cur.updated_at) !== it.wroteAt) {
      skipped++;
      continue;
    }
    const ts = nowIso();
    if (it.prev) await upsertLocal(db, it.table, it.pk, { ...it.prev, updated_at: ts });
    else if ("deleted_at" in cur) await upsertLocal(db, it.table, it.pk, { ...cur, deleted_at: ts, updated_at: ts });
    else {
      skipped++; // app_settings 没有软删列，留着
      continue;
    }
    done++;
  }
  await settle();
  return { done, skipped };
}
