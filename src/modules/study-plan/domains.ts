/** 时间轴的「域」：DOMAINS 定义、条目归域、时段计算、此刻该停在哪个域。不含界面。 */
import { todayStr } from "@/lib/dates";
import { CLASS_SLOT, matchesDay, type PlanItem, type Track } from "./data";

/** 今天视图（此刻时间轴）的领域：养生→英语→工作→学习→运动→阅读，按一天时间早晚排 */
export interface Domain {
  key: string;
  name: string;
  start: number; // 当天分钟数，用于按当前时间自动定位到该做的事
  time: string;
  color: string;
  tint: string;
  textc: string;
  source: "plan" | "todo";
  tracks?: Track[];
  noteRequired: boolean;
  timeMin?: number; // 只收该时间(分钟)及以后的条目
  timeMax?: number; // 只收该时间之前的条目
  weekdaysOnly?: boolean; // 只在工作日(周一~五)出现，周末隐藏（如「工作」域）
  weekendOnly?: boolean; // 只在周末出现，工作日隐藏（如周末下午的「学习」域）
  /** 不收开始时间落在 [from, to) 里的条目——给「除了某个窗口之外都归我」的域用（运动＝sport 里除了课程的） */
  exclude?: readonly [number, number];
  /** 轴上显示的时段文本。`source: "todo"` 的域（工作）没有 plan_items，时段只能写死 */
  timeLabel?: string;
  /** 同上：该域的结束分钟数，给红线定位算。⚠️ 和 timeLabel 是两份——一份给人看、一份给代码算，
   *  **谁都不解析谁**（从 timeLabel 正则解析结束时间的写法当天翻车过两次，见 domainEndMin） */
  end?: number;
}

/**
 * 时间轴的「域」＝一天里的大块（养生/英语/工作/日日学/学习/运动/阅读/睡前）。
 *
 * ⚠️⚠️ **2026-09-22 按 Rosie 的真实作息重切（她原话：学习 13:00–19:45 那一大段不对，
 * 应该拆成 13:00–14:00 日日学、14:05–17:45 工作、18:30–19:45 学习）**。
 * 之前只有一个 `study` 域收全部 ai 条目，于是 min–max 把「日日学 13:00」和「学习 19:45」
 * 算成一整段、把下午上班时间整个吞了；下午的工作也没有自己的轴节点（work 域只有上午一个 start）。
 *
 * 切法＝**同一个 track 按时间窗口分成几个域**（`timeMin`/`timeMax`），这样工作日和周末
 * 用同一套定义各自成立，不用为周末另写一份：
 *   ai「日日学」13:00–13:55（周1-5）      → daily（weekdaysOnly）
 *   ai「学习」09:45–12:00（周6,7）        → studyAM
 *   ai「学习」13:00–17:55（周6或7下午）    → studyPM（weekendOnly）
 *   ai「学习」18:30–19:45（周2,4,5）、周日的复盘/排课表 → study
 * ⚠️ **今天没有条目的 plan 域不进轴**（见 `domains` 的 filter）——否则工作日会冒出
 * 两个空的「学习」占位，跟上午的工作撞在一起。
 * ⚠️ 工作域是 `source: "todo"`（内容来自待办、没有 plan_items），所以时段只能写死在
 * `timeLabel` 里——**改上班时间要同时改这里和骨架 frame 那两条「工作」**，别只改一处。
 */
