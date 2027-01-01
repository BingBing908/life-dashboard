import { getDb, newRecordFields, nowIso, seedUuid } from "@/lib/db";
import { addDays, mondayOf, todayStr } from "@/lib/dates";
import { hasSyncedTable, isSyncing } from "@/lib/sync";
import { SEED_ITEMS, SEED_RESET_BELOW, SEED_VERSION } from "./seed";

/** 六条线：养生 / 运动 / 英语 / HCIP / AI方向 / 阅读；
 *  frame＝作息骨架（吃饭/通勤/工作，2026-09-19 从日程页的硬编码常量搬进数据库——
 *  Rosie 要求骨架和计划一样可编辑、走同步）。**不打卡、不进任何统计**，
 *  所以 frame 不在 TRACKS 里、listItems 直接滤掉，只有日程页用 listAllItems 拿到它。 */
export type Track = "wellness" | "sport" | "english" | "cert" | "ai" | "reading" | "frame";

export const TRACKS: { key: Track; name: string }[] = [
  { key: "wellness", name: "养生" },
  { key: "sport", name: "运动" },
  { key: "english", name: "英语" },
  { key: "cert", name: "HCIP" },
  { key: "ai", name: "AI方向" },
  { key: "reading", name: "阅读" },
];

export interface PlanItem {
  id: string;
  track: Track;
  /** '*'=每天，或 '1,3,5'（1=周一..7=周日） */
  days: string;
  time_slot: string | null;
  title: string;
  detail: string | null;
  url: string | null;
  /** 经期处理：null/''=不受影响；'skip'=经期隐藏；'swap'=经期换成 period_title/detail */
  period_action: string | null;
  period_title: string | null;
  period_detail: string | null;
  sort_order: number;
  /** 生效区间（2026-09-20 铁律「默认变更只变当天及以后」）：改历史条目＝旧行 valid_to=昨天
   *  封存 + 新内容 valid_from=今天另起一行。NULL＝不设界。matchesDay 传了 date 才生效。 */
  valid_from: string | null;
  valid_to: string | null;
}

/**
 * 「课程」的时间窗口（当天分钟数）——课程和运动同属 `track='sport'`，靠开始时间分开：
 * **18:30 开始的是课程**（周一声乐、周三太极，2027-01 已结课），其余时间的都是运动。
 *
 * 2027-01 之前这里是一条线 `CLASS_SPORT_SPLIT = 1190`（19:50 之前都算课程）。调作息后运动改到
 * 19:00、周六改到下午，那条线会把它们全算成课程，所以收窄成「只认 18:30 这一个开始时间」。
 * ⚠️ 以后要是真在 18:30 排运动，它会被算成课程——那时给课程换个判据，别挪这个窗口去迁就。
 *
 * ⚠️ **两处共用这一个常量**：时间轴的 `DOMAINS`（class 的窗口 / sport 的 exclude）和
 * 小表格时间轴周表的「课程」「运动」两行（`mini-table/sources.ts`）。各写一个数字迟早漂移
 * ——这个项目里「同一套判断写两遍就会走偏」已经栽过好几次（domainItems、todaysWorkTodos）。
 */
export const CLASS_SLOT = { from: 1110, to: 1120 } as const;

/** 这个开始时间（当天分钟数）算不算课程。见上面 `CLASS_SLOT` 的说明 */
export function isClassStart(startMin: number): boolean {
  return startMin >= CLASS_SLOT.from && startMin < CLASS_SLOT.to;
}

