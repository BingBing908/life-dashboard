import type { DbClient } from "./db";
import { serverNowMs, supabase } from "./supabase";

/**
 * 同步**一张表**的全部细节（2027-01-01 从 sync.ts 拆出来；调度、失败留痕、首次同步守卫仍在 sync.ts）。
 *
 * 规则没变：本地↔云端按 `updated_at`「最后写入胜出」，`deleted_at` 当普通字段，这里**不删任何一行**。
 * 这次改的是「怎么拿到云端的样子」和「怎么往本地写」，一共四件事：
 *
 * ① **不再每轮把整张表下载一遍**。每轮只取云端的「主键 + updated_at」清单，比出差异后**只取要落地的那几行**。
 *    清单又分两种：全量轮取整张表的清单（会话第一轮、之后每 5 分钟一次、备份恢复前、任何一次失败之后）；
 *    增量轮只取「上次见过的最大 updated_at 往前 5 分钟」之后的清单，并到内存里那份清单上。
 *    清单一律翻页取完——**取不完整就整轮作废**，绝不拿残缺的清单去判「云端没有这行 ⇒ 上传」
 *    （那会用本地旧版本盖掉云端的新版本）。
 * ② 两台设备各建了「同一个自然键、不同主键」的行（本地有 UNIQUE，云端没有）时，原来落地那一步抛错，
 *    这张表从此每轮都卡在同一行。现在按固定规则留一行，另一行在云端软删（见 `natWins`）；
 *    别的落不了地的行（缺必填列…）也只记自己，不再连累同一批里的其它行。
 * ③ 往本地写的每一句都带条件：只有云端那行确实比**本地此刻**的那行新才写。
 *    网络往返期间在本地改过的行不会被开头那份比较结果盖掉。
 * ④ 带着未来 `updated_at` 的行（时钟错的设备、手写错的时间戳）会永久压住之后的编辑。
 *    见到就把它拉回「现在」，本地和云端都改，之后的真实编辑才赢得了它。「现在」取服务器时间。
 *
 * ⚠️ 内存里那份清单（`remoteIndex`）**刻意不存 localStorage**：它和本地库分开存的话，
 * 一边写失败、一边写成功就会对不上（首次同步守卫栽过同一个坑）。刷新页面＝从全量轮重新开始，很便宜。
 */

export type Row = Record<string, unknown>;

/**
 * 除主键外还有唯一约束的表（本地 SQLite 有，云端没有）。备份比对也用这一份。
 * ⚠️ 新表带 UNIQUE 就要进这里，否则两台设备各建一行之后，这张表的同步每轮都报「存不进本机」。
 */
export const NATURAL: Record<string, string[]> = {
  habit_checkins: ["habit_id", "date"],
  plan_checks: ["item_id", "date"],
  plan_notes: ["item_id", "date"],
  meal_log: ["date", "meal"],
};

/** 一页要多少行。服务器自己的上限可以比它小——翻页不靠「这一页没满」判断结束 */
const PAGE = 1000;
/** 要落地的行多过这个数（新设备第一次同步）就整表翻页取，不按主键一批批要 */
const BULK = 200;
/** 隔多久做一次全量轮。增量轮漏得掉的只有「别的设备很晚才传上来的旧时间戳」，最多晚这么久看到 */
const FULL_EVERY_MS = 5 * 60_000;
/** 增量轮从水位往前多取这么久：设备之间时钟差一点、传得晚一点都还在窗口里 */
const OVERLAP_MS = 5 * 60_000;
/** updated_at 比服务器时间晚过这个数才算「未来」 */
const FUTURE_TOL_MS = 5 * 60_000;
/** 本机时钟和服务器差得比这还多 ⇒ 两个都不敢信，不动任何时间戳（只在诊断里说一声） */
const MAX_CLOCK_GAP_MS = 48 * 3_600_000;
/** 落不了本地的报错都以它开头，syncDiagnosis 靠它认这一类 */
export const LAND_ERR = "存不进本机";

const iso = (ms: number) => new Date(ms).toISOString();
const stampOf = (r: Row) => String(r.updated_at ?? "");
const msgOf = (e: unknown) => (e as { message?: string })?.message ?? String(e);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** a 是否比 b 新（ISO 字符串直接比较；缺失当最旧） */
function isNewer(a: unknown, b: unknown): boolean {
  return String(a ?? "") > String(b ?? "");
}

