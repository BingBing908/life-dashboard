import { createEntry, deleteEntry, listEntries, updateEntry, type Entry } from "../study-log/data";
import { getDb } from "@/lib/db";
import { mondayOf, todayStr } from "@/lib/dates";

/**
 * 项目台账（2026-12-30）：AI 项目每落地一块，把「问题 / 前后的数字 / 每个决定的理由 /
 * 哪部分是自己写的」留下来。一年后要讲这些项目时直接从这里拼，不用回忆。
 *
 * ⚠️ 数据存 `study_entries`（board='project'），同书架的做法，零改库。标题＝title，阶段＝status，
 * 其余在 meta。**entry_date 刻意留空**：带了日期就会被算进日日学「今天该看几条」。
 */
export type Stage = "idea" | "doing" | "live" | "stopped";
export const STAGES: { key: Stage; name: string }[] = [
  { key: "idea", name: "想法" },
  { key: "doing", name: "在做" },
  { key: "live", name: "已上线" },
  { key: "stopped", name: "停了" },
];

export interface Decision {
  id: string;
  /** 决定了什么 */
  what: string;
  /** 为什么这么定 */
  why: string;
  /** 放弃了什么、代价是什么 */
  cost: string;
}

export interface LogItem {
  id: string;
  on: string;
  text: string;
}

export interface ProjectMeta {
  problem: string;
  before: string;
  after: string;
  how: string;
  /** 哪部分是自己亲手写的 */
  mine: string;
  decisions: Decision[];
  logs: LogItem[];
  /** 不开 AI 能不能讲清 / 能不能改动。她自己勾 */
  canExplain: boolean;
  canChange: boolean;
  /** 最后一次动它是哪天（总览判断「她来过」要用） */
  touchedOn: string;
}

export interface Project {
  id: string;
  title: string;
  stage: Stage;
  m: ProjectMeta;
}

const EMPTY: ProjectMeta = {
  problem: "", before: "", after: "", how: "", mine: "",
  decisions: [], logs: [], canExplain: false, canChange: false, touchedOn: "",
};

/** meta 里该是字符串的字段：数字转成字（否则下一次保存会把它写成空的），其余不是字符串的（null、缺了）当空串 */
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/**
 * ⚠️ 读 meta 只走这里，而且**每个字段都在这里摆正**（2027-01-01）：云端谁都能写，
 * 某个字段被写成 null 之后，下面那些 `.trim()`（missingParts／storyText／latestLog）会直接崩掉整页。
 * `...m` 留着是为了不认识的 key 原样带回去，别在 editProject 存回时弄丢。
 */
function parse(raw: string | null): ProjectMeta {
  try {
    const m: Partial<ProjectMeta> | null = raw ? (JSON.parse(raw) as Partial<ProjectMeta> | null) : {};
    if (!m || typeof m !== "object" || Array.isArray(m)) return { ...EMPTY };
    const decisions = (Array.isArray(m.decisions) ? m.decisions : []) as (Partial<Decision> | null)[];
    const logs = (Array.isArray(m.logs) ? m.logs : []) as (Partial<LogItem> | null)[];
    return {
      ...EMPTY,
      ...m,
      problem: str(m.problem),
      before: str(m.before),
      after: str(m.after),
      how: str(m.how),
      mine: str(m.mine),
      touchedOn: str(m.touchedOn),
      canExplain: !!m.canExplain,
      canChange: !!m.canChange,
      // id 缺了就按位置补一个：它是列表的 key，也是「改的是哪一条」的依据，不能是空的
      decisions: decisions
        .filter((d): d is Partial<Decision> => !!d && typeof d === "object")
        .map((d, i) => ({ ...d, id: str(d.id) || `d${i}`, what: str(d.what), why: str(d.why), cost: str(d.cost) })),
      logs: logs
        .filter((l): l is Partial<LogItem> => !!l && typeof l === "object")
        .map((l, i) => ({ ...l, id: str(l.id) || `l${i}`, on: str(l.on), text: str(l.text) })),
    };
  } catch {
    return { ...EMPTY };
  }
}