/** `time_slot`（"18:30–20:30"）→ 开始的当天分钟数；解析不出给 -1 */
export function slotStartOf(timeSlot: string | null): number {
  const m = (timeSlot ?? "").match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/** date -> 1..7（周一=1） */
export function dayNumOf(dateStr: string): number {
  const d = new Date(dateStr + "T00:00:00");
  return ((d.getDay() + 6) % 7) + 1;
}

/** days 语法（2026-09-20 扩充，Rosie 要「真正的单次调整」；不加列、不用跑 Supabase SQL）：
 *  · '*' 或 '1,3,5'＝按周几重复（老语义不变）
 *  · '@2026-09-24'＝**仅那一天**生效（单次条目；过了那天自然消失）
 *  · 任何规则后可挂 '!2026-09-24,2026-10-01'＝**这些日期跳过**（单次修改/删除＝原条目排除那天）
 *  ⚠️ date 不传时（老调用方式），@条目永不匹配、!排除不生效——所以知道具体日期的调用点都要把
 *  date 传进来，否则单次调整在那个视图里看不见。 */
export function matchesDay(item: PlanItem, dayNum: number, date?: string): boolean {
  // 生效区间（改动只影响当天及以后）：封存的旧条目只在它的历史区间里出现
  if (date) {
    if (item.valid_from && date < item.valid_from) return false;
    if (item.valid_to && date > item.valid_to) return false;
  }
  // ⚠️ 全角容错（2026-09-20 真事故）：Rosie 手填「2，4，6」（全角逗号），按半角解析
  // 匹配不到任何一天，仙人揉腹整条消失。读侧统一归一化，她怎么打都认。
  const days = item.days.replace(/，/g, ",").replace(/！/g, "!").replace(/＠/g, "@").replace(/\s/g, "");
  const [pat, exc] = days.split("!");
  if (date && exc && exc.split(",").includes(date)) return false;
  if (pat.startsWith("@")) return date !== undefined && pat.slice(1) === date;
  if (pat === "*") return true;
  return pat.split(",").includes(String(dayNum));
}

/** 给 days 追加一个「这天跳过」的排除日期（幂等） */
export function withDateExcluded(days: string, date: string): string {
  // 手打的全角「！」先换成半角，和 matchesDay 认的一致，否则新追加的排除不生效
  const [pat, exc] = days.replace(/！/g, "!").split("!");
  const list = exc ? exc.split(",") : [];
  if (!list.includes(date)) list.push(date);
  return `${pat}!${list.join(",")}`;
}

export async function listItems(): Promise<PlanItem[]> {
  const db = await getDb();
  // ⚠️ 骨架（track='frame'）在这里就滤掉：时间轴/总览/小表格的所有统计天然不含它，
  // 各消费方零改动。要骨架的只有日程页 ⇒ 用 listAllItems。
  return db.select<PlanItem[]>(
    `SELECT id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, valid_from, valid_to
     FROM plan_items WHERE deleted_at IS NULL AND track != 'frame' ORDER BY time_slot, sort_order`,
  );
}

/**
 * **已经删掉的**条目（不含骨架）。只给小表格回头数「那天做了什么」用（2026-12-24）：
 * 打过的勾是既成事实，条目后来删了，那天照样算做过——云端有 33 条完成记录挂在已删条目上
 * （大多是 9/18 那次重排之前的英语/阅读/AI 刷课），原来周表月表一律数不到。
 * ⚠️ 别拿它去渲染「现在的计划」，任何当前视图都该用 listItems。
 */
export async function listDeletedItems(): Promise<PlanItem[]> {
  const db = await getDb();
  return db.select<PlanItem[]>(
    `SELECT id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, valid_from, valid_to
     FROM plan_items WHERE deleted_at IS NOT NULL AND track != 'frame' ORDER BY time_slot, sort_order`,
  );
}

/** 含作息骨架的全量条目（目前只有日程页用） */
export async function listAllItems(): Promise<PlanItem[]> {
  const db = await getDb();
  return db.select<PlanItem[]>(
    `SELECT id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, valid_from, valid_to
     FROM plan_items WHERE deleted_at IS NULL ORDER BY time_slot, sort_order`,
  );
}

// 并发守卫：React StrictMode 在开发模式会把 effect 跑两遍，
// 两次并发的"查空→插种子"会各插一份；用单例 Promise 确保只播种一次。
let seedPromise: Promise<PlanItem[]> | null = null;

/**
 * 首次使用时写入种子计划，并把周期起点定为本周一。
 *
 * ⚠️⚠️ **没同步过 plan_items 就不播种**（2026-10-27 加，为手机/iPad 上线堵的坑）：
 * 新设备（尤其手机 4G 首开）若在首次同步完成前就进了页面，本地库还是空的，
 * 一播种就会把模板条目以「现在」的时间戳推上云，按「最后写入胜出」
 * **把她早就删掉的旧模板整批复活**（活库与 seed 已实质分叉，见 CLAUDE.md）。
 * 详细原理在 `sync.ts` 末尾「首次同步守卫」那段。
 * 没同步过就返回空数组：页面暂时空着，下一轮同步拉到真数据就好了——
 * 「看得见的空」远好过「看不见的脏」。
 * ⚠️ 「一键同步」/`resetToSeed` 已于 2026-10-29 整个删除（见 seed.ts 文件头）：
 * 它是**唯一**能绕过这道守卫的入口，而她的活库和模板早已分叉，按一次就是一场事故。
 * 以后别再加任何「用模板覆盖现有数据」的按钮。
 */
export function seedIfEmpty(): Promise<PlanItem[]> {
  if (!seedPromise) {
    seedPromise = (async () => {
      /**
       * ⚠️⚠️⚠️ **顺序和复查都是血的教训，别动**（2026-10-28 当天事故发生了两次）。
       *
       * 第二次的根因是**竞态**：原来的写法是先 `await listItems()`、再查守卫。
       * 手机那边页面先渲染出来（首次同步还在跑），此时本地确实是空的 ⇒ `existing=[]`；
       * 等到检查守卫那一行时，同步刚好把 plan_items 跑完、标记成「已同步」⇒ 守卫放行
       * ⇒ **拿着一份过期的「本地是空的」去播种**，36 条带着新时间戳推上云，
       * 把当天所有修复整批盖掉（第二次）。
       *
       * 三条一起上：
       * ① **守卫前置**——先问「这台设备知道云端长什么样吗」，再去读数据；
       * ② **同步进行中一律不播**——正在拉的数据还没落地，这时的「空」没有意义；
       * ③ **播种前再查一次**——跨过任何 await 之后，之前读到的「空」都可能已经过期。
       */
      if (!hasSyncedTable("plan_items") || isSyncing()) {
        seedPromise = null; // 别把「这次没播成」缓存住：下次（同步完成后）还要再试
        return [];
      }
      const existing = await listItems();
      if (existing.length > 0) return existing;
      {
        // ③ 复查：上面那次 await 期间同步可能刚把云端数据写进来
        const again = await listItems();
        if (again.length > 0) return again;
        if (isSyncing()) {
          seedPromise = null;
          return [];
        }
      }
      const db = await getDb();
      let order = 1;
      for (const s of SEED_ITEMS) {
        const f = newRecordFields();
        // 确定性 id：按内容（track|title|time_slot，已验证唯一）生成，任意设备一致 → 云同步去重（#25）
        const id = seedUuid(`plan_item:${s.track}|${s.title}|${s.time_slot}`);
        // ⚠️⚠️ 必须是 upsert，不能裸 INSERT（2026-09-18 修的真事故）：
        // 历史原因：已删除的 resetToSeed 会先把全部条目**软删**（行还在，只是 deleted_at 有值），
        // 再调这里重播。key 没变过的条目（如仙人揉腹）算出**同一个确定性 id**，
        // 裸 INSERT 撞主键 ⇒ 抛错 ⇒ 整个播种中止 ⇒ 时间轴 0 条。
        // 这个 bug 从 7 月潜伏到 9/18——她第一次点「一键同步」当场全空。
        // upsert 语义＝复活软删的同 id 行并更新全部内容字段；updated_at 用当前时间，
        // 晚于 resetToSeed 刚写的删除时间戳 ⇒ 本地和同步都以复活为准。
        await db.execute(
          `INSERT INTO plan_items (id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, created_at, updated_at, device_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT(id) DO UPDATE SET
             track = $2, days = $3, time_slot = $4, title = $5, detail = $6, url = $7,
             period_action = $8, period_title = $9, period_detail = $10, sort_order = $11,
             updated_at = $13, device_id = $14, deleted_at = NULL`,
          [id, s.track, s.days, s.time_slot, s.title, s.detail ?? null, s.url ?? null, s.period_action ?? null, s.period_title ?? null, s.period_detail ?? null, order++, f.created_at, f.updated_at, f.device_id],
        );
      }
      await setCycleStart(mondayOf(todayStr()));
      await setSeedVersion(SEED_VERSION);
      return listItems();
    })();
  }
  return seedPromise;
}

/** 已播种的模板版本；0 = 从未记录（老库） */
export async function getSeedVersion(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM app_settings WHERE key = 'plan_seed_version'",
  );
  return rows[0] ? Number(rows[0].value) : 0;
}