/**
 * 写一行进本地库。备份恢复也用它（不带第五个参数＝有就覆盖，时间戳由调用方负责）。
 *
 * `onlyIfNewer`＝同步落地用：**只有这一行比本地此刻那行新才覆盖**，条件写在同一句 SQL 里。
 * 一轮同步是「读本地 → 等网络 → 写本地」，等网络的那几秒里本地可能刚被改过；
 * 不带条件的话，写回用的是开头那次比较的结论，会把刚改的盖掉。
 */
export async function upsertLocal(
  db: DbClient,
  table: string,
  pk: string,
  row: Row,
  onlyIfNewer = false,
): Promise<void> {
  const cols = Object.keys(row);
  if (cols.length === 0) return;
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const updates = cols
    .filter((c) => c !== pk)
    .map((c) => `${c}=excluded.${c}`)
    .join(", ");
  const guard = onlyIfNewer ? ` WHERE excluded.updated_at > ${table}.updated_at` : "";
  const sql =
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})` +
    (updates ? ` ON CONFLICT(${pk}) DO UPDATE SET ${updates}${guard}` : ` ON CONFLICT(${pk}) DO NOTHING`);
  await db.execute(
    sql,
    cols.map((c) => row[c] as unknown),
  );
}

/* ───────────── 向云端要数据 ───────────── */

interface Got {
  rows: Row[];
  /** 符合条件的一共多少行（响应头里的总数）；拿不到是 null */
  total: number | null;
  error: unknown;
}

/**
 * 同一个请求最多试三次。只救得了「网络抖一下」，救不了结构性失败（表没建、缺列）——那种照旧抛给横幅。
 * ⚠️ 清单取不到时这张表这一轮什么都做不了（不知道云端的样子就不能判该不该上传），所以值得多试两次：
 * 云端的数据丢了还能从别的设备拉回来，**这台设备上刚记的东西是独一份**。
 */
async function thrice(ask: () => Promise<Got>): Promise<Got> {
  let got = await ask();
  for (let n = 1; got.error && n < 3; n++) {
    await sleep(400 * n);
    got = await ask();
  }
  if (got.error) throw got.error;
  return got;
}

/**
 * 按主键顺序把符合条件的行翻页取完。
 *
 * 翻页用「主键大于上一页最后一个」，不用 offset：取到一半有行被改、被加，offset 会整体错位漏掉一行，
 * 主键不会变，这样翻不漏也不重。
 * 结束只认两件事：这一页是空的；或者这一页的行数已经够上服务器报的总数。
 * ⚠️ 别改成「这一页没满就算完」：服务器单次最多回多少行是它说了算（默认 1000，可能被调小），
 * 那样判断会在行数过线之后悄悄只拿到前半张表。
 */
async function fetchPaged(name: string, pk: string, cols: string, since?: string): Promise<Row[]> {
  const out: Row[] = [];
  let after: string | null = null;
  for (;;) {
    const cursor: string | null = after;
    const { rows, total } = await thrice(async () => {
      let q = supabase.from(name).select(cols, { count: "exact" });
      if (since !== undefined) q = q.gte("updated_at", since);
      if (cursor !== null) q = q.gt(pk, cursor);
      const { data, error, count } = await q.order(pk, { ascending: true }).limit(PAGE);
      return { rows: (data ?? []) as unknown as Row[], total: count, error };
    });
    for (const r of rows) out.push(r);
    if (rows.length === 0 || (total !== null && rows.length >= total)) break;
    const last = String(rows[rows.length - 1][pk]);
    if (last === cursor) throw new Error(`${name} 翻页没有往前走`);
    after = last;
  }
  return out;
}

/**
 * 按主键取整行。一批最多 100 个，而且拼出来的地址不超过 3000 字符（网关对地址长度有上限）。
 * 服务器单次行数上限可能比一批还小：这一批里没回来的接着要，直到都回来；
 * 一行都没回来 ⇒ 这一批在云端已经不在了，跳过（调用方会发现少了）。
 */
async function fetchByIds(name: string, pk: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = [];
  let left = ids;
  while (left.length > 0) {
    const asked: string[] = [];
    const part: string[] = [];
    let len = 0;
    for (const id of left) {
      if (part.length >= 100) break;
      // 每个值都加双引号：主键里有逗号、括号、冒号、中文（app_settings 的 key）也不会被拆错
      const quoted = `"${id.replace(/[\\"]/g, "\\$&")}"`;
      const cost = encodeURIComponent(quoted).length + 3;
      if (part.length > 0 && len + cost > 3000) break;
      asked.push(id);
      part.push(quoted);
      len += cost;
    }
    const list = `(${part.join(",")})`;
    const { rows } = await thrice(async () => {
      const { data, error } = await supabase.from(name).select("*").filter(pk, "in", list);
      return { rows: (data ?? []) as unknown as Row[], total: null, error };
    });
    const got = new Set<string>();
    for (const r of rows) {
      out.push(r);
      got.add(String(r[pk]));
    }
    const missed = rows.length === 0 ? [] : asked.filter((id) => !got.has(id));
    left = [...missed, ...left.slice(asked.length)];
  }
  return out;
}

