import { getDb } from "@/lib/db";
import { todayStr } from "@/lib/dates";
import { updateEntry, type Entry } from "../data";
import type { CodeTest } from "./runner";

/**
 * 代码练习（2026-12-30，board='code'，仍存 `study_entries`，零改库）。
 *
 * ⚠️⚠️ **按顺序推进，不挂日期**：题目注入时 `entry_date` 是 null、顺序看 `sort_order`，
 * 「今天这一道」＝第一道没过的。所以它永远不会「晚了 N 天」——停两周回来，还是同一道题在等她。
 * **做过的那天才把 `entry_date` 填成当天**，这样总览／小表格／时间轴那些按日期数的地方不用另写口径。
 *
 * meta 里两拨人各写各的：
 *   我写：stage / task / starter / hints / solution / tests / files / stdin / fb（点评）
 *   她写：code（下面的 CodeWork）+ done + doneOn
 * ⚠️ 改已发布的题：先 GET 整份 meta 再合并（同 homework 那条铁律），她的 code 在里面。
 */
export interface CodeWork {
  /** 最后一次跑的代码；过了以后只存「能通过的版本」，之后随便改着玩不会把它盖坏 */
  src: string;
  /** 跑过几次 */
  runs: number;
  /** 最后一次跑是哪天（总览判断「她来过」要用） */
  at: string;
  /** 没过之前就看了参考答案。不扣分，只是如实记下来 */
  peeked?: boolean;
  /** 她用自己的话说这段代码在干什么 */
  say?: string;
}

export interface Exercise {
  entry: Entry;
  stage: string;
  /** 讲解（body） */
  lesson: string;
  task: string;
  starter: string;
  hints: string[];
  solution: string;
  tests: CodeTest[];
  files: Record<string, string>;
  stdin: string;
  /** 我写的点评 */
  fb: string;
  work: CodeWork | null;
  passed: boolean;
}

function metaOf(raw: string | null): Record<string, unknown> {
  try {
    const m = raw ? JSON.parse(raw) : {};
    return m && typeof m === "object" ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export function toExercise(e: Entry): Exercise {
  const m = metaOf(e.meta);
  const w = m.code as CodeWork | undefined;
  return {
    entry: e,
    stage: str(m.stage) || "练习",
    lesson: e.body ?? "",
    task: str(m.task),
    starter: str(m.starter),
    hints: Array.isArray(m.hints) ? (m.hints as string[]) : [],
    solution: str(m.solution),
    tests: Array.isArray(m.tests) ? (m.tests as CodeTest[]) : [],
    files: (m.files as Record<string, string>) ?? {},
    stdin: str(m.stdin),
    fb: str(m.fb),
    work: w && typeof w === "object" ? w : null,
    passed: m.done === true,
  };
}

/** 全部题目，按教学顺序 */
export function listExercises(entries: Entry[]): Exercise[] {
  return entries
    .filter((e) => e.board === "code")
    .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
    .map(toExercise);
}

/** 「今天这一道」＝第一道没过的；全过了返回 null */
export function nextExercise(list: Exercise[]): Exercise | null {
  return list.find((x) => !x.passed) ?? null;
}

/** 今天过了几道 */
export function passedOn(list: Exercise[], day: string): number {
  return list.filter((x) => x.passed && metaOf(x.entry.meta).doneOn === day).length;
}

/**
 * 写她那一半。⚠️ **先从库里重读这一条的 meta 再合并**，不用页面上那份：
 * 后台同步拉到我写的点评时刻意不刷新视图，拿页面上的旧 meta 去写会把点评盖没。
 */
export async function saveWork(
  id: string,
  patch: Partial<CodeWork>,
  opts: { passed?: boolean } = {},
): Promise<{ meta: string; entry_date: string | null }> {
  const db = await getDb();
  const rows = await db.select<{ meta: string | null; entry_date: string | null }[]>(
    "SELECT meta, entry_date FROM study_entries WHERE id = $1",
    [id],
  );
  const m = metaOf(rows[0]?.meta ?? null);
  const today = todayStr();
  const old = (m.code as CodeWork | undefined) ?? { src: "", runs: 0, at: today };
  const next: Record<string, unknown> = { ...m, code: { ...old, ...patch, at: today } };
  let entryDate = rows[0]?.entry_date ?? null;
  if (opts.passed && m.done !== true) {
    next.done = true;
    next.doneOn = today;
    entryDate = today;
  }
  const meta = JSON.stringify(next);
  await updateEntry(id, { meta, entry_date: entryDate });
  return { meta, entry_date: entryDate };
}

/* ── 草稿：每敲一下就存在这台设备上，跑了才进云端（同「遮住重做」的草稿） ── */
const draftKey = (id: string) => `pwt-code-draft:${id}`;

export function readDraft(id: string): string | null {
  try {
    return localStorage.getItem(draftKey(id));
  } catch {
    return null;
  }
}

export function writeDraft(id: string, src: string): void {
  try {
    localStorage.setItem(draftKey(id), src);
  } catch {
    // 隐私模式写不了：只是刷新后草稿没了
  }
}