async function setSeedVersion(v: number): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('plan_seed_version', $1, $2)
     ON CONFLICT(key) DO UPDATE SET value = $1, updated_at = $2`,
    [String(v), nowIso()],
  );
}

/**
 * 增量补种：把模板里**新加的**条目补进库（ON CONFLICT DO NOTHING——
 * 已存在的行一个字段都不碰，她的编辑不会被模板覆盖），然后把版本号提上来。
 * ⚠️ 只对「纯新增」的模板升级正确（如 v25 加作息骨架）；改了已有条目的升级
 * 这里不会生效——而「一键同步」已删，所以那种升级就是**不落地**，这没关系：
 * 她的作息现在在日程页直接改，模板只服务新装机。日程页每次加载都调它，幂等。
 */
export async function ensureSeedAdditions(): Promise<void> {
  // ⚠️ 同 seedIfEmpty：没同步过就别往库里塞模板行，否则会在云端复活她删掉的条目。
  //    版本号存在 app_settings，所以两张表都同步过才算「知道云端长什么样」。
  if (!hasSyncedTable("plan_items") || !hasSyncedTable("app_settings") || isSyncing()) return;
  const cur = await getSeedVersion();
  if (cur >= SEED_VERSION) return;
  // 库版本太老 ⇒ 中间隔着修改型升级（如 v26 晚间改版），增量补会造成新旧条目并存，
  // 这里不动——宁可模板升级不落地，也不能新旧并存（她的作息以库里的为准）
  if (cur < SEED_RESET_BELOW) return;
  const db = await getDb();
  let order = 1;
  for (const s of SEED_ITEMS) {
    const f = newRecordFields();
    const id = seedUuid(`plan_item:${s.track}|${s.title}|${s.time_slot}`);
    await db.execute(
      `INSERT INTO plan_items (id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, created_at, updated_at, device_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT(id) DO NOTHING`,
      [id, s.track, s.days, s.time_slot, s.title, s.detail ?? null, s.url ?? null, s.period_action ?? null, s.period_title ?? null, s.period_detail ?? null, order++, f.created_at, f.updated_at, f.device_id],
    );
  }
  await setSeedVersion(SEED_VERSION);
}


/** 条目的生效区间已经结束了吗（被后来的安排替换掉的旧行）。这种行「从今天起」怎么改都改不到以后 */
export function isEnded(item: Pick<PlanItem, "valid_to">, today: string): boolean {
  return !!item.valid_to && item.valid_to < today;
}

/**
 * 从 `item` 拆出去的副本该从哪天生效到哪天：不早于 fromDate、也不早于原条目开始，**结束跟原条目一样**。
 * ⚠️ 2027-01 起早晚几项分三档（同一标题几行首尾相接），副本不带结束日就会穿过后面几档、和它们重叠。
 */
export function spanFrom(
  item: Pick<PlanItem, "valid_from" | "valid_to">,
  fromDate: string,
): { valid_from: string; valid_to: string | null } {
  if (isEnded(item, fromDate)) return { valid_from: fromDate, valid_to: null };
  return { valid_from: item.valid_from && item.valid_from > fromDate ? item.valid_from : fromDate, valid_to: item.valid_to };
}

export async function createItem(
  fields: Pick<PlanItem, "track" | "days" | "time_slot" | "title"> & {
    url?: string | null;
    detail?: string | null;
    /** 不给＝今天起、不设结束。从别的条目拆出来的副本传 `spanFrom(原条目, 今天)` */
    valid_from?: string | null;
    valid_to?: string | null;
    /** 经期规则。从别的条目拆出来的副本要带上原条目的，否则「经期不做」的条目拆出来的那天经期照样出现 */
    period_action?: string | null;
    period_title?: string | null;
    period_detail?: string | null;
  },
  sortOrder: number,
): Promise<PlanItem> {
  const db = await getDb();
  const f = newRecordFields();
  // 新建默认 valid_from=今天：新加的条目不出现在过去的周里（不污染历史，2026-09-20 铁律）
  const validFrom = fields.valid_from ?? todayStr();
  const validTo = fields.valid_to ?? null;
  await db.execute(
    `INSERT INTO plan_items (id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, valid_from, valid_to, created_at, updated_at, device_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [f.id, fields.track, fields.days, fields.time_slot ?? null, fields.title, fields.detail ?? null, fields.url ?? null, fields.period_action ?? null, fields.period_title ?? null, fields.period_detail ?? null, sortOrder, validFrom, validTo, f.created_at, f.updated_at, f.device_id],
  );
  return {
    id: f.id,
    track: fields.track,
    days: fields.days,
    time_slot: fields.time_slot,
    title: fields.title,
    detail: fields.detail ?? null,
    url: fields.url ?? null,
    period_action: fields.period_action ?? null,
    period_title: fields.period_title ?? null,
    period_detail: fields.period_detail ?? null,
    sort_order: sortOrder,
    valid_from: validFrom,
    valid_to: validTo,
  };
}