/**
 * 上传一批行。返回真的传上去的那些，和第一条报错。
 * 云端报唯一冲突（23505）时那是**某一行**的事：退化成一行一行传，别让它把同一批里其余的行一起堵住。
 * （云端现在除主键外没有唯一约束，这条路平时走不到；哪天加了约束，不至于一行卡死整张表的上传。）
 * 别的报错（缺列、没建表、断网）每一行都会同样失败，不逐行重试。
 */
async function pushRows(name: string, pk: string, rows: Row[]): Promise<{ ok: Row[]; err: string | null }> {
  if (rows.length === 0) return { ok: [], err: null };
  const { error } = await supabase.from(name).upsert(rows, { onConflict: pk });
  if (!error) return { ok: rows, err: null };
  if (error.code !== "23505" || rows.length === 1) return { ok: [], err: error.message };
  const ok: Row[] = [];
  let err: string | null = null;
  for (const r of rows) {
    const one = await supabase.from(name).upsert([r], { onConflict: pk });
    if (one.error) err = err ?? one.error.message;
    else ok.push(r);
  }
  return { ok, err };
}

/* ───────────── 时钟 ───────────── */

interface Clock {
  /** 服务器的「现在」 */
  now: string;
  /** 比 now 早一毫秒 */
  before: string;
  /** 晚过它的时间戳算未来 */
  cap: string;
}

/**
 * 可信的「现在」：服务器响应头里的时间（supabase.ts 每次响应都记）。
 * 本机时钟不能当裁判——它慢了的话，别的设备刚写的行在它眼里全是「未来」，会被它成批往回改。
 * 所以读不到服务器时间、或者两边差得离谱（多半是中间有东西改了响应头）时返回 null：宁可这一轮不查。
 */
function trustedClock(): Clock | null {
  const s = serverNowMs();
  if (s === null || Math.abs(s - Date.now()) > MAX_CLOCK_GAP_MS) return null;
  return { now: iso(s), before: iso(s - 1), cap: iso(s + FUTURE_TOL_MS) };
}

/* ───────────── 这次会话里同步自己纠正过什么（给诊断看，只记数） ───────────── */

const fixes = new Map<string, { stamps: number; merges: number }>();

function noteFix(table: string, stamps: number, merges: number): void {
  const f = fixes.get(table) ?? { stamps: 0, merges: 0 };
  fixes.set(table, { stamps: f.stamps + stamps, merges: f.merges + merges });
  console.warn(`[sync] 表 ${table}：拉回 ${stamps} 行未来时间戳，合并 ${merges} 对占同一个自然键的行`);
}

/** 时钟对不对、哪张表被纠正过几行。没有可说的就是空数组 */
export function getSyncNotes(): string[] {
  const out: string[] = [];
  const s = serverNowMs();
  if (s === null) out.push("还没读到服务器时间，未来时间戳没有查");
  else {
    const gap = Date.now() - s;
    const mins = Math.round(Math.abs(gap) / 60_000);
    if (Math.abs(gap) > MAX_CLOCK_GAP_MS) out.push(`本机时钟和服务器差了约 ${mins} 分钟，差得太多，未来时间戳没有处理`);
    else if (Math.abs(gap) > FUTURE_TOL_MS) out.push(`本机时钟比服务器${gap > 0 ? "快" : "慢"}约 ${mins} 分钟`);
  }
  for (const [table, f] of fixes) {
    if (f.stamps > 0) out.push(`${table}：拉回了 ${f.stamps} 行未来时间戳`);
    if (f.merges > 0) out.push(`${table}：合并了 ${f.merges} 对占同一个自然键的行`);
  }
  return out;
}