export const DOMAINS: Domain[] = [
  // 养生只收上午的（泡脚/睡前拉伸这类晚间养生归到最后的「睡前」节点）
  { key: "wellness", name: "养生", start: 435, time: "7:15", color: "#A6CBF1", tint: "#F3F8FE", textc: "#185FA5", source: "plan", tracks: ["wellness"], noteRequired: false, timeMax: 720 },
  // 2026-09-01 新作息：07:30 先吃早餐、英语 07:55 才开始（三条合并成一条整块）
  // ⚠️ 2027-01 加 timeMax：英语分成了白天（早上网课、白天背单词）和晚上（睡前复习、周六复盘）两段，
  //    不切开的话这个域的时段会显示成「08:15–22:20」。晚上那段在下面的 englishPM。
  // ⚠️ 2027-01-02 再切一刀：网课挪到了午休，上午只剩开工前背单词那一小段。不切的话这个域的时段是
  //    「09:15–13:05」，把上午的工作和午饭整个套住，「当前」会一上午都停在英语上。中午那段在下面的 englishNoon。
  { key: "english", name: "英语", start: 555, time: "9:15", color: "#5E9AE0", tint: "#EFF6FD", textc: "#0C447C", source: "plan", tracks: ["english"], noteRequired: true, timeMax: 720 },
  /**
   * ⚠️⚠️ **工作域的时段是写死在这里的**（`source:"todo"` 没有 plan_items 可读），
   * 所以**她在日程里改了工作块的时间，这里必须手动跟着改**，否则时间轴会画出一个
   * 跟日程对不上的工作条。2026-10-28 就是这么翻车的：她把下午工作改成 14:00–16:45、
   * 16:50 吃晚餐、17:20 继续工作，而这里还写着 14:05–17:20 ⇒ 工作条直接盖住了晚餐。
   */
  { key: "work", name: "工作", start: 580, time: "9:40", timeLabel: "09:40–11:40", end: 700, color: "#85B7EB", tint: "#F0F6FD", textc: "#185FA5", source: "todo", noteRequired: false, weekdaysOnly: true },
  // 中午的英语（午休前半段的网课）。窗口 12:00–18:00，和上午的 english、晚上的 englishPM 首尾相接，三个域不重叠
  { key: "englishNoon", name: "英语", start: 740, time: "12:20", color: "#5E9AE0", tint: "#EFF6FD", textc: "#0C447C", source: "plan", tracks: ["english"], noteRequired: true, timeMin: 720, timeMax: 1080 },
  // 周末上午的学习（09:45–12:00，周六日）——工作日这一段是上班，域为空自动隐藏
  { key: "studyAM", name: "学习", start: 585, time: "9:45", color: "#2E7CD6", tint: "#E6F1FB", textc: "#042C53", source: "plan", tracks: ["cert", "ai"], noteRequired: true, timeMin: 540, timeMax: 780 },
  // 日日学 13:00–13:55（周一~周五，午休后那一小时）。
  // ⚠️ 2026-10-29 加 weekdaysOnly（Rosie：「日日学本身就是针对周中的，周末不做的」，条目 days 确实是 1,2,3,4,5）。
  //    不加的话，周末那条 13:00 开始的 AI 大块会掉进这个域、在时间轴上顶着「日日学」的名字。
  { key: "daily", name: "日日学", start: 780, time: "13:00", color: "#5E9AE0", tint: "#EFF6FD", textc: "#0C447C", source: "plan", tracks: ["ai"], noteRequired: true, timeMin: 780, timeMax: 840, weekdaysOnly: true },
  // 下午上班（14:05–17:20，晚餐 17:25–17:45 是骨架卡，自己一行）
  // 下午工作只到 16:45——16:50 晚餐、17:20 那一小段「继续工作」在日程里是独立的骨架块，
  // 这里不收，否则工作条会横跨晚餐（见上面 work 的注释）
  { key: "work2", name: "工作", start: 840, time: "14:00", timeLabel: "14:00–16:45", end: 1005, color: "#85B7EB", tint: "#F0F6FD", textc: "#185FA5", source: "todo", noteRequired: false, weekdaysOnly: true },
  // 周末下午的学习大块（13:00–17:55）——2026-10-29 从周六对调到周日，窗口也从 14:00 放宽到 13:00。
  // ⚠️ weekendOnly 和 daily 的 weekdaysOnly 是一对：两个域的时间窗口现在重叠（都含 13:00–14:00），
  //    靠「工作日只出 daily、周末只出 studyPM」分开。少了任何一边，13:00 的条目都会同时进两个域。
  { key: "studyPM", name: "学习", start: 780, time: "13:00", color: "#2E7CD6", tint: "#E6F1FB", textc: "#042C53", source: "plan", tracks: ["cert", "ai"], noteRequired: true, timeMin: 780, timeMax: 1080, weekendOnly: true },
  // 晚间学习 18:30–19:45（周2,4,5；周日是复盘/排课表）
  // ⚠️ `tracks` 里保留 "cert"：华为认证只是**暂停**（种子条目已移除），想恢复时
  // 把 seed.ts 那两条加回来就能直接归位，不用再动这里。
  { key: "study", name: "学习", start: 1110, time: "18:30", color: "#2E7CD6", tint: "#E6F1FB", textc: "#042C53", source: "plan", tracks: ["cert", "ai"], noteRequired: true, timeMin: 1080 },
  // 2026-10-19 她：「周一和周三的内容既然是课程，那改成课程呀不要叫运动」——声乐课/太极课
  // 确实不是运动。跟 work/study 一样**按时间窗口把同一个 track 拆成两个域**，零数据改动：
  // 课程＝18:30 起的 sport 条目（周一声乐、周三太极，上到 20:30）；运动＝19:50 起的（热身+瑜伽，周二四六日）。
  // ⚠️ 两边时段不重叠所以分得干净；`domainItems` 按**开始时间**归域，声乐课 18:30 不会漏进运动。
  // ⚠️ 将来若加**早于 18:30** 的 sport 条目（早操之类），它两个域都收不到 ⇒ 那时要么放宽课程域的
  // timeMin、要么再加一个上午的运动域，别直接把 sport 的 timeMin 删掉（那样课程会同时出现在两个域）。
  // ⚠️⚠️ 2027-01 改（上面那几行说的「19:50 分界」已经不成立）：两门课结课了，运动改到 19:00、周六在下午。
  //    课程域收窄成「只认 18:30 开始的」（`CLASS_SLOT`），运动域＝sport 里**除此之外**的全部（`exclude`），
  //    不再有 timeMin——所以白天的运动也收得到，上面担心的「早于 18:30 两个域都收不到」不会发生了。
  { key: "class", name: "课程", start: 1110, time: "18:30", color: "#6FA7E4", tint: "#EFF6FD", textc: "#0C447C", source: "plan", tracks: ["sport"], noteRequired: false, timeMin: CLASS_SLOT.from, timeMax: CLASS_SLOT.to },
  { key: "sport", name: "运动", start: 1140, time: "19:00", color: "#6FA7E4", tint: "#EFF6FD", textc: "#0C447C", source: "plan", tracks: ["sport"], noteRequired: false, exclude: [CLASS_SLOT.from, CLASS_SLOT.to] },
  // 晚上的英语（睡前复习、周六的本周复盘）。不要求写笔记才能打勾：睡前那段只回顾，写不出什么
  { key: "englishPM", name: "英语", start: 1320, time: "22:00", color: "#5E9AE0", tint: "#EFF6FD", textc: "#0C447C", source: "plan", tracks: ["english"], noteRequired: false, timeMin: 1080 },
  { key: "reading", name: "阅读", start: 1260, time: "21:00", color: "#85B7EB", tint: "#F0F6FD", textc: "#185FA5", source: "plan", tracks: ["reading"], noteRequired: true },
  // 晚上的 wellness 条目切成两个域（2027-01）：傍晚（到家练声，18:00–20:00）和睡前（泡脚、睡前拉伸、揉腹，20:00 之后）。
  // 不切的话练声和揉腹在同一个域里，时段会显示成「18:15–22:50」，盖住整个晚上。
  { key: "dusk", name: "傍晚", start: 1095, time: "18:15", color: "#A6CBF1", tint: "#F3F8FE", textc: "#185FA5", source: "plan", tracks: ["wellness"], noteRequired: false, timeMin: 1080, timeMax: 1200 },
  { key: "bedtime", name: "睡前", start: 1260, time: "21:00", color: "#A6CBF1", tint: "#F3F8FE", textc: "#185FA5", source: "plan", tracks: ["wellness"], noteRequired: false, timeMin: 1200 },
];