const ITEM_COLS =
  "id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, valid_from, valid_to";

async function readItem(id: string): Promise<PlanItem | null> {
  const db = await getDb();
  const rows = await db.select<PlanItem[]>(`SELECT ${ITEM_COLS} FROM plan_items WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return rows[0] ?? null;
}

/** 改生效区间的操作一个一个来（同 projects 的 editProject：排队 + 每次重读） */
let editChain: Promise<unknown> = Promise.resolve();
function queued<T>(fn: () => Promise<T>): Promise<T> {
  const run = editChain.then(fn);
  editChain = run.catch(() => undefined);
  return run;
}

/** 只改「fromDate 起」（2026-09-20 Rosie 铁律「默认变更只变当天以及以后，不改之前的——
 *  不然等我后面更新了，前面的学习痕迹也被抹掉了」）：
 *  · 历史条目（fromDate 之前就已生效）⇒ 旧行封存到昨天（valid_to），改后的内容以新行
 *    从今天起生效——过去几周的日程/小表格/打卡记录保持当时的样子（勾挂在旧 id 上）；
 *  · 今天才建的、或还没开始生效的条目 ⇒ 原地改，不留一次性的壳。
 *
 * ⚠️ 2027-01-01 补的三条（原来只管 valid_from，三档作息一来就全踩上了）：
 *  · **新行的结束日跟旧行一样**。原来新行不带 valid_to：改第一档的某一条，它就一直活到
 *    第二、三档里去，和那两档的同名条目并排出现。
 *  · **已经结束的旧行不再另起新行**（`isEnded`）。它管的那段日子已经过去，原来对它再改一次
 *    就会凭空多出一条从今天起的重复行（日程页连按两次保存就是这么来的）。
 *  · **今天已经打的勾、写的笔记跟着走到新行**（只在没改「哪几天」时）。原来勾留在旧 id 上，
 *    改一句说明，今天这条就变回没做。
 *
 * 返回「从 fromDate 起管这件事的那一行」的 id：没拆行就是原 id，拆了就是新行的。 */
export function editItemFrom(
  item: PlanItem,
  changes: Partial<Pick<PlanItem, "title" | "time_slot" | "days" | "detail" | "url" | "period_title" | "period_detail">>,
  fromDate: string,
): Promise<string> {
  return queued(async () => {
    const cur = await readItem(item.id);
    if (!cur || isEnded(cur, fromDate)) return item.id;
    const db = await getDb();
    const merged = { ...cur, ...changes };
    const historic = !cur.valid_from || cur.valid_from < fromDate;
    if (!historic) {
      await db.execute(
        "UPDATE plan_items SET title = $1, time_slot = $2, days = $3, detail = $4, url = $5, period_title = $6, period_detail = $7, updated_at = $8 WHERE id = $9",
        [merged.title, merged.time_slot ?? null, merged.days, merged.detail ?? null, merged.url ?? null, merged.period_title ?? null, merged.period_detail ?? null, nowIso(), cur.id],
      );
      return cur.id;
    }
    const f = newRecordFields();
    await db.execute(
      `INSERT INTO plan_items (id, track, days, time_slot, title, detail, url, period_action, period_title, period_detail, sort_order, valid_from, valid_to, created_at, updated_at, device_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [f.id, merged.track, merged.days, merged.time_slot ?? null, merged.title, merged.detail ?? null, merged.url ?? null, cur.period_action ?? null, merged.period_title ?? null, merged.period_detail ?? null, cur.sort_order, fromDate, cur.valid_to ?? null, f.created_at, f.updated_at, f.device_id],
    );
    await db.execute("UPDATE plan_items SET valid_to = $1, updated_at = $2 WHERE id = $3", [addDays(fromDate, -1), nowIso(), cur.id]);
    const next: PlanItem = { ...merged, id: f.id, valid_from: fromDate, valid_to: cur.valid_to ?? null };
    const ts = nowIso();
    for (const table of ["plan_checks", "plan_notes"]) {
      const rows = await db.select<{ id: string; date: string }[]>(
        `SELECT id, date FROM ${table} WHERE item_id = $1 AND date >= $2`,
        [cur.id, fromDate],
      );
      for (const r of rows) {
        if (!matchesDay(next, dayNumOf(r.date), r.date)) continue;
        await db.execute(`UPDATE ${table} SET item_id = $1, updated_at = $2 WHERE id = $3`, [f.id, ts, r.id]);
      }
    }
    return f.id;
  });
}