/* ───────────── 自然键相撞 ───────────── */

/**
 * 两行占了同一个自然键、主键不同时，a 是不是留下的那一行。
 * 没删的赢删了的（墓碑不该挡住一条活的记录）；都活着或都删了看 updated_at；再相同看主键。
 * ⚠️ 只看行本身、不看「哪边是本地」：每台设备必须算出同一个答案，否则两边各留一行、互相软删对方。
 */
function natWins(a: Row, b: Row, pk: string): boolean {
  const aLive = !a.deleted_at;
  const bLive = !b.deleted_at;
  if (aLive !== bLive) return aLive;
  if (isNewer(a.updated_at, b.updated_at)) return true;
  if (isNewer(b.updated_at, a.updated_at)) return false;
  return String(a[pk]) < String(b[pk]);
}

/** 本地此刻有没有**另一行**占着这一行的自然键 */
async function clashOf(db: DbClient, table: string, pk: string, nat: string[], row: Row): Promise<Row | null> {
  const where = nat.map((c, i) => `${c} = $${i + 1}`).join(" AND ");
  const rows = await db.select<Row[]>(
    `SELECT * FROM ${table} WHERE ${where} AND ${pk} <> $${nat.length + 1}`,
    [...nat.map((c) => row[c]), row[pk]],
  );
  return rows[0] ?? null;
}

/* ───────────── 同步一张表 ───────────── */

interface RemoteIndex {
  /** 主键 → 云端那行的 updated_at（据我们所知） */
  stamps: Map<string, string>;
  /** 故意不落地的云端行（自然键相撞、输掉的那一行）：主键 → 当时它的 updated_at。时间戳没变就不再去取 */
  parked: Map<string, string>;
  /** 水位：云端回来的行里见过的最大 updated_at（毫秒）。不取本机时间，也不收未来的时间戳 */
  markMs: number | null;
  /** 上一次全量轮是什么时候（performance.now()，不受改系统时间影响） */
  fullAt: number;
}

/**
 * 每张表上一轮**完整成功**之后云端的样子。只在内存里。
 * 不变量：这里有这张表 ⇒ 上一轮的清单取全了、该落地的都落了、该上传的都传了。
 * 任何一步失败这张表就从这里拿掉，下一轮从全量重新对。
 */
const remoteIndex = new Map<string, RemoteIndex>();

/**
 * 同步一张表；返回本地是否被云端数据改动过。出了任何问题都抛错（由 runSync 记进失败名单）。
 * `full`＝这一轮必须是全量轮。
 *
 * 顺序是：取清单 → 比 → **先上传** → 取要落地的行 → 落地 → 补传落地时产生的行。
 * ⚠️ 两条老规矩都还在，别在调整顺序时丢掉：
 *   · 上传失败不能阻断下载（曾经云端缺一列、上传每次 400，那张表连云端的改动也拉不下来，本地看着像冻住了）；
 *   · 下载失败不能连带堵死上传（取整行、落地出的错都先记着，上传照做，最后一起抛）。
 */