export function nowMinutes(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/** 从 time_slot（如 "21:00–21:40"）解析开始分钟数 */
export function slotStartMin(item: PlanItem): number {
  const m = (item.time_slot ?? "").match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/** 某领域今天该做的计划条目（含时段过滤：养生只收上午、睡前只收 18:00 之后）。
 *  抽出来是因为「当前」的大卡片、左侧进度条、「今天」的紧凑清单三处都要用同一套判断，
 *  以前只写在 planCards 里，另两处一复制就会走偏。 */
export function domainItems(d: Domain, list: PlanItem[]): PlanItem[] {
  if (d.source !== "plan" || !d.tracks) return [];
  return list.filter((i) => {
    if (!d.tracks!.includes(i.track)) return false;
    const s = slotStartMin(i);
    if (d.timeMax !== undefined && s >= d.timeMax) return false;
    if (d.timeMin !== undefined && s < d.timeMin) return false;
    if (d.exclude && s >= d.exclude[0] && s < d.exclude[1]) return false;
    return true;
  });
}

/** 轴节点的时段标签（2026-09-20 Rosie：只显示开始时间不清晰）：按今天该域条目的
 *  实际时间算 min–max。周末学习域会跨午休（09:40–18:00），min–max 是粗颗粒，但仍比
 *  单个开始时间信息多；没有带时段条目时回退 d.time。改条目时间后这里自动跟着变。 */
/** 某域今天的结束时刻（分钟）——红线定位要用：一行还没结束时，红线该画在它**上面**。
 *  plan 域取今天各条目的最晚结束；todo 域（工作）没有条目，用写死的 `end`。
 *
 *  ⚠️⚠️ **别再改回「从 timeLabel 里正则解析结束时间」**（2026-09-22 当天返工两次）：
 *  第一版就是那么写的，结果用 perl 往文件里插这行代码时 `\s` `\d` 的反斜杠被吃掉，
 *  变成 `/[–—-]s*(d{1,2}):(d{2})/` —— 永远匹配不上 "10:15–12:00"，于是工作域的结束时间
 *  退化成了开始时间，11:13 明明在工作当中、红线却画到了工作下面（她第二次截图指出来的）。
 *  显示文本和参与计算的数字**各存一份**：`timeLabel` 只管显示，`end` 只管算，谁都不解析谁。
 */
export function domainEndMin(d: Domain, list: PlanItem[]): number {
  let to = -1;
  for (const it of domainItems(d, list)) to = Math.max(to, slotEndMin(it));
  return to > 0 ? to : (d.end ?? d.start);
}

export function domainTimeLabel(d: Domain, list: PlanItem[]): string {
  let from = Infinity;
  let to = -1;
  for (const it of domainItems(d, list)) {
    const m = (it.time_slot ?? "").match(/(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/);
    if (!m) continue;
    from = Math.min(from, Number(m[1]) * 60 + Number(m[2]));
    to = Math.max(to, Number(m[3]) * 60 + Number(m[4]));
  }
  if (to < 0) return d.timeLabel ?? d.time;
  const f = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  return `${f(from)}–${f(to)}`;
}

/**
 * 「临时加一条」该写进 `time_slot` 的时段＝**这个域今天的起止**（轴上那张卡显示的那一段）。
 *
 * 为什么不能留空（2027-01-01 修）：`domainItems` 按**开始时间**把条目归域，没写钟点的条目开始时间算 0，
 * 凡是带 `timeMin` 的域（学习／日日学／课程／晚上的英语／傍晚／睡前）都收不到它——
 * 加完在哪个域里都看不见，页头「今日 x/y」的分母却多了 1。
 *
 * 起点取今天这个域里最早的那条的开始时间；域里没有带钟点的条目就用域自己的 `start`
 * （`DOMAINS` 里每个 plan 域的 `start` 都落在它自己的窗口里——**新加域时保持这一点**）。
 * 所以写出来的时段一定被同一个域收回来。
 * **只写开始时间，不写结束**：归域只看开始时间，够用；写成「域的起–止」的话，
 * 日程周历会把这条横跨整段的临时项和前后的块焊成一个大块，盖住中间的骨架。
 */
export function domainSlot(d: Domain, list: PlanItem[]): string {
  let from = Infinity;
  for (const it of domainItems(d, list)) {
    const v = slotStartMin(it);
    if (v > 0) from = Math.min(from, v);
  }
  if (from === Infinity) from = d.start;
  return `${String(Math.floor(from / 60)).padStart(2, "0")}:${String(from % 60).padStart(2, "0")}`;
}

/**
 * 「今日计划」清空时的反馈（2026-07-28 Rosie 要求）：
 * · 全部做完（未完成栏是空的）→ 放烟花 + 「都处理完了 🎉」
 * · 有标了「未完成」的 → **不放烟花**，给一句鼓励语
 * 语气按她的定位来（不赶进度、重连续性）：不说教、不假嗨、
 * 承认没做完也是一种决定。随机挑一句，免得每天看同一句变得廉价。
 */
const CHEERS: string[] = [
  "这一段收工了。剩下的挪到明天，不算欠账。",
  "没全做完不算输——你把每一条都过了一遍，这就是在管自己的一天。",
  "能诚实地标「未完成」，比假装它不存在强得多。明天接着来。",
  "做了多少算多少。节奏比数量重要，别跟自己较劲。",
  "不求满分，求不断线。今天也算数。",
  "标完了就别回头看了。今天的账结清，明天是新的。",
  "决定「今天不做」也是决定。留着力气给明天。",
  "又往前挪了一点。慢一点的进度也是进度。",
];

export function pickCheer(): string {
  return CHEERS[Math.floor(Math.random() * CHEERS.length)];
}

/** 当前时间落在哪个领域（最后一个 start<=now；早于第一个则第一个） */
/** 从 time_slot 解析**结束**分钟数（"19:55–20:20" → 1220）；解析不出返回 -1 */
export function slotEndMin(item: PlanItem): number {
  const m = (item.time_slot ?? "").match(/[–—-]\s*(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/**
 * 工作域的时段＝**日程里那条同名骨架块**（`frames` 里 title==="工作" 的 plan_item）。
 *
 * ⚠️⚠️ **这是 2026-09-20 定的「跨模块数据一律引用单一来源，别复印」的落实**
 * （她当时原话：「按理说全模块化应该调用一个模块」）。
 * 2026-10-28 翻过一次：她在日程里把下午工作改成 14:00–16:45，而 `DOMAINS` 里还写死着
 * 14:05–17:20 ⇒ 时间轴的工作条横跨了 16:50 的晚餐。我第一反应是**手动把写死的值改成一致**
 * ——那正是「复印」，她立刻指出来了：「我们当时针对这个问题讨论过的，改成全模块化的」。
 * 所以现在改成**从日程读**：她改日程，时间轴自动跟着变，不需要任何人记得同步。
 *
 * ⚠️ 下午可能有**两块**工作（14:00–16:45 和晚餐后的 17:20–17:45）——**只取最早那一块**，
 * 取 min–max 会让工作条又一次横跨晚餐。后面那一小块以独立骨架卡的形式显示，这是对的。
 * ⚠️ `DOMAINS` 里那两行的 `start`/`end`/`timeLabel` 现在只是**兜底**（日程里一条工作块都没有时用）。
 */
export function workWindowFromSchedule(d: Domain, frames: PlanItem[], dayNum: number, date: string): { s: number; e: number } | null {
  if (d.source !== "todo") return null;
  let best: { s: number; e: number } | null = null;
  for (const f of frames) {
    if (f.title !== "工作") continue;
    if (!matchesDay(f, dayNum, date)) continue;
    const a = slotStartMin(f);
    const b = slotEndMin(f);
    if (a <= 0 || b <= a) continue;
    if ((d.key === "work") !== (a < 720)) continue; // work=上午那块，work2=下午
    if (!best || a < best.s) best = { s: a, e: b };
  }
  return best;
}

/** todo 域（工作）的时段——它没有 plan_items，时间写死在 `start`/`end` 两个数字里。
 *  ⚠️ 2026-09-22：`autoDomainKey` 原来只遍历 `domainItems`，工作域永远是空列表，
 *  于是上班时间里「当前」自动跳到上午的英语（离此刻最近的带时段条目）而不是工作。
 *  ⚠️ **不从 timeLabel 解析**——同 domainEndMin，那条路当天翻车过两次。 */
function labelRange(d: Domain): { s: number; e: number } | null {
  return d.end === undefined ? null : { s: d.start, e: d.end };
}

/**
 * 「当前」视图该停在哪个领域。
 *
 * ⚠️⚠️ **2026-09-01 改成两级判断**，原来只有下面的 ② 那一条（取最后一个 `start ≤ now`）。
 * 单锚点隐含一个前提：**一个领域一天只出现一次、且各领域时段互不交错**。
 * 这个前提在晚间重排后不成立了——学习被拆成 19:00–19:45 和 20:25–21:10 两段、
 * 中间夹着运动(19:55–20:20)。只按 start 排的话，20:25 之后 `now` 仍然大于运动的
 * start，于是**整个学习②时段都会错误地停在「运动」上**（50 分钟）。
 *
 * ① 先看**今天的条目时段**有没有正好套住此刻——这才是真实的「我现在该干什么」；
 * ② 套不住（两段之间的空隙、或工作域压根没有 time_slot）再退回原来的锚点规则。
 */
export function autoDomainKey(domains: Domain[], items: PlanItem[], dayNum: number): string {
  const now = nowMinutes();
  const date = todayStr(); // autoDomainKey 只用于今天，单次条目(@日期)按今天匹配
  for (const d of domains) {
    // 工作这类 todo 域用写死的时段判断（见 labelRange）
    const lr = labelRange(d);
    if (lr && now >= lr.s && now < lr.e) return d.key;
    for (const it of domainItems(d, items)) {
      if (!matchesDay(it, dayNum, date)) continue;
      const s = slotStartMin(it);
      const e = slotEndMin(it);
      if (e > s && now >= s && now < e) return d.key;
    }
  }
  /** 没有任何域的时段套住此刻（骨架时间：打扫/护肤/吃饭…）⇒ 挂到**时间上最近**的域
   *  （2026-09-20 Rosie：打扫时不该显示英语，该挂最近的学习）。距离＝now 到该域今天各
   *  条目时段的最短间隔；「接下来要做的」减半权重，平手时偏向 upcoming。 */
  let best: string | null = null;
  let bestDist = Infinity;
  for (const d of domains) {
    const lr2 = labelRange(d); // 工作域同样参与「挂到最近的域」，否则午休时会挂去上午的英语
    if (lr2) {
      const dist2 = lr2.s > now ? (lr2.s - now) * 0.5 : now - lr2.e;
      if (dist2 < bestDist) {
        bestDist = dist2;
        best = d.key;
      }
      continue;
    }
    for (const it of domainItems(d, items)) {
      if (!matchesDay(it, dayNum, date)) continue;
      const s = slotStartMin(it);
      const e = slotEndMin(it);
      if (!(e > s)) continue;
      const dist = s > now ? (s - now) * 0.5 : now - e;
      if (dist < bestDist) {
        bestDist = dist;
        best = d.key;
      }
    }
  }
  if (best) return best;
  // 兜底（今天一个带时段的条目都没有）：老锚点规则
  let key = domains[0]?.key ?? "";
  for (const d of domains) if (d.start <= now) key = d.key;
  return key;
}

// 2026-09-20 Rosie：「框全换成蓝色系，深浅不一就行，彩色太花哨」——领域/线路彩色退役，
// 蓝一族靠深浅区分：学习最深→养生最浅（与日日学环色、日程三档蓝同族）
export const TRACK_STYLE: Record<Track, { bg: string; text: string; dot: string }> = {
  wellness: { bg: "bg-[#F3F8FE]", text: "text-[#185FA5]", dot: "bg-[#A6CBF1]" },
  sport:    { bg: "bg-[#EFF6FD]", text: "text-[#0C447C]", dot: "bg-[#6FA7E4]" },
  english:  { bg: "bg-[#EFF6FD]", text: "text-[#0C447C]", dot: "bg-[#5E9AE0]" },
  cert:     { bg: "bg-[#F0F6FD]", text: "text-[#185FA5]", dot: "bg-[#85B7EB]" },
  ai:       { bg: "bg-[#E6F1FB]", text: "text-[#042C53]", dot: "bg-[#2E7CD6]" },
  reading:  { bg: "bg-[#F0F6FD]", text: "text-[#185FA5]", dot: "bg-[#85B7EB]" },
  // frame＝作息骨架：listItems 已滤掉、时间轴根本渲染不到它，这行只为满足 Record<Track,…> 的类型
  frame:    { bg: "bg-gray-50",    text: "text-gray-500",    dot: "bg-gray-400" },
};

export const DAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

/**
 * 把 `days` 翻译成「这次写的说明会影响哪些天」的人话，给备注框的占位用。
 *
 * ⚠️ 2026-09-22 她确认过的预期：日程里新增时选「仅今天」就只属于那天、选「每周这一天」
 * 就每周重复，而备注（detail）挂在条目上 ⇒ **每周那天都看得到同一段备注**。
 * 占位文案当场把范围说出来，她写之前就知道这一笔会落到哪些天，不用去猜。
 * 返回 "once"＝只此一天（`@日期` 那种单次条目）；否则返回「每天」/「每周二」/「周二、周四」。
 */
export function detailScopeHint(item: PlanItem): string {
  const pat = (item.days ?? "").split("!")[0].trim();
  if (pat.startsWith("@")) return "once";
  if (pat === "*") return "每天";
  const nums = pat
    .split(/[,，]/)
    .map((s) => Number(s.trim()))
    .filter((n) => n >= 1 && n <= 7);
  if (nums.length === 0) return "once";
  if (nums.length === 1) return `每周${DAY_NAMES[nums[0]].slice(1)}`;
  return nums.map((n) => DAY_NAMES[n]).join("、");
}