/** 删除同样只删「fromDate 起」：历史条目封存（过去照常显示），今天才建的才真软删 */
export function retireOrDeleteItem(item: PlanItem, fromDate: string): Promise<void> {
  return queued(async () => {
    const cur = await readItem(item.id);
    // 已经结束的行没有「以后」可删。原来会把它的 valid_to 往后推到昨天，和后面几档重叠
    if (!cur || isEnded(cur, fromDate)) return;
    if (cur.valid_from && cur.valid_from >= fromDate) {
      await deleteItem(cur.id);
      return;
    }
    const db = await getDb();
    await db.execute("UPDATE plan_items SET valid_to = $1, updated_at = $2 WHERE id = $3", [addDays(fromDate, -1), nowIso(), cur.id]);
  });
}

/** 经期开关是否打开 */
export async function getPeriodOn(): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM app_settings WHERE key = 'plan_period_on'",
  );
  return rows[0]?.value === "1";
}

export async function setPeriodOn(on: boolean): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('plan_period_on', $1, $2)
     ON CONFLICT(key) DO UPDATE SET value = $1, updated_at = $2`,
    [on ? "1" : "0", nowIso()],
  );
}

/**
 * 经期视图变换：开关打开时，
 * 'skip' 条目返回 null（隐藏），'swap' 条目替换标题/备注。
 */
export function applyPeriod(item: PlanItem, periodOn: boolean): PlanItem | null {
  if (!periodOn || !item.period_action) return item;
  if (item.period_action === "skip") return null;
  if (item.period_action === "swap") {
    return {
      ...item,
      title: item.period_title || item.title,
      detail: item.period_detail || item.detail,
    };
  }
  return item;
}

/**
 * **只让某条在某一天不生效**——往 days 后面挂 `!日期`，重复规则本身一个字不动。
 *
 * ⚠️ 2026-09-22 Rosie 点名的语义：「如果我在时间轴里做调整，默认为当日的调整，
 * 不影响后一天或后一周等时间，仅调整当天」。所以时间轴里的「删除」＝**今天不做这个**，
 * 不是把这条计划从模板里拿掉：昨天的打卡照旧、明天照旧出现。
 * 也正因为它不破坏模板，删除按钮才能对**所有**条目放开（原来只有自己加的「计划外」可删，
 * 种子条目怕误删而锁着——那道锁现在没有存在的理由了）。
 */
export async function excludeItemDate(item: PlanItem, date: string): Promise<void> {
  const db = await getDb();
  // 在库里现在的 days 上追加，不拿页面上那份：页面手里的可能是旧的，
  // 先后排除两天时第二次会把第一次的排除盖掉
  const cur = await readItem(item.id);
  await db.execute("UPDATE plan_items SET days = $1, updated_at = $2 WHERE id = $3", [
    withDateExcluded(cur?.days ?? item.days, date),
    nowIso(),
    item.id,
  ]);
}

/**
 * 把 `fromId` 上从 `fromDate` 起的打勾和笔记，挪到 `to` 这一条上——只挪 `to` 在那天确实排着的。
 * 日程页「只改周 X」「仅这一天」用：那一天改由新建的条目管，原来打的勾不跟过去的话，
 * 今天这条会变回没做；她再勾一次，周表那格就数成两遍。
 */
export async function moveMarksTo(fromId: string, to: PlanItem, fromDate: string): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  for (const table of ["plan_checks", "plan_notes"]) {
    const rows = await db.select<{ id: string; date: string }[]>(
      `SELECT id, date FROM ${table} WHERE item_id = $1 AND date >= $2`,
      [fromId, fromDate],
    );
    for (const r of rows) {
      if (!matchesDay(to, dayNumOf(r.date), r.date)) continue;
      await db.execute(`UPDATE ${table} SET item_id = $1, updated_at = $2 WHERE id = $3`, [to.id, ts, r.id]);
    }
  }
}

/** 改时间段和星期（日程页编辑用）。days：'*' 或 '1,3,5'；timeSlot 空串存 null（当天无固定钟点） */
export async function updateItemSlot(id: string, timeSlot: string, days: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE plan_items SET time_slot = $1, days = $2, updated_at = $3 WHERE id = $4", [
    timeSlot.trim() || null,
    days.trim() || "*",
    nowIso(),
    id,
  ]);
}

export async function updateItemUrl(id: string, url: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE plan_items SET url = $1, updated_at = $2 WHERE id = $3", [
    url || null,
    nowIso(),
    id,
  ]);
}

/** 真软删。只给 `retireOrDeleteItem` 用（今天才建的条目）；别的地方要删一律走它，别直接调这个 */
async function deleteItem(id: string): Promise<void> {
  const db = await getDb();
  const ts = nowIso();
  await db.execute("UPDATE plan_items SET deleted_at = $1, updated_at = $1 WHERE id = $2", [ts, id]);
}

/** 每个条目「最近一天」的进度笔记：item_id -> note（跨日期取最新；用于待办历史已完成回看「做了什么」） */
export async function listLatestNotes(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.select<{ item_id: string; note: string | null }[]>(
    "SELECT item_id, note FROM plan_notes WHERE deleted_at IS NULL ORDER BY date ASC",
  );
  const m: Record<string, string> = {};
  for (const r of rows) if (r.note) m[r.item_id] = r.note; // 日期升序，后写覆盖=保留最新
  return m;
}

/**
 * 每个条目**最近一次「已完成」**的日期：item_id -> 'YYYY-MM-DD'。
 * 用于总览「四条线」判断某条线最近哪天真的动过。
 *
 * ⚠️⚠️ **skip 不算推进**——`status='skip'`＝「今天做不了」，是一个决定、不是完成，
 * 必须排除。踩过的实例：英语晨间那三条（复习/学新课/朗读）打过 6 次卡但**全是 skip**，
 * 若按"打过卡"算，英语会显示成一条健康活跃的线，那是骗人的（2026-07-30 查真实数据发现）。
 * `status IS NULL` 视作 done（v11 之前的老行没有 status 列值，见 listChecks 同样处理）。
 *
 * 用一条聚合查询拿全部，别按天循环 listCheckStatus——那样查 14 天要 14 次，
 * 而且线闲置超过窗口就查不到「最近一次」了（华为认证从建库起一次没勾过）。
 */
export async function latestDoneByItem(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.select<{ item_id: string; d: string }[]>(
    `SELECT item_id, MAX(date) AS d FROM plan_checks
     WHERE deleted_at IS NULL AND (status IS NULL OR status = 'done')
     GROUP BY item_id`,
  );
  const m: Record<string, string> = {};
  for (const r of rows) if (r.d) m[r.item_id] = r.d;
  return m;
}

/** 每个条目最近一条**非空**进度笔记，连日期一起给：item_id -> {note, date}。
 *  跟 `listLatestNotes` 的区别只是多带了 date（总览要显示「这条笔记是哪天写的」）。 */
export async function latestNoteByItem(): Promise<Record<string, { note: string; date: string }>> {
  const db = await getDb();
  const rows = await db.select<{ item_id: string; note: string | null; date: string }[]>(
    "SELECT item_id, note, date FROM plan_notes WHERE deleted_at IS NULL ORDER BY date ASC",
  );
  const m: Record<string, { note: string; date: string }> = {};
  // 日期升序、后写覆盖 ＝ 每个条目留最新那条
  for (const r of rows) if (r.note && r.note.trim()) m[r.item_id] = { note: r.note.trim(), date: r.date };
  return m;
}

/** 某天各条目的进度笔记：item_id -> note */
export async function listNotes(date: string): Promise<Map<string, string>> {
  const db = await getDb();
  const rows = await db.select<{ item_id: string; note: string | null }[]>(
    "SELECT item_id, note FROM plan_notes WHERE date = $1 AND deleted_at IS NULL",
    [date],
  );
  const m = new Map<string, string>();
  for (const r of rows) if (r.note) m.set(r.item_id, r.note);
  return m;
}

/** upsert 某条目某天的进度笔记 */
export async function setNote(itemId: string, date: string, note: string): Promise<void> {
  const db = await getDb();
  const existing = await db.select<{ id: string }[]>(
    "SELECT id FROM plan_notes WHERE item_id = $1 AND date = $2",
    [itemId, date],
  );
  const ts = nowIso();
  if (existing[0]) {
    await db.execute(
      "UPDATE plan_notes SET note = $1, deleted_at = NULL, updated_at = $2 WHERE id = $3",
      [note || null, ts, existing[0].id],
    );
  } else {
    const f = newRecordFields();
    await db.execute(
      "INSERT INTO plan_notes (id, item_id, date, note, created_at, updated_at, device_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [f.id, itemId, date, note || null, f.created_at, f.updated_at, f.device_id],
    );
  }
}

/** 计划打卡三态：'done'=已完成，'skip'=今天做不了；无行=待做。旧行 status 为 NULL，按 done 处理。 */
export type CheckStatus = "done" | "skip";

/** 某天「已完成」的条目 id 集合（skip 不计入；供完成计数/昨日宽限/待办镜像 done 用） */
export async function listChecks(date: string): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ item_id: string }[]>(
    "SELECT item_id FROM plan_checks WHERE date = $1 AND deleted_at IS NULL AND (status IS NULL OR status = 'done')",
    [date],
  );
  return new Set(rows.map((r) => r.item_id));
}

/** 某天各条目的决定状态：item_id -> 'done' | 'skip'（无行＝待做，不在 map 里） */
export async function listCheckStatus(date: string): Promise<Map<string, CheckStatus>> {
  const db = await getDb();
  const rows = await db.select<{ item_id: string; status: string | null }[]>(
    "SELECT item_id, status FROM plan_checks WHERE date = $1 AND deleted_at IS NULL",
    [date],
  );
  const m = new Map<string, CheckStatus>();
  for (const r of rows) m.set(r.item_id, r.status === "skip" ? "skip" : "done");
  return m;
}

/** 设置某条目某天的决定状态；null＝撤销回「待做」（软删除该行） */
export async function setCheckStatus(
  itemId: string,
  date: string,
  status: CheckStatus | null,
): Promise<void> {
  const db = await getDb();
  const existing = await db.select<{ id: string }[]>(
    "SELECT id FROM plan_checks WHERE item_id = $1 AND date = $2",
    [itemId, date],
  );
  const ts = nowIso();
  if (existing[0]) {
    if (status === null) {
      await db.execute("UPDATE plan_checks SET deleted_at = $1, updated_at = $1 WHERE id = $2", [ts, existing[0].id]);
    } else {
      await db.execute(
        "UPDATE plan_checks SET status = $1, deleted_at = NULL, updated_at = $2 WHERE id = $3",
        [status, ts, existing[0].id],
      );
    }
    return;
  }
  if (status === null) return;
  const f = newRecordFields();
  await db.execute(
    "INSERT INTO plan_checks (id, item_id, date, status, created_at, updated_at, device_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [f.id, itemId, date, status, f.created_at, f.updated_at, f.device_id],
  );
}

/** 切换完成状态（用于昨日宽限「补勾」）；返回切换后是否已完成 */
export async function toggleCheck(itemId: string, date: string): Promise<boolean> {
  const done = (await listChecks(date)).has(itemId);
  await setCheckStatus(itemId, date, done ? null : "done");
  return !done;
}

// ---------- 4 周递进周期 ----------

export const CYCLE_PHASES = [
  "适应周：跟练做 2/3 量即可",
  "完整周：足量跟完",
  "加量周：心肺日 +10 分钟",
  "减载周：恢复为主，评估体感",
];

export async function getCycleStart(): Promise<string | null> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM app_settings WHERE key = 'plan_cycle_start'",
  );
  return rows[0]?.value ?? null;
}

export async function setCycleStart(date: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('plan_cycle_start', $1, $2)
     ON CONFLICT(key) DO UPDATE SET value = $1, updated_at = $2`,
    [date, nowIso()],
  );
}