export function toProject(e: Entry): Project {
  const stage = STAGES.some((s) => s.key === e.status) ? (e.status as Stage) : "doing";
  return { id: e.id, title: e.title ?? "", stage, m: parse(e.meta) };
}

const STAGE_ORDER: Stage[] = ["doing", "live", "idea", "stopped"];

export async function listProjects(): Promise<Project[]> {
  const list = (await listEntries("project")).map(toProject);
  return list.sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage));
}

export async function createProject(title: string): Promise<Project> {
  const e = await createEntry({
    board: "project",
    title,
    status: "doing",
    meta: JSON.stringify({ ...EMPTY, touchedOn: todayStr() }),
  });
  return toProject(e);
}

export const removeProject = deleteEntry;

/**
 * 改一个项目。⚠️ 所有写入排成一队、每次都从库里重读再合并：
 * 几个输入框各自自动保存，同时落库会互相盖掉（后写的那份 meta 里没有前一份的改动）。
 */
let chain: Promise<unknown> = Promise.resolve();
export function editProject(id: string, fn: (m: ProjectMeta) => Partial<ProjectMeta>): Promise<ProjectMeta> {
  const job = chain.then(async () => {
    const db = await getDb();
    const rows = await db.select<{ meta: string | null }[]>("SELECT meta FROM study_entries WHERE id = $1", [id]);
    const cur = parse(rows[0]?.meta ?? null);
    const next: ProjectMeta = { ...cur, ...fn(cur), touchedOn: todayStr() };
    await updateEntry(id, { meta: JSON.stringify(next) });
    return next;
  });
  chain = job.catch(() => undefined);
  return job;
}

export async function setTitle(id: string, title: string): Promise<void> {
  await updateEntry(id, { title });
}
export async function setStage(id: string, stage: Stage): Promise<void> {
  await updateEntry(id, { status: stage });
}

/** 某个项目最近一条日志（空的不算） */
export function latestLog(p: Project): LogItem | null {
  return p.m.logs.filter((l) => l.text.trim()).sort((a, b) => b.on.localeCompare(a.on))[0] ?? null;
}

/** 这周写过日志没有（任何一个项目写了就算） */
export function loggedThisWeek(list: Project[], today = todayStr()): boolean {
  const mon = mondayOf(today);
  return list.some((p) => p.m.logs.some((l) => l.on >= mon && l.text.trim()));
}

/** 讲故事还缺哪几样 */
export function missingParts(p: Project): string[] {
  const out: string[] = [];
  if (!p.m.problem.trim()) out.push("解决什么问题");
  if (!p.m.how.trim()) out.push("怎么做的");
  if (!p.m.before.trim() || !p.m.after.trim()) out.push("落地前后的数字");
  if (!p.m.decisions.some((d) => d.what.trim() && d.why.trim())) out.push("至少一个决定和理由");
  if (!p.m.mine.trim()) out.push("自己写的那部分");
  return out;
}

/** 把填过的东西拼成一段能直接复制走的文字。没填的整段不出，不留空标题 */
export function storyText(p: Project): string {
  const m = p.m;
  const parts: string[] = [`【${p.title}】（${STAGES.find((s) => s.key === p.stage)?.name ?? ""}）`];
  const add = (h: string, v: string) => v.trim() && parts.push(`${h}\n${v.trim()}`);
  add("问题", m.problem);
  add("做法", m.how);
  if (m.before.trim() || m.after.trim())
    parts.push(`结果\n落地前：${m.before.trim() || "（没填）"}\n落地后：${m.after.trim() || "（没填）"}`);
  const ds = m.decisions.filter((d) => d.what.trim());
  if (ds.length)
    parts.push(
      `关键决定\n${ds
        .map((d, i) => {
          const why = d.why.trim() ? `\n   理由：${d.why.trim()}` : "";
          const cost = d.cost.trim() ? `\n   代价：${d.cost.trim()}` : "";
          return `${i + 1}. ${d.what.trim()}${why}${cost}`;
        })
        .join("\n")}`,
    );
  add("我亲手写的部分", m.mine);
  return parts.join("\n\n");
}
