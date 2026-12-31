import { getDb, newRecordFields, nowIso } from "@/lib/db";

export type ColumnType = "text" | "number" | "checkbox" | "date" | "select";

export interface MiniColumn {
  id: string;
  name: string;
  type: ColumnType;
  /** select 类型的可选项 */
  options?: string[];
}

export interface MiniTable {
  id: string;
  name: string;
  columns: MiniColumn[];
}

export interface MiniRow {
  id: string;
  table_id: string;
  data: Record<string, unknown>;
  sort_order: number;
}

interface TableRowRaw {
  id: string;
  name: string;
  columns: string;
}

interface RowRaw {
  id: string;
  table_id: string;
  data: string;
  sort_order: number;
}

export async function listTables(): Promise<MiniTable[]> {
  const db = await getDb();
  const rows = await db.select<TableRowRaw[]>(
    "SELECT id, name, columns FROM mini_tables WHERE deleted_at IS NULL ORDER BY created_at",
  );
  // ⚠️ 一行一行地解析、坏的跳过（2027-01-01）：原来是整批 map，任何一张表的 columns 不是合法 JSON，
  //    整个小表格页就是空的（云端谁都能写，这一列坏掉不是不可能）。columns 解析出来不是数组的也跳过——
  //    当成「没有列」显示出来的话，她点一下「加一列」就把原来的列定义整个盖掉了。
  const out: MiniTable[] = [];
  for (const r of rows) {
    try {
      const cols: unknown = JSON.parse(r.columns);
      if (!Array.isArray(cols)) {
        console.warn(`[mini-table] 表 ${r.id} 的 columns 不是列表，先跳过`);
        continue;
      }
      const columns = cols.filter((c): c is MiniColumn => !!c && typeof c === "object");
      out.push({ id: r.id, name: r.name, columns });
    } catch {
      console.warn(`[mini-table] 表 ${r.id} 的 columns 读不出来，先跳过`);
    }
  }
  return out;
}

/** 每张表的行数，一次查完（列表页外显用，避免每张表各查一次） */
export async function rowCounts(): Promise<Record<string, number>> {
  const db = await getDb();
  const rows = await db.select<{ table_id: string; n: number }[]>(
    "SELECT table_id, COUNT(*) AS n FROM mini_table_rows WHERE deleted_at IS NULL GROUP BY table_id",
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[r.table_id] = Number(r.n);
  return out;
}

export async function createTable(name: string): Promise<MiniTable> {
  const db = await getDb();
  const f = newRecordFields();
  const columns: MiniColumn[] = [
    { id: crypto.randomUUID(), name: "名称", type: "text" },
  ];
  await db.execute(
    "INSERT INTO mini_tables (id, name, columns, created_at, updated_at, device_id) VALUES ($1, $2, $3, $4, $5, $6)",
    [f.id, name, JSON.stringify(columns), f.created_at, f.updated_at, f.device_id],
  );
  return { id: f.id, name, columns };
}

export async function renameTable(id: string, name: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE mini_tables SET name = $1, updated_at = $2 WHERE id = $3",
    [name, nowIso(), id],
  );
}

export async function deleteTable(id: string): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute(
    "UPDATE mini_tables SET deleted_at = $1, updated_at = $1 WHERE id = $2",
    [ts, id],
  );
}

export async function updateColumns(
  tableId: string,
  columns: MiniColumn[],
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE mini_tables SET columns = $1, updated_at = $2 WHERE id = $3",
    [JSON.stringify(columns), nowIso(), tableId],
  );
}

export async function listRows(tableId: string): Promise<MiniRow[]> {
  const db = await getDb();
  const rows = await db.select<RowRaw[]>(
    "SELECT id, table_id, data, sort_order FROM mini_table_rows WHERE table_id = $1 AND deleted_at IS NULL ORDER BY sort_order, created_at",
    [tableId],
  );
  // 同 listTables：坏的那一行跳过，别让它把整张表带空。
  // data 是 null 的当成空行（还能照常填）；解析出来不是「列 id → 值」那种对象的算坏行。
  const out: MiniRow[] = [];
  for (const r of rows) {
    try {
      const data: unknown = JSON.parse(r.data) ?? {};
      if (typeof data !== "object" || Array.isArray(data)) continue;
      out.push({ ...r, data: data as Record<string, unknown> });
    } catch {
      console.warn(`[mini-table] 行 ${r.id} 的 data 读不出来，先跳过`);
    }
  }
  return out;
}

export async function addRow(tableId: string): Promise<MiniRow> {
  const db = await getDb();
  const f = newRecordFields();
  const maxRes = await db.select<{ m: number | null }[]>(
    "SELECT MAX(sort_order) as m FROM mini_table_rows WHERE table_id = $1 AND deleted_at IS NULL",
    [tableId],
  );
  const sortOrder = (maxRes[0]?.m ?? 0) + 1;
  await db.execute(
    "INSERT INTO mini_table_rows (id, table_id, data, sort_order, created_at, updated_at, device_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [f.id, tableId, "{}", sortOrder, f.created_at, f.updated_at, f.device_id],
  );
  return { id: f.id, table_id: tableId, data: {}, sort_order: sortOrder };
}

export async function updateRowData(
  rowId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const db = await getDb();
  // 时间戳单调递增：若该行旧 updated_at 被（误）设成未来（如种子行写死的未来值），
  // 本次编辑也要严格比它新，否则同步「最后写入胜出」会用那条未来空行盖回用户刚填的内容。
  const prev = await db.select<{ updated_at: string }[]>(
    "SELECT updated_at FROM mini_table_rows WHERE id = $1",
    [rowId],
  );
  const now = nowIso();
  const prevTs = prev[0]?.updated_at ?? "";
  const ts = now > prevTs ? now : new Date(Date.parse(prevTs) + 1000).toISOString();
  await db.execute(
    "UPDATE mini_table_rows SET data = $1, updated_at = $2 WHERE id = $3",
    [JSON.stringify(data), ts, rowId],
  );
}

export async function deleteRow(rowId: string): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute(
    "UPDATE mini_table_rows SET deleted_at = $1, updated_at = $1 WHERE id = $2",
    [ts, rowId],
  );
}