/** 当前处于 4 周周期的第几周（1-4） */
/** 周期第几周：**持续累计不归零**（2026-09-20 Rosie：「后面每周的周数记得变化」，
 *  起点已重置为 2026-09-21 那周＝第 1 周）。4 周训练相位由调用方拿 (week-1)%4 取。 */
export function cycleWeekOf(cycleStart: string, today: string): number {
  const ms = new Date(today + "T00:00:00").getTime() - new Date(cycleStart + "T00:00:00").getTime();
  const weeks = Math.max(0, Math.floor(ms / (7 * 24 * 3600 * 1000)));
  return weeks + 1;
}

/**
 * 冲刺路线的「实际做了什么」（2026-09-01 加，Rosie：「最好是有计划，然后允许我在
 * 计划后写入我实际做了什么」）。
 *
 * ⚠️ **复用 `app_settings`、零改库**——跟体重库/补剂打卡/单词标熟同一套。
 * key ＝ `roadmap:<阶段id>:note`（她写的实际进展）和 `roadmap:<阶段id>:status`
 * （'active' | 'done' | ''＝未开始）。**一个阶段两个 key**，别塞成一条 JSON
 * （同步是最后写入胜出，整片一条会被跨设备互相盖掉——老规矩）。
 *
 * 计划本身（阶段的目标文案）在 `roadmap.ts` 里当代码常量维护，**不入库**：
 * 它是我出的方向，改方向改代码就行；她的那部分（note/status）才需要跨设备同步。
 */
