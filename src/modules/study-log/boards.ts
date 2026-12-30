/**
 * 哪些板块在用、哪些先收起来（2026-12-30）。
 *
 * 2027 的目标改成「留在公司落地 AI 计划，代码和英语从头补」之后，日日学从十一个板块收成三个主板块。
 * 其余八个**内容一条没删**，只是：首页折叠起来、它们的复习不再排、总览的三件事不再挑它们。
 * 她想看哪个，点「恢复」就回来（存 `app_settings` 的 `board:<key>`，跨设备同步），不用找我改代码。
 *
 * ⚠️ 凡是「今天该学什么／该复习什么」的地方，先过 `inUse()` 再往下算——
 *    现有三处：日日学首页的复习按钮＋复习页、总览三件事、总览顶排。漏一处就会出现「收起来了还在催」。
 */
import { getDb, nowIso } from "@/lib/db";
import type { Board, Entry } from "./data";

/** 主板块：永远在，不能收 */
export const CORE_BOARDS: Board[] = ["code", "english", "ai"];

const PREFIX = "board:";

export async function getActiveBoards(): Promise<Set<Board>> {
  const out = new Set<Board>(CORE_BOARDS);
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>(
    `SELECT key, value FROM app_settings WHERE key LIKE '${PREFIX}%'`,
  );
  for (const r of rows) if (r.value === "on") out.add(r.key.slice(PREFIX.length) as Board);
  return out;
}

/** 恢复 / 收起一个板块。收起写空串不是 DELETE（同步没有墓碑，删了会被别的设备复活） */
export async function setBoardActive(b: Board, on: boolean): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
    [PREFIX + b, on ? "on" : "", nowIso()],
  );
}

/** 只留在用板块的条目 */
export function inUse(entries: Entry[], active: Set<Board>): Entry[] {
  return entries.filter((e) => active.has(e.board));
}
