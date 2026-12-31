import { getDb } from "@/lib/db";
import { todayStr } from "@/lib/dates";
import { updateEntry, type Entry } from "../data";
import type { NceQ } from "./judge";

/**
 * 新概念第一册，按课推进（2026-12-30，board='english'，kind='新概念课'，仍存 study_entries）。
 *
 * 一册是两课一组：奇数课是课文，偶数课是它的练习，所以一条＝一组。
 * ⚠️ 规矩和代码题完全一样：**按 sort_order 推进、不挂日期**，「今天这一组」＝第一组没做完的，
 *    永远不会逾期；做完那天才填 `entry_date`。
 * ⚠️ 这里只有讲解、单词和我自己编的题，**没有课文原文**（版权），课文在她的书和视频里。
 *
 * meta：我写 nce / words / qs；她写 work（下面的 NceWork）+ done + doneOn。
 */
export const NCE_KIND = "新概念课";
/** 第一册一共 144 课 */
export const NCE_LAST = 144;

export interface NceWord {
  en: string;
  /** 中文 + /音标/ */
  cn: string;
}

export interface NceWork {
  /** 每题最后写的答案。键＝`w0`（第几个单词）／`q0`（第几道题） */
  ans: Record<string, string>;
  /** 已经对了的键 */
  ok: string[];
  /** 答错过几次 */
  miss: Record<string, number>;
  /** 她认为自己写的也对、判题没认出来的：键 → 她写的。我看到就把它补进答案 */
  mine: Record<string, string>;
  /** 最后一次对答案是哪天 */
  at: string;
}

export interface NceUnit {
  entry: Entry;
  /** 奇数课号，这一组＝ n 和 n+1 */
  n: number;
  /** 偶数课标题 */
  even: string;
  focus: string;
  words: NceWord[];
  qs: NceQ[];
  work: NceWork | null;
  done: boolean;
  doneOn: string;
}

function metaOf(raw: string | null): Record<string, unknown> {
  try {
    const m = raw ? JSON.parse(raw) : {};
    return m && typeof m === "object" ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const EMPTY: NceWork = { ans: {}, ok: [], miss: {}, mine: {}, at: "" };

function workOf(m: Record<string, unknown>): NceWork | null {
  const w = m.work as Partial<NceWork> | undefined;
  return w && typeof w === "object" ? { ...EMPTY, ...w } : null;
}

export function lessonName(n: number): string {
  return `L${n}-${n + 1}`; // 普通连字符：幼圆里的长横会和数字脱开
}

/** 全部课组，按课号 */
export function listUnits(entries: Entry[]): NceUnit[] {
  return entries
    .filter((e) => e.board === "english" && e.kind === NCE_KIND)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((entry) => {
      const m = metaOf(entry.meta);
      const info = (m.nce ?? {}) as { n?: number; even?: string; focus?: string };
      return {
        entry,
        n: info.n ?? entry.sort_order,
        even: info.even ?? "",
        focus: info.focus ?? "",
        words: Array.isArray(m.words) ? (m.words as NceWord[]) : [],
        qs: Array.isArray(m.qs) ? (m.qs as NceQ[]) : [],
        work: workOf(m),
        done: m.done === true,
        doneOn: typeof m.doneOn === "string" ? m.doneOn : "",
      };
    });
}

export function nextUnit(list: NceUnit[]): NceUnit | null {
  return list.find((u) => !u.done) ?? null;
}

/**
 * 存一次对答案的结果。⚠️ 先从库里重读 meta 再合并（同代码题的 saveWork）：
 * 后台同步拉到我改过的题目时刻意不刷新视图，拿页面上的旧 meta 去写会盖掉。
 *
 * ⚠️ `work` 也不是整块换成这一页的（2027-01-01）：别的设备上可能刚做过这一组，
 * 这一页还拿着打开时的旧状态。合并规则——
 *  · `ok`：两边取并集（对过的题不会因为这台设备没刷新就变回没对）；
 *  · `miss`：逐题取较大的那个（错次只增不减）；
 *  · `ans`／`mine`：以这一页为准；**只有**「库里已经对了、这一页还没对」的题跟库里走，
 *    否则会出现「记成对了，存着的却是这一页的错答案」。
 */
export async function saveUnit(
  id: string,
  work: Omit<NceWork, "at">,
  done: boolean,
): Promise<{ meta: string; entry_date: string | null }> {
  const db = await getDb();
  const rows = await db.select<{ meta: string | null; entry_date: string | null }[]>(
    "SELECT meta, entry_date FROM study_entries WHERE id = $1",
    [id],
  );
  const m = metaOf(rows[0]?.meta ?? null);
  const today = todayStr();
  const old = workOf(m) ?? EMPTY;
  const oldOk = Array.isArray(old.ok) ? old.ok : [];
  const mineOk = new Set(work.ok);
  const ans = { ...work.ans };
  const mine = { ...work.mine };
  for (const k of oldOk) {
    if (mineOk.has(k)) continue;
    if (typeof old.ans?.[k] === "string") ans[k] = old.ans[k];
    if (typeof old.mine?.[k] === "string") mine[k] = old.mine[k];
  }
  const miss: Record<string, number> = { ...old.miss };
  for (const [k, n] of Object.entries(work.miss)) miss[k] = Math.max(Number(miss[k]) || 0, n);
  const merged: NceWork = { ans, ok: [...new Set([...oldOk, ...work.ok])], miss, mine, at: today };
  const next: Record<string, unknown> = { ...m, work: merged };
  let entryDate = rows[0]?.entry_date ?? null;
  // 「做完没有」按合并之后的算，不只信这一页：两台设备各做了一半时，这一页自己凑不齐，
  // 并起来却已经全对了——只信这一页的话，这一组会永远卡在「全对但没做完」，后面的课也排不上来
  const total = (Array.isArray(m.words) ? m.words.length : 0) + (Array.isArray(m.qs) ? m.qs.length : 0);
  const allOk = total > 0 && new Set(merged.ok).size >= total;
  if ((done || allOk) && m.done !== true) {
    next.done = true;
    next.doneOn = today;
    entryDate = today;
  }
  const meta = JSON.stringify(next);
  await updateEntry(id, { meta, entry_date: entryDate });
  return { meta, entry_date: entryDate };
}

/** 做完的那些天（总览「英语」那格数「本周推进了几天」用） */
export function unitDays(list: NceUnit[]): Set<string> {
  const out = new Set<string>();
  for (const u of list) {
    if (u.doneOn) out.add(u.doneOn);
    if (u.work?.at) out.add(u.work.at);
  }
  return out;
}

/* 还没点「对答案」的草稿：只存这台设备 */
const draftKey = (id: string) => `pwt-nce-draft:${id}`;

export function readNceDraft(id: string): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(draftKey(id)) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function writeNceDraft(id: string, ans: Record<string, string>): void {
  try {
    localStorage.setItem(draftKey(id), JSON.stringify(ans));
  } catch {
    // 隐私模式写不了：只是刷新后草稿没了
  }
}