const ROADMAP_PREFIX = "roadmap:";

export interface RoadmapMark {
  note: string;
  status: "" | "active" | "done";
}

/** 所有阶段的标记：阶段id -> {note, status} */
export async function getRoadmapMarks(): Promise<Record<string, RoadmapMark>> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>(
    `SELECT key, value FROM app_settings WHERE key LIKE '${ROADMAP_PREFIX}%'`,
  );
  const out: Record<string, RoadmapMark> = {};
  for (const r of rows) {
    const rest = r.key.slice(ROADMAP_PREFIX.length);
    const i = rest.lastIndexOf(":");
    if (i < 0) continue;
    const id = rest.slice(0, i);
    const field = rest.slice(i + 1);
    if (!out[id]) out[id] = { note: "", status: "" };
    if (field === "note") out[id].note = r.value;
    if (field === "status" && (r.value === "active" || r.value === "done" || r.value === ""))
      out[id].status = r.value as RoadmapMark["status"];
  }
  return out;
}

/** 写一个阶段的一个字段。时间戳单调递增（同体重库，防被旧行盖回） */
export async function setRoadmapMark(
  stageId: string,
  field: "note" | "status",
  value: string,
): Promise<void> {
  const db = await getDb();
  const key = `${ROADMAP_PREFIX}${stageId}:${field}`;
  const prev = await db.select<{ updated_at: string }[]>(
    "SELECT updated_at FROM app_settings WHERE key = $1",
    [key],
  );
  const now = nowIso();
  const prevTs = prev[0]?.updated_at ?? "";
  const ts = now > prevTs ? now : new Date(Date.parse(prevTs) + 1000).toISOString();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
     ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
    [key, value, ts],
  );
}