export async function syncTable(db: DbClient, name: string, pk: string, full: boolean): Promise<boolean> {
  const prev = remoteIndex.get(name);
  remoteIndex.delete(name); // 先拿掉，整轮成功了才放回去
  const since =
    !full && prev && prev.markMs !== null && performance.now() - prev.fullAt < FULL_EVERY_MS
      ? iso(prev.markMs - OVERLAP_MS)
      : undefined; // undefined＝全量轮

  const localRows = await db.select<Row[]>(`SELECT * FROM ${name}`);
  const listCols: string = `${pk},updated_at`;
  const listing = await fetchPaged(name, pk, listCols, since);
  // 走到这里说明刚有一次请求成功 ⇒ 服务器时间是刚读到的
  const clock = trustedClock();
  const nowIso = clock ? clock.now : iso(Date.now());
  // 水位不许超过两个时钟里较早的那个：一个未来的水位会让增量轮从此什么都取不到
  const markCap = Math.min(Date.now(), serverNowMs() ?? Infinity) + FUTURE_TOL_MS;

  /** 增量轮接着上一轮的清单往下并；全量轮从空的开始 */
  const base = since !== undefined ? prev : undefined;
  const stamps = new Map<string, string>(base ? base.stamps : []);
  const parked = new Map<string, string>(prev ? prev.parked : []);
  let markMs: number | null = base ? base.markMs : null;
  /** 云端带着未来时间戳的行：主键 → 原始时间戳。比较时它们按「现在」算 */
  const rawFuture = new Map<string, string>();
  for (const r of listing) {
    const id = String(r[pk]);
    const st = stampOf(r);
    if (clock && st > clock.cap) {
      rawFuture.set(id, st);
      stamps.set(id, clock.now);
      continue;
    }
    stamps.set(id, st);
    const ms = Date.parse(st.trim());
    if (!Number.isNaN(ms) && ms <= markCap && (markMs === null || ms > markMs)) markMs = ms;
  }

  // 本地带着未来时间戳的行同样拉回现在（时钟快的设备自己写的，或者以前落地过的未来行）。
  // 云端那份原本就比它新（两边都是未来的）⇒ 拉回到「现在的前一毫秒」，让云端那份照常胜出，先后次序不变。
  // 带 `AND updated_at = 原值`：这一瞬间刚被改过的行不碰，留给下一轮。
  let restamped = 0;
  if (clock) {
    for (const r of localRows) {
      const mine = stampOf(r);
      if (!(mine > clock.cap)) continue;
      const theirs = rawFuture.get(String(r[pk]));
      const to = theirs !== undefined && theirs > mine ? clock.before : clock.now;
      await db.execute(`UPDATE ${name} SET updated_at = $1 WHERE ${pk} = $2 AND updated_at = $3`, [to, r[pk], r.updated_at]);
      r.updated_at = to;
      restamped++;
    }
  }

  const localMap = new Map<string, Row>();
  for (const r of localRows) localMap.set(String(r[pk]), r);

  const toRemote: Row[] = [];
  const needIds: string[] = [];
  for (const [k, local] of localMap) {
    const theirs = stamps.get(k);
    if (theirs === undefined || isNewer(local.updated_at, theirs)) toRemote.push(local);
    else if (isNewer(theirs, local.updated_at)) needIds.push(k);
    // 一样新，但云端那份还挂着未来时间戳 ⇒ 用本地这份（已经拉回现在）盖回去
    else if (rawFuture.has(k)) toRemote.push(local);
  }
  for (const [k, st] of stamps) if (!localMap.has(k) && parked.get(k) !== st) needIds.push(k);

  // 增量轮只看得见窗口以内的云端改动。要上传的行里有比窗口还早的（断网时改的、这台设备时钟慢），
  // 就说不准云端是不是已经有一份更新的 ⇒ 这一轮改做全量轮，别凭旧清单把它盖上去。
  if (since !== undefined && toRemote.some((r) => stampOf(r) < since)) {
    if (restamped > 0) noteFix(name, restamped, 0);
    if (prev) remoteIndex.set(name, prev);
    return syncTable(db, name, pk, true);
  }

  const errs: string[] = [];

  const up = await pushRows(name, pk, toRemote);
  if (up.err) errs.push(up.err);
  for (const r of up.ok) stamps.set(String(r[pk]), stampOf(r));
  const upOk = up.err === null;

  const byId = new Map<string, Row>();
  let fetchFailed = false;
  if (needIds.length > 0) {
    try {
      const allCols: string = "*";
      const got = needIds.length > BULK ? await fetchPaged(name, pk, allCols) : await fetchByIds(name, pk, needIds);
      for (const r of got) byId.set(String(r[pk]), r);
    } catch (e) {
      fetchFailed = true;
      errs.push(msgOf(e));
    }
  }

  const nat: string[] | undefined = NATURAL[name];
  /** 落地时才发现要补传的行（拉回现在的那份、输掉的那行的墓碑）。按主键存：同一行出现两次时只留后一份 */
  const extraUp = new Map<string, Row>();
  const parkNow: string[] = [];
  let wrote = 0;
  let lost = 0;
  let bad = 0;
  let badMsg = "";
  let merged = 0;

  const landIds: string[] = fetchFailed ? [] : needIds;
  for (const id of landIds) {
    const got = byId.get(id);
    if (!got) {
      lost++;
      continue;
    }
    let row = got;
    if (clock && stampOf(got) > clock.cap) {
      // 未来时间戳：内容照收，时间戳拉回现在；云端那份也要改，否则下一轮它又是「最新」
      row = { ...got, updated_at: clock.now };
      extraUp.set(id, row);
      restamped++;
    }
    try {
      const mine = nat ? await clashOf(db, name, pk, nat, row) : null;
      if (!mine) {
        await upsertLocal(db, name, pk, row, true);
        stamps.set(id, stampOf(row));
        wrote++;
        continue;
      }

      // 本地另有一行占着同一个自然键。本地的唯一约束容不下两行（删了的也占位），只能留一行。
      const mineId = String(mine[pk]);
      const self = await db.select<Row[]>(`SELECT ${pk} FROM ${name} WHERE ${pk} = $1`, [id]);
      if (self.length > 0) throw new Error(`${id} 和 ${mineId} 占了同一个自然键，两行本地都有，合并不了`);

      // ⚠️ 只在「本地那行和云端已知的那份是同一个版本」时才合并：这一轮上传成功了，而且它没在这一轮中途被改过、
      //    云端也没有一份更新的还等着落地。否则要么它的内容云端还没有（让位之后就哪儿都没有了），
      //    要么是拿一份过时的内容在比谁新。不满足就先放着——清单里云端这行仍然是「云端有、本地没有」，下一轮会再走到这里。
      if (!upOk || stamps.get(mineId) !== stampOf(mine)) continue;

      if (natWins(mine, row, pk)) {
        // 本地那行留下，云端这行不落地。它要是还没删，就在云端软删（内容原样留着），免得读云端的人看到两行
        if (!row.deleted_at) extraUp.set(id, { ...row, deleted_at: nowIso, updated_at: nowIso });
        parkNow.push(id);
        merged++;
        continue;
      }

      // 云端这行留下，本地那行让位：把它整行改写成云端这行（连主键一起换）。
      const cols = Object.keys(row);
      await db.execute(
        `UPDATE ${name} SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} WHERE ${pk} = $${cols.length + 1} AND updated_at = $${cols.length + 2}`,
        [...cols.map((c) => row[c]), mine[pk], mine.updated_at],
      );
      // 那一瞬间它又被改了 ⇒ 上面那句没改到任何行，旧主键还在。下一轮再来
      const still = await db.select<Row[]>(`SELECT ${pk} FROM ${name} WHERE ${pk} = $1`, [mineId]);
      if (still.length > 0) continue;
      stamps.set(id, stampOf(row));
      wrote++;
      // 让位的那行在云端留一份墓碑（它的内容不丢）；本来就删了的不用再动
      if (!mine.deleted_at) extraUp.set(mineId, { ...mine, deleted_at: nowIso, updated_at: nowIso });
      parkNow.push(mineId);
      merged++;
    } catch (e) {
      // 一行落不了地（缺必填列、合并不了…）只记它自己，别连累后面的行
      bad++;
      if (!badMsg) badMsg = msgOf(e);
    }
  }
  // 清单上有、去取整行时却没回来。全量轮里清单是刚取的 ⇒ 当成出错（一直这样多半是服务器单次行数上限太小）；
  // 增量轮里多半是内存那份清单过时了（行在云端被直接删了）⇒ 不报错，但也不留这份清单，下一轮全量重新对。
  if (lost > 0 && since === undefined) errs.push(`云端少回了 ${lost} 行`);
  if (bad > 0) errs.push(`${LAND_ERR} ${bad} 行：${badMsg}`);

  const extra = await pushRows(name, pk, [...extraUp.values()]);
  if (extra.err) errs.push(extra.err);
  for (const r of extra.ok) stamps.set(String(r[pk]), stampOf(r));

  if (restamped > 0 || merged > 0) noteFix(name, restamped, merged);
  if (errs.length > 0) throw new Error(errs.join("；"));
  if (lost > 0) return wrote > 0;

  for (const id of parkNow) {
    const st = stamps.get(id);
    if (st !== undefined) parked.set(id, st);
  }
  remoteIndex.set(name, {
    stamps,
    parked,
    markMs,
    fullAt: base ? base.fullAt : performance.now(),
  });
  return wrote > 0;
}
