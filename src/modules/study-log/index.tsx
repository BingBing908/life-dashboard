import { useCallback, useEffect, useRef, useState } from "react";
// Film / Library / Star / Trash2 已随书影搬去 modules/bookshelf，这里不再需要
import {
  ArrowLeft,
  BookOpen,
  Brain,
  ChevronDown,
  ChevronRight,
  Globe,
  Landmark,
  Layers,
  Lightbulb,
  LineChart,
  Network,
  PenLine,
  Plus,
  RotateCcw,
  Sparkles,
  SquareTerminal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Collapse } from "@/components/Collapse";
import { cn } from "@/lib/utils";
import { CARD, PAGE, READ_BODY, READ_TITLE, SUBCARD, TWO_COL } from "@/lib/ui";
import { addDays, formatDateCn, todayStr } from "@/lib/dates";
import { useSubPath } from "@/lib/hashRoute";
import type { AppModule } from "../types";
import {
  createEntry,
  listAllEntries,
  updateEntry,
  type Board,
  type Entry,
} from "./data";
import { ReviewQuiz } from "./ReviewQuiz";
import { WordReview } from "./WordReview";
import { ReviewTrack } from "./ReviewTrack";
import { listAnswers, plainMaxim, redoPatch, type Answer } from "./answers";
import { dueWords, wordPassPatch, type WordCard } from "./wordReview";
import { NceBoard } from "./nce/NceBoard";
import { NCE_KIND } from "./nce/unit";
import { CORE_BOARDS, getActiveBoards, inUse, setBoardActive } from "./boards";
import { CodeBoard } from "./code/CodeBoard";
import {
  REVIEW_DAILY_CAP,
  REVIEW_GAPS,
  hintLabel,
  isShortRound,
  overdueDays,
  passPatch,
  recallCard,
  reviewHint,
  reviewKindOf,
  reviewQueue,
  reviewStage,
  reviewTarget,
  upcomingByDate,
} from "./review";

type Palette = { bg: string; text: string; sub: string; accent: string };
type BoardCfg = {
  key: Board;
  name: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  kinds?: string[];
  hint: string;
  c: Palette;
};

// 复习不进 BOARDS（不占大磁贴），单独一个小按钮进入
const REVIEW_CFG: BoardCfg = { key: "review", name: "复习", icon: RotateCcw, hint: "每默过一次，下次隔 1/2/4/8/15 天再来；默到全对才算过、这条就从列表里消失", c: { bg: "#FCEBEB", text: "#791F1F", sub: "#A32D2D", accent: "#E24B4A" } };

/**
 * 板块配色（2026-09-19 整站定稿**白底＋深浅蓝**，Rosie 看过青绿版后改的方向）：
 * 不再一板块一个彩虹色——主线（AI/PM）用深一阶的蓝、其余用浅一阶，
 * 层次靠深浅不靠色相。金融暂停中，配色同其他次线（用 opacity 区分状态，不用颜色）。
 */
const BLUE_MAIN = { bg: "#E6F1FB", text: "#042C53", sub: "#185FA5", accent: "#378ADD" };
const BLUE_SOFT = { bg: "#F0F6FD", text: "#0C447C", sub: "#4A80B0", accent: "#85B7EB" };

/** 2026-09-21 七大板块定稿（她拿 Copilot 对话来的重构，目标＝AI PM / AI FDE 双线转岗）：
 *  英语 AI 化（AI词汇1+短文≤5句+地道表达3，看懂国外 AI 文档）；语文保留成语谚语诗+练笔，
 *  加名句赏析（她的原话「腹有诗书气自华」，兴趣线别动）；历史＝人物+事件+**决策启示**
 *  （商鞅变法学推动改革，不背年表）；金融升级「商业金融」（ARR/LTV/SaaS/CAC 商业认知，
 *  K线基金降级存量）；AI＝术语2+新闻5（每条带 PM 视角/FDE 视角）+趋势；
 *  PM＝概念+产品拆解+PRD练习+面试题；**新增 FDE**＝技术知识点+架构图+实战案例+面试题
 *  （最好与当天 PM 拆同一产品，对照双方视角）。kinds 只喂「加一条」下拉框，渲染不看它。 */
const BOARDS: BoardCfg[] = [
  { key: "code", name: "代码", icon: SquareTerminal, hint: "每天自己写一小段 Python", c: { ...BLUE_MAIN } },
  { key: "english", name: "英语", icon: BookOpen, kinds: ["AI词汇", "精读文章", "地道表达", "背诵", "谚语", "新概念练习", NCE_KIND], hint: "新概念第一册，一组两课，按顺序往前走", c: { ...BLUE_SOFT } },
  { key: "chinese", name: "语文", icon: PenLine, kinds: ["成语", "谚语", "古诗", "练笔", "名句赏析", "认字测试"], hint: "成语谚语诗 · 练笔 · 名句", c: { ...BLUE_SOFT } },
  { key: "ai", name: "AI", icon: Sparkles, kinds: ["新闻", "速览", "术语卡", "趋势汇总"], hint: "术语×2 + 新闻×5（PM/FDE 视角）+ 趋势", c: { ...BLUE_MAIN } },
  { key: "history", name: "历史", icon: Landmark, kinds: ["时间线", "事件/人物", "决策启示"], hint: "人物 + 事件 + 决策启示", c: { ...BLUE_SOFT } },
  { key: "finance", name: "商业金融", icon: LineChart, kinds: ["商业概念", "金融术语", "企业案例", "K线基础", "基金知识", "我的复盘"], hint: "ARR/LTV/SaaS · 商业思维", c: { ...BLUE_SOFT } },
  { key: "pm", name: "产品经理", icon: Layers, kinds: ["PM概念", "产品拆解", "PRD练习", "面试题", "项目翻译", "练习"], hint: "概念 + 拆解 + PRD + 面试题", c: { ...BLUE_MAIN } },
  { key: "fde", name: "AI FDE", icon: Network, kinds: ["技术知识点", "架构图", "实战案例", "面试题"], hint: "技术 + 架构 + 实战 + 面试题", c: { ...BLUE_MAIN } },
  // 2026-09-21 二排素养线补齐（她要 2×5 十板块）：每天各一个概念，轻量、点名更新
  { key: "psych", name: "心理学", icon: Brain, kinds: ["心理学概念", "案例"], hint: "懂用户 · 懂组织", c: { ...BLUE_SOFT } },
  { key: "philo", name: "哲学逻辑", icon: Lightbulb, kinds: ["思维工具", "哲学概念", "逻辑概念"], hint: "会提问 · 会判断", c: { ...BLUE_SOFT } },
  { key: "misc", name: "通识认知", icon: Globe, kinds: ["通识概念"], hint: "今日杂学 · 杂而不散", c: { ...BLUE_SOFT } },
];

/**
 * 首页分两行（2026-09-01 Rosie 指定）：**第一行 AI + 产品经理（大框）、第二行 英语/语文/历史/金融（小框）**。
 *
 * ⚠️ 这不是纯排版，是**优先级的物化**：9/01 重定向之后 AI 和 PM 是冲 3 月面试的两条主线、每天更新；
 * 英语按她报的新概念课号出题、语文/历史等她点名才更新、金融已暂停——**更新频率差了一个量级，
 * 框就不该一样大**。改优先级就改这两个数组，别去动网格。
 *
 * ⚠️ 书籍/电影**已于同日拆去独立模块 `bookshelf`**（Rosie：「本来就不贴题」，我同意）：
 * 它们是**长期收藏**（自己录入、不进复习、不出作业、没有每日节奏），跟日日学的**每日喂养**
 * 生命周期完全不同。**数据没搬**（仍在 `study_entries`，board='book'/'movie'，
 * 新模块复用 `study-log/data.ts`），拆的只是入口和 UI ⇒ 零迁移。
 */
/** 2026-09-21 十板块 2×5 定稿（她的强迫症要求两排正好各五个）：
 *  第一排＝职业能力：英语 / AI / AI PM / AI FDE / 商业金融（解决饭碗）；
 *  第二排＝综合素养：语文 / 历史 / 心理学 / 哲学逻辑 / 通识认知（解决成长上限）。
 *  首页顺序＝这个数组的顺序，别再拆 MAIN/SUB。 */
/** 2026-12-30：主板块收成 代码／英语／AI 三个（`CORE_BOARDS`），其余的折叠在「先收起来的板块」里，
 *  她点「恢复」就回到首页（见 boards.ts）。这个数组仍是全部板块的先后顺序。 */
const HOME_ORDER: Board[] = ["code", "english", "ai", "pm", "fde", "finance", "chinese", "history", "psych", "philo", "misc"];
const HOME_BOARDS = HOME_ORDER.map((k) => BOARDS.find((b) => b.key === k)!).filter(Boolean);

function withMeta(e: Entry, patch: Record<string, unknown>): string {
  let m: Record<string, unknown> = {};
  try {
    m = e.meta ? JSON.parse(e.meta) : {};
  } catch {
    m = {};
  }
  return JSON.stringify({ ...m, ...patch });
}

/** 需要默写的内容（古诗 / 英语精读 / 英语谚语）＝默写过才算看完 */
function needsDictation(e: Entry): boolean {
  return e.kind === "古诗" || e.kind === "精读文章" || (e.board === "english" && e.kind === "谚语");
}
/** 交了作业的（Claude 批改后写进 meta.homework）＝提交即完成，不用手动标 */
function hasHomework(m: Record<string, unknown>): boolean {
  return typeof m.homework === "string" && (m.homework as string).trim().length > 0;
}

/** 带练习题、要靠「批改」判完成的内容：**任何显式声明了练习题的条目**（`meta.exercise === true`）
 *  ＋语文练笔（它的 body 就是题，硬编码兜底）。
 *
 *  ⚠️⚠️ **2026-07-30 去掉了 PM 的 board/kind 硬编码**（原来是
 *  `e.board === "pm" && kind in (PM概念|产品拆解|练习)`）。起因是 Rosie 说「日日学任务太繁重，
 *  学完就没时间工作」，量出来每天有三四道**要动手写**的作业（练笔＋PM概念＋PM拆解＋偶尔 AI 题），
 *  而输出比阅读慢得多。她定的新节奏是**每天最多一道作业**（一三五 PM／二四练笔，见 CLAUDE.md 喂养段）。
 *  但只改喂养规则做不到：PM 内容她要天天看，而硬编码让**任何** PM 条目不管出没出题都顶着
 *  「交作业后算完成」、没法手动标已读——内容和作业被焊死在一起了。
 *  所以统一到**显式标记**上：出题就写 `exercise: true`，没出题的 PM 条目回到普通的「标看完」。
 *  这也正是本文件 2026-07-30 立 `meta.exercise` 时定的原则——**判据要显式，别拿 board/kind 猜**。
 *  ⚠️ 迁移已做完：云端 10 条老 PM 条目（`pm-20260721-c1` … `pm-20260729-teardown`）都补上了
 *  `exercise: true`，所以行为零回退。**其中 3 条没有 `meta.done`**
 *  （`pm-20260728-teardown`／`pm-20260729-concept`／`pm-20260729-teardown`），
 *  要是漏了这步补标记，它们会直接掉回「未读」——以后再动这个判据前先跑一遍这个审计。
 *
 *  ⚠️ 批改要跟题目一一对应、**不再单开练习条目**：批改写进该题条目自己的 `meta.homework`
 *  （2026-07-29 Rosie 要求），原来那三条打包的「练习批改 ①②③」已拆散挂回各自题目并软删。
 *
 *  ⚠️⚠️ **`meta.exercise` 这条是给「偶尔带一道题」的条目用的**（2026-07-30 Rosie：
 *  「我不要求每一条新闻都向我提出练习题，但我希望提出了练习题的新闻条目不被允许直接标已读，
 *  要我给你提交了作业才算已读」）。典型是 AI 新闻/术语卡末尾顺手接一道题
 *  （如「这也是你前两天学的北极星指标的现成练习题——你会给 XBOW 定哪个北极星？」）。
 *  **注入侧的规矩：出了题就在 meta 里写 `exercise: true`，没出题就别写。** 见 CLAUDE.md 喂养段。
 *  ⚠️ **绝不能改成「检测正文里有没有问号」**：①「对 AI PM 的意义」那段里的反思式设问
 *  （「哪一步在逼用户先打字描述？」）满篇都是，会把大量普通新闻误判成待交作业；
 *  ②这是拿自由文本猜意图，跟「别去解析进度笔记」是同一类错误。审计时实测过：
 *  按问号扫，33 条 AI 条目里有 2 条是这种误报。 */
function gradedByHomework(e: Entry, m: Record<string, unknown>): boolean {
  if (m.exercise === true) return true;
  // 练笔的 body 就是那道题，不存在「没出题的练笔」，所以留硬编码兜底、不依赖注入侧记得写标记
  return e.kind === "练笔";
}
/** 默写完成度：**文章和单词本各记各的**（2026-07-30 Rosie：「我默写完单词给文章也标成已默写了，
 *  改一下，把单词本和文章独立开，仅仅前端显示是叠加在一起的」）。
 *  ⚠️ 原来是 `art.length>=1 || word.length>=1`——默完任一边整条就算看完，于是她默了单词、文章一个字
 *  没写，头部照样顶着绿色「✓ 已默写」（`eng-20260720-1` 就是这个状态）。
 *  ⚠️⚠️ **但也不能简单换成 `&&`**：`needsDictation` 还覆盖**古诗**和**英语谚语**，这两类没有单词本
 *  （走 `EntryDoc` 的 `ArticleDictation`，只写 `artAtt`），一律要求 `wordAtt` 会让它们**永远无法完成**；
 *  没配生词的精读文章同理。所以「要不要看单词那一边」由**有没有单词本**决定，不由 kind 决定。
 *  ⚠️ 这是这条规则的**唯一实现**，`ReadingCard` 的两个独立徽标也读它，别在组件里重算一份。 */
function dictState(m: Record<string, unknown>) {
  const hasWordBook = ((m.words as unknown[]) ?? []).length > 0;
  const artOk = ((m.artAtt as unknown[]) ?? []).length >= 1;
  const wordOk = ((m.wordAtt as unknown[]) ?? []).length >= 1;
  return { hasWordBook, artOk, wordOk, allOk: artOk && (!hasWordBook || wordOk) };
}

/** 是否「今天看完」：要默写的＝该默的两边都默过≥1遍；练笔＝交了作业（有 meta.homework）；其余＝手动标 meta.done */
export function entryDone(e: Entry): boolean {
  let m: Record<string, unknown> = {};
  try {
    m = e.meta ? JSON.parse(e.meta) : {};
  } catch {
    m = {};
  }
  if (needsDictation(e)) return dictState(m).allOk;
  if (gradedByHomework(e, m)) return hasHomework(m);
  return !!m.done;
}

/**
 * 「今日」这一格要回答两个**不同**的问题，所以返回两组数、**不要再合成一个分数**：
 *
 * · `done/total`＝**今天更新的内容**（`entry_date === 今天`）学完了多少 ⇒ 显示「今日 1/1」；
 * · `backfilled`＝**旧内容今天才补完的**条数（`doneOn === 今天` 且不是今天的内容）⇒ 显示「补旧 3」。
 *
 * ⚠️⚠️ **2026-10-19 返工，别再合并回去**：原先把两者并进一个分数（分母＝今天的 ∪ 补完的），
 * 数字其实是准的，但她一眼就看出不对——那天我只注入了英语 1 条，首页却显示
 * 「英语 今日 3/3、语文 3/3、商金 3/3…」（因为她当天在 app 里补标了 14 条旧内容）。
 * 她的原话：「这个今天的参考依据是不是不对，实际上今天应该只更新了英语 1/1」。
 * **根因不是算错，是一个标签扛了两个含义**：9/22 她要的是「昨天没学完今天补上要算今天的功劳」，
 * 而她平时看这一格是想知道「今天有什么新内容、学完没」。两个需求都真实，所以拆成两个数各自显示，
 * 谁也不污染谁。
 * ⚠️ 2026-09-22 之前完成的老条目没有 `doneOn`，它们只会算进自己那天的 `done/total`、
 * 不会进任何一天的 `backfilled`（没有日期就无从归属，宁可不算也别乱算）。
 * ⚠️ 两处统计（首页格子 BoardTile、板块页头部）**必须共用这一个函数**——
 * 同一套口径写两遍就会走偏，这个项目里已经栽过好几次（domainItems、todaysWorkTodos 都是）。
 */
function todayProgress(list: Entry[], today: string): { done: number; total: number; backfilled: number } {
  let done = 0;
  let total = 0;
  let backfilled = 0;
  for (const e of list) {
    const m = parseMetaObj(e);
    const on = typeof m.doneOn === "string" ? (m.doneOn as string) : null;
    const fin = entryDone(e);
    if (e.entry_date === today) {
      // 今天更新的内容：不管哪天标完的都算进今日的分母
      total++;
      if (fin) done++;
    } else if (fin && on === today) {
      // 旧内容今天才补完的 ⇒ 单独计数，不混进「今日 X/Y」
      backfilled++;
    }
  }
  return { done, total, backfilled };
}

/**
 * 今天在日日学里的动作摘要，给**时间轴的「日日学」块**当详细内容用
 * （2026-09-22 Rosie：「自动填充到时间轴的日日学的详细内容里」；
 * 她的例子＝周一语文更新四项、当天只完成一项，周二补完后要在周二看到「921 语文 4/4」）。
 *
 * 每行＝一个「内容日期 × 板块」分组：只要今天在这一组里标完过东西，就报**这一组现在的完成度**。
 * 所以昨天欠的补完了显示「09/21 语文 4/4」，今天的新内容做了显示「今天 AI 3/8」。
 * ⚠️ 报的是该组的总完成度、不是「今天标完几条」——她要看的是"补到什么程度了"，不是今天的手速。
 * ⚠️ 判定完成一律走 `entryDone`（默写/交作业/手动标看完三种口径都在里面），
 * **别在时间轴那边另写一套**——跨模块一律引用不复印，这个项目栽过。
 */
export function todayStudySummary(entries: Entry[], today: string): string[] {
  const real = entries.filter((e) => e.kind !== "note");
  const touched = new Set<string>(); // `${entry_date}|${board}`：今天在这组里标完过东西
  for (const e of real) {
    if (!entryDone(e)) continue;
    const m = parseMetaObj(e);
    const on = typeof m.doneOn === "string" ? (m.doneOn as string) : e.entry_date;
    if (on === today) touched.add(`${e.entry_date}|${e.board}`);
  }
  const rows = [...touched].map((key) => {
    const [date, board] = key.split("|");
    const group = real.filter((e) => e.entry_date === date && e.board === board);
    return { date, board, done: group.filter(entryDone).length, total: group.length };
  });
  const order = (b: string) => {
    const i = (HOME_ORDER as string[]).indexOf(b);
    return i < 0 ? 99 : i;
  };
  rows.sort((a, b) => (a.date === b.date ? order(a.board) - order(b.board) : a.date < b.date ? -1 : 1));
  return rows.map((r) => {
    const name = BOARDS.find((x) => x.key === r.board)?.name ?? r.board;
    const when = r.date === today ? "今天" : r.date.slice(5).replace("-", "/");
    return `${when} ${name} ${r.done}/${r.total}`;
  });
}

// ---------- 顶层组件（含输入的都在顶层，避免重渲染失焦）----------

/** 进度圆环（C4 方案的核心件）。p ∈ [0,1]；分母为 0 时画空环。
 *  hideText＝不画中间数字（首页格子把图标叠在环心，数字在环下面那行——2026-09-20 Rosie 定的样式）。
 *  invert＝**反向环**（2026-09-21 Rosie 四调定稿：「完成的越少就越蓝，完成的越多就越浅，按完成比率走」）：
 *  彩弧画的是**没完成**的那部分（深蓝），完成的部分是近白淡底——蓝的面积＝欠的比例，
 *  半没做＝半圈深蓝扎眼、全做完＝整圈近白隐形。之前的正向环坏在弧长=完成度，
 *  完成 94% 的板块反而满圈是色、看起来最蓝。 */
function ProgressRing({ done, total, accent, hideText, invert }: { done: number; total: number; accent: string; hideText?: boolean; invert?: boolean }) {
  const R = 30;
  const C = 2 * Math.PI * R;
  const p = total > 0 ? done / total : 0;
  const frac = invert ? 1 - p : p; // 彩弧占比：正向=完成，反向=欠账
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`完成 ${done}/${total}`}>
      <circle cx="38" cy="38" r={R} fill="none" stroke="#E3EEF9" strokeWidth="8" />
      {frac > 0.001 && (
        <circle
          cx="38" cy="38" r={R} fill="none" stroke={accent} strokeWidth="8"
          strokeDasharray={`${C * frac} ${C}`} strokeLinecap="round" transform="rotate(-90 38 38)"
        />
      )}
      {!hideText && (
        <text x="38" y="43" textAnchor="middle" fontSize="15" fontWeight="500" fill="#042C53">
          {total > 0 ? `${done}/${total}` : "—"}
        </text>
      )}
    </svg>
  );
}

/**
 * 一个板块的正方形格（2026-09-18 换成 C4 圆环进度格，Rosie 挑的方案，
 * 并要求**正方形**——「扁扁的占主界面很小」）。
 * · 今天有内容的板块 ⇒ 中间画进度圆环（今日看完 N/M）；
 * · 今天没内容的 ⇒ 大圆图标 + 一句 hint。⚠️ 这条是 C4 的已知坑：语文/历史不是
 *   每天更新，画空环会看起来像「没做」，所以**没内容就不画环**，换图标。
 */
function BoardTile({
  b,
  entries,
  today,
  onOpen,
}: {
  b: BoardCfg;
  entries: Entry[];
  today: string;
  onOpen: (b: Board) => void;
}) {
  const real = entries.filter((e) => e.board === b.key && e.kind !== "note");
  const doneAll = real.filter(entryDone).length;
  // 今日进度按「哪天标完的」算（含昨天欠账今天补完的），口径见 todayProgress
  const tp = todayProgress(real, today);
  // 目前没有暂停中的板块（金融 2026-09-20 恢复）；以后要停哪个就把 key 填进来，灰环+⏸ 机制现成
  const paused = (["--none--"] as string[]).includes(b.key);
  // 2026-09-21 四调定稿（她点名「别按数量，按完成比率走」，欠账数分档已废）：
  // 反向环——彩弧=欠的比例、固定深蓝，蓝的面积直接等于落后程度，不再需要色阶分档。
  const ringAccent = paused ? "#D6D3CA" : "#2E7CD6";
  return (
    // 2026-09-20 Rosie 定稿：图标套在累计进度环里，下一行给「12/13」这种总体字样（+今日）
    <button
      onClick={() => onOpen(b.key)}
      className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-3xl bg-card p-3 text-center transition-transform hover:scale-[1.02]"
    >
      <span className="relative">
        <ProgressRing done={doneAll} total={real.length} accent={ringAccent} hideText invert />
        <span className="absolute inset-0 flex items-center justify-center" style={{ color: paused ? "#A6A49D" : b.c.sub }}>
          <b.icon className="size-7" />
        </span>
      </span>
      <div className="text-base font-medium" style={{ color: paused ? "#8A8984" : b.c.text }}>
        {b.name}
        {paused && <span className="ml-1 text-xs">⏸</span>}
      </div>
      <div className="text-xs leading-snug tabular-nums" style={{ color: paused ? "#A6A49D" : b.c.sub }}>
        {paused ? "暂停中 · " : ""}{b.key === "code" ? "已过" : "已看"} {doneAll}/{real.length}
        {tp.total > 0 && ` · 今日 ${tp.done}/${tp.total}`}
        {tp.backfilled > 0 && ` · 补旧 ${tp.backfilled}`}
      </div>
    </button>
  );
}

/**
 * 主界面（C4 圆环进度格）：六个**正方形**格，3 列 × 2 行。
 * 顺序＝主线在前（AI、产品经理），再英语/语文/历史/金融。
 * 正方形靠 `aspect-square`，格子随宽度自适应放大——她点名要它们占满主界面。
 */
function Landing({
  entries,
  active,
  onOpen,
  onToggle,
}: {
  entries: Entry[];
  active: Set<Board>;
  onOpen: (b: Board) => void;
  onToggle: (b: Board, on: boolean) => void;
}) {
  const today = todayStr();
  const on = HOME_BOARDS.filter((b) => active.has(b.key));
  const off = HOME_BOARDS.filter((b) => !active.has(b.key));
  return (
    <div className="space-y-6">
      {/* 一行 4~5 个（2026-09-20 Rosie：三个太大） */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {on.map((b) => (
          <BoardTile key={b.key} b={b} entries={entries} today={today} onOpen={onOpen} />
        ))}
      </div>
      <Collapse title="先收起来的板块" count={off.length} hint="内容都在，也不再排它们的复习">
        <ul className="divide-y rounded-xl border bg-card">
          {HOME_BOARDS.filter((b) => !CORE_BOARDS.includes(b.key)).map((b) => {
            const isOn = active.has(b.key);
            return (
              <li key={b.key} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                <button onClick={() => onOpen(b.key)} className="min-w-[7rem] flex-1 text-left hover:text-primary">
                  {b.name}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {entries.filter((e) => e.board === b.key && e.kind !== "note").length} 条
                  </span>
                </button>
                <Button size="sm" variant="outline" onClick={() => onToggle(b.key, !isOn)}>
                  {isOn ? "收起" : "恢复到首页"}
                </Button>
              </li>
            );
          })}
        </ul>
      </Collapse>
    </div>
  );
}

/** 通用板块（英语/语文/AI/历史）：当天展开，历史按日期折叠 */
/** 按日期分组的折叠看板（日日学各板块共用）：今天/最新那天默认展开，每条用 renderItem 渲染 */
function DateGroupedBoard({
  entries,
  cfg,
  renderItem,
  emptyText,
}: {
  entries: Entry[];
  cfg: BoardCfg;
  renderItem: (e: Entry) => React.ReactNode;
  emptyText?: string;
}) {
  const today = todayStr();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const byDate = new Map<string, Entry[]>();
  for (const e of entries) {
    const d = e.entry_date || "未标日期";
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(e);
  }
  const dates = [...byDate.keys()].sort((a, b) => (a < b ? 1 : -1));
  const primary = dates.includes(today) ? today : dates[0];
  if (dates.length === 0) {
    return emptyText ? <p className="py-10 text-sm text-muted-foreground">{emptyText}</p> : null;
  }
  return (
    <div className="space-y-3">
      {dates.map((d) => {
        const isToday = d === today;
        const isOpen = open[d] ?? d === primary;
        const items = byDate.get(d)!;
        return (
          <section key={d} className="rounded-xl border bg-card">
            <button
              onClick={() => setOpen((o) => ({ ...o, [d]: !isOpen }))}
              className="flex w-full items-center gap-2 px-4 py-3 text-left"
            >
              {isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
              <span className="text-sm font-medium" style={{ color: isToday ? cfg.c.sub : undefined }}>
                {isToday ? "今天" : d}
              </span>
              <span className="text-xs text-muted-foreground">
                {items.map((i) => i.kind).filter(Boolean).join(" · ")}
              </span>
              {isToday && (
                <span className="ml-auto rounded-full px-2 py-0.5 text-xs" style={{ background: cfg.c.bg, color: cfg.c.text }}>
                  今日
                </span>
              )}
            </button>
            {isOpen && <div className="space-y-2 px-4 pb-4">{items.map(renderItem)}</div>}
          </section>
        );
      })}
    </div>
  );
}

/** 通用学习板块（AI/历史/金融/PM/语文）：加一条 + 按日期折叠（DateGroupedBoard） */
function LearningBoard({
  cfg,
  entries,
  onAdd,
  onPatch,
}: {
  cfg: BoardCfg;
  entries: Entry[];
  onAdd: (kind: string, title: string, body: string) => void;
  onPatch: (id: string, patch: Record<string, unknown>) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">平时内容我帮你更新；也可以自己加一条</p>
        <Button size="sm" variant="outline" onClick={() => setAdding((v) => !v)}>
          <Plus className="size-4" /> 加一条
        </Button>
      </div>
      {adding && <AddEntryForm kinds={cfg.kinds!} onAdd={(k, t, b) => { onAdd(k, t, b); setAdding(false); }} />}
      <DateGroupedBoard
        entries={entries}
        cfg={cfg}
        emptyText={adding ? undefined : `还没有内容。晚上发我「${cfg.name}学完了，换新的」，我更新进来；你打开就能看到。`}
        renderItem={(e) => <EntryDoc key={e.id} entry={e} accent={cfg.c.accent} onPatch={onPatch} />}
      />
    </div>
  );
}

/** 一条学习内容（只展示，不可删，防误删）。body 支持轻量标记：[[术语]] 释义、`**加粗**`、`!!标红!!`、`!!!红+粗!!!`。 */
/** 富文本行内渲染（正文 + 练笔「作业」小框共用，重复即抽组件）：
 *  [[术语]]=点开释义 / **幼圆加粗** / !!红字!! / !!!红字加粗!!! / 链接。
 *  ⚠️ 每个标记要在同一行内（!!…!! 里不能有换行）。 */
function RichText({
  text,
  accent,
  term,
  setTerm,
}: {
  text: string;
  accent: string;
  term: string | null;
  setTerm: (t: string | null) => void;
}) {
  const parts = text.split(/(\[\[[^\]]+\]\]|!!!.+?!!!|\*\*.+?\*\*|!!.+?!!|https?:\/\/[^\s，。；、）)】"'」]+)/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = p.match(/^\[\[([^\]]+)\]\]$/);
        if (m) {
          const t = m[1];
          const active = term === t;
          return (
            <button
              key={i}
              onClick={() => setTerm(active ? null : t)}
              className="font-medium"
              style={{ color: accent, borderBottom: `1.5px dotted ${accent}`, background: active ? accent + "18" : "transparent" }}
            >
              {t}
            </button>
          );
        }
        if (/^https?:\/\//.test(p)) {
          return (
            <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all underline decoration-dotted underline-offset-2" style={{ color: accent }}>
              {p.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}{p.replace(/^https?:\/\/(www\.)?/, "").length > 40 ? "…" : ""}
            </a>
          );
        }
        const rb = p.match(/^!!!([\s\S]+)!!!$/);
        if (rb) return <strong key={i} className="font-semibold text-red-600">{rb[1]}</strong>;
        const b = p.match(/^\*\*([\s\S]+)\*\*$/);
        if (b) return <strong key={i} className="font-semibold text-foreground">{b[1]}</strong>;
        const r = p.match(/^!!([\s\S]+)!!$/);
        if (r) {
          // !!…!! 里允许再嵌 **粗体**（批改的心法常这么写）；不拆的话星号会原样露出来
          return (
            <span key={i} className="text-red-600">
              {r[1].split(/(\*\*.+?\*\*)/g).map((s, j) => {
                const bb = s.match(/^\*\*(.+)\*\*$/);
                return bb ? <strong key={j} className="font-semibold">{bb[1]}</strong> : s;
              })}
            </span>
          );
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

/**
 * 「我的备注」——每条内容里她自己的自留地（2026-09-21 Rosie：「不然我现在只能读，不能选择记录什么」）。
 *
 * ⚠️ 存 `meta.myNote`，**别跟 `meta.notes` 混**：`notes` 是我注入的学习点（英语精读卡里那行 📝），
 * 这个 myNote 才是她自己敲的。两者显示位置、颜色都不同，改的时候别串。
 *
 * ⚠️ **入口必须在卡片顶部**（2026-09-21 当天返工）：第一版只把「加备注」放在卡片最底下，
 * 结果素养线那些千字长文她根本滚不到底、以为功能没做——**长内容的操作入口一律放顶部**，
 * 所以编辑状态由外层 EntryDoc/ReadingCard 持有（`noting`），顶部按钮点开、编辑框展示在正文下。
 *
 * ⚠️ 刻意**不参与 `done` 判定**：记不记是她的自由，不该又变成一个打卡负担
 * （默写/交作业已经各自管着完成状态了）。
 */
function NoteButton({ note, accent, onOpen }: { note: string; accent: string; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      title="记一笔自己的想法：想到什么、跟工作怎么对上、哪里还没懂"
      className="shrink-0 rounded-full px-2.5 py-0.5 text-xs transition-colors hover:opacity-80"
      style={
        note
          ? { background: accent + "22", color: accent }
          : { border: "1px dashed " + accent + "77", color: accent }
      }
    >
      {note ? "✎ 备注" : "✎ 加备注"}
    </button>
  );
}

function MyNote({
  note,
  accent,
  editing,
  setEditing,
  onSave,
}: {
  note: string;
  accent: string;
  editing: boolean;
  setEditing: (v: boolean) => void;
  onSave: (v: string) => void;
}) {
  const [draft, setDraft] = useState(note);
  // 云端同步把这条冲回来时草稿跟上；她正在编辑就别抢她的字
  useEffect(() => {
    if (!editing) setDraft(note);
  }, [note, editing]);

  function commit(v: string) {
    onSave(v.trim());
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="mt-3">
        <p className="mb-1 text-xs font-medium" style={{ color: accent }}>✎ 我的备注</p>
        <textarea
          autoFocus
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft(note);
              setEditing(false);
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit(draft);
            }
          }}
          placeholder="随手记：想到什么、跟工作怎么对上、哪里还没懂…"
          className={cn("w-full resize-y rounded-lg border p-2.5 outline-none", READ_BODY)}
          style={{ borderColor: accent + "66", background: accent + "08" }}
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => commit(draft)}
            className="rounded-md px-2.5 py-1 text-xs text-primary-foreground"
            style={{ background: accent }}
          >
            保存
          </button>
          <button
            onClick={() => {
              setDraft(note);
              setEditing(false);
            }}
            className="rounded-md border px-2.5 py-1 text-xs hover:bg-accent"
          >
            取消
          </button>
          <span className="text-xs text-muted-foreground">Ctrl+Enter 保存 · Esc 取消 · 换行直接回车</span>
        </div>
      </div>
    );
  }

  if (!note) return null; // 空备注不占地方，入口在顶部那枚「✎ 加备注」

  return (
    <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: accent + "99", background: accent + "0a" }}>
      <div className="mb-1 flex items-center gap-2">
        <span className="text-xs font-medium" style={{ color: accent }}>✎ 我的备注</span>
        <button onClick={() => setEditing(true)} className="ml-auto text-xs text-muted-foreground hover:text-foreground">
          编辑
        </button>
      </div>
      <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>{note}</p>
    </div>
  );
}

function EntryDoc({ entry, accent, onPatch }: { entry: Entry; accent: string; onPatch?: (id: string, patch: Record<string, unknown>) => void }) {
  const [term, setTerm] = useState<string | null>(null);
  const [dict, setDict] = useState(false);
  const [noting, setNoting] = useState(false);
  /**
   * 术语释义框在卡片最底下（正文/作业/配图之后），长文里点一个靠上的 [[词]]
   * 很可能弹在屏幕外 ⇒ 看起来像「点了没反应」。所以点开时把它滚进视野。
   * ⚠️ 用 block:"nearest"：已经看得见就一动不动，只在真的看不见时滚最小距离。
   */
  const glossRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (term) glossRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [term]);
  let meta: Record<string, unknown> = {};
  try {
    meta = entry.meta ? JSON.parse(entry.meta) : {};
  } catch {
    meta = {};
  }
  const glossary = (meta.glossary as Record<string, string>) ?? {};
  const image = meta.image as string | undefined;
  const homework = typeof meta.homework === "string" ? (meta.homework as string) : null;
  // 古诗 / 英语谚语支持默写（复用文章默写；默写时把原文高糊防偷看）
  const artAtt = (meta.artAtt as ArtAtt[]) ?? [];
  const isEnProverb = entry.board === "english" && entry.kind === "谚语";
  const canDictate = (entry.kind === "古诗" || isEnProverb) && !!entry.body && !!onPatch;
  // 只默写「本体」：优先 meta.recite；古诗抽【原诗】段；英语谚语取第一行（英文那句）；都没有才退回整段
  const poemMatch = (entry.body ?? "").match(/【原诗】([\s\S]*?)(?=\n*【|$)/);
  const firstLine = (entry.body ?? "").split("\n")[0].trim();
  const dictTarget =
    (meta.recite as string) ||
    (poemMatch ? poemMatch[1].trim() : isEnProverb ? firstLine : (entry.body ?? ""));
  // 要默写的（古诗/精读/英语谚语）＝默写过才算看完，只读显示；其余＝手动标
  const dictKind = needsDictation(entry);
  const dictLabel = entry.kind === "古诗" ? "默写这首" : "默写这句";
  const done = entryDone(entry);
  const myNote = (meta.myNote as string | undefined) ?? "";
  /**
   * 单词本（meta.words）——⚠️ **不是只有「精读文章」才配生词本**（2026-09-22 Rosie：
   * 「日日学英语里的生词本怎么还是没有，做生词本呀」）。
   * 起因：AI 短文刻意用 kind「地道表达」避开五遍默写（新配方要的是阅读不是默写），
   * 可单词本面板原先只长在 `ReadingCard`（kind==='精读文章'）上，EntryDoc 压根不读 words，
   * 于是我把 12 个生词写进了 meta.words 却一个都没显示出来。
   * 现在：**任何条目只要 meta.words 非空就出单词本**，复用同一个 WordBook（可增删、可默写单词）。
   * ⚠️ 这里的默写**不参与 done 判定**（「地道表达」仍是手动标看完）——别把阅读条目
   * 变成非默写不能收工，那正是这条新配方要避开的负担。
   */
  const words = (meta.words as Word[] | undefined) ?? [];
  const wordAtt = (meta.wordAtt as WordAtt[] | undefined) ?? [];
  const [wordMode, setWordMode] = useState<"none" | "word" | "article">("none");
  return (
    <div className={cn("group", CARD, done && "opacity-70")}>
      {/* ⚠️ 这一行必须能折：窄屏上「徽标 + 标题 + 加备注 + 标看完」挤不下，
          不折的话标题被压成竖排一行一个字、「标看完」整个溢出到屏幕外点不到
          （2026-10-27 实机 360px 量到：按钮组被压成 75px，内容宽 141px）。
          `min-w-[7rem]` 给标题兜底，`shrink-0` 保住按钮组。 */}
      <div className="flex flex-wrap items-center gap-2">
        {entry.kind && (
          <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={{ background: accent + "22", color: accent }}>
            {entry.kind}
          </span>
        )}
        {entry.title && <span className={cn(READ_TITLE, "min-w-[7rem] flex-1")}>{entry.title}</span>}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {/* 备注入口放这里（跟「标看完」并排）——长文滚不到底，入口必须在顶上，见 MyNote 注释 */}
          {onPatch && <NoteButton note={myNote} accent={accent} onOpen={() => setNoting(true)} />}
          {/* 手动「标看完」只留给**没有练习题**、也不用默写的内容（成语/谚语/普通新闻/历史…）。
              带练习题的改成「交作业后算完成」，见 gradedByHomework——包括语文练笔、PM 概念课/
              产品拆解，以及**任何 `meta.exercise === true` 的条目**（AI 新闻/术语卡偶尔带一道题）。 */}
          {onPatch && !dictKind && !gradedByHomework(entry, meta) && (
            <button
              onClick={() => onPatch(entry.id, { done: !done })}
              className={cn(
                "shrink-0 rounded-full px-2.5 py-0.5 text-xs transition-colors",
                done ? "bg-emerald-500 text-white" : "border text-muted-foreground hover:bg-accent",
              )}
            >
              {done ? "✓ 已看完" : "标看完"}
            </button>
          )}
          {dictKind && (
            <span
              className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs", done ? "bg-emerald-500 text-white" : "border text-muted-foreground")}
              title="默写过≥1遍才算看完"
            >
              {done ? "✓ 已默写" : "默写后算看完"}
            </span>
          )}
          {!dictKind && gradedByHomework(entry, meta) && (
            <span
              className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs", done ? "bg-emerald-500 text-white" : "border text-muted-foreground")}
              title="把答案发我、批改写进这条的作业框后，自动算完成"
            >
              {done ? "✓ 已批改" : "交作业后算完成"}
            </span>
          )}
        </div>
      </div>
      {/* 正文；带生词本时右侧并排一栏（窄屏自动堆叠），版式同英语精读卡 */}
      {entry.body &&
        (words.length > 0 ? (
          <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_210px]">
            <div className="min-w-0">
              <Blurred active={canDictate && dict}>
                <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>
                  <RichText text={entry.body} accent={accent} term={term} setTerm={setTerm} />
                </p>
              </Blurred>
            </div>
            <WordBook
              words={words}
              wordAtt={wordAtt}
              dictated={wordAtt.length >= 1}
              mode={wordMode}
              onSetMode={setWordMode}
              onWords={(w) => onPatch?.(entry.id, { words: w })}
              accent={accent}
            />
          </div>
        ) : (
          <Blurred active={canDictate && dict}>
            <p className={cn("mt-2 whitespace-pre-wrap text-foreground/90", READ_BODY)}>
              <RichText text={entry.body} accent={accent} term={term} setTerm={setTerm} />
            </p>
          </Blurred>
        ))}
      {wordMode === "word" && onPatch && (
        <WordDictation
          words={words}
          attempts={wordAtt}
          accent={accent}
          onSave={(a) => onPatch(entry.id, { wordAtt: [...wordAtt, a].slice(-3) })}
        />
      )}
      {/* 她的备注：紧跟正文（长文里也一眼能找到），编辑状态由顶部那枚按钮开 */}
      {onPatch && (
        <MyNote note={myNote} accent={accent} editing={noting} setEditing={setNoting} onSave={(v) => onPatch(entry.id, { myNote: v })} />
      )}
      {homework && (
        <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: accent, background: accent + "0e" }}>
          <p className="mb-1.5 text-xs font-medium" style={{ color: accent }}>作业</p>
          <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>
            <RichText text={homework} accent={accent} term={term} setTerm={setTerm} />
          </p>
        </div>
      )}
      {image && <img src={image} alt="配图" className="mt-2 w-full max-w-xl rounded-md border" />}
      {/* 复习曲线：只有会进复习队列的内容（古诗）才画，组件内部自己判断 */}
      <ReviewTrack entry={entry} accent={accent} />
      {term && glossary[term] && (
        <div ref={glossRef} className={cn("mt-2 rounded-md border p-2.5", READ_BODY)} style={{ background: accent + "12", borderColor: accent + "44" }}>
          <p className="mb-1 font-medium" style={{ color: accent }}>{term}</p>
          <p className="whitespace-pre-wrap text-foreground/85">{glossary[term]}</p>
        </div>
      )}
      {canDictate && (
        <div className="mt-2">
          <button onClick={() => setDict((v) => !v)} className="rounded-md px-2.5 py-1 text-xs text-primary-foreground" style={{ background: accent }}>
            {dict ? "收起默写" : `${dictLabel}${artAtt.length ? ` (${artAtt.length}/3)` : ""}`}
          </button>
          {dict && (
            <ArticleDictation
              article={dictTarget}
              attempts={artAtt}
              accent={accent}
              onSave={(a) => onPatch!(entry.id, { artAtt: [...artAtt, a].slice(-3) })}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ---- 英语精读：双译 + 单词本 + 默写（方案 A）----

interface Word { en: string; cn: string }
interface WordItem { en: string; cn: string; a1: string; ok1: boolean; a2: string; ok2: boolean }
interface WordAtt { e2c: { c: number; t: number }; c2e: { c: number; t: number }; items?: WordItem[] }
interface ArtAtt { score: number; mode?: string; text?: string; ref?: string }

/**
 * 把参考原文渲染出来、红标出「**没按顺序**对上的」字/词（中文按字、英文按词）。默写回顾复用。
 *
 * ⚠️ 判断哪些该标红，走 `alignSeq` 的 `refMatched`——**跟打分共用同一次对齐**。
 * 原来这里自己 `new Set(answer 的 token)` 查有没有，是**无序**的：
 * 她把整首诗写进「订正第 1 句」的框里时，第 1 句的字当然全在集合里 ⇒ 一个红字都标不出来，
 * 界面于是同时说「还没对，再来一遍」和「（红＝漏写/写错的）」却什么都没红——
 * 她的原话是「这个我错哪了，我看一样啊」。打分和标红必须出自同一次对齐，否则必然自相矛盾。
 *
 * ⚠️ 分词正则要跟 `tokensOf` **完全一致**（含数字），否则 token 计数错位、红标会整体串行。
 */
function renderMistakes(ref: string, answer: string) {
  const { refMatched } = alignSeq(answer, ref);
  const re = /[一-鿿]|[a-z0-9']+/gi;
  const out: React.ReactNode[] = [];
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ref)) !== null) {
    if (m.index > last) out.push(<span key={`g${last}`}>{ref.slice(last, m.index)}</span>);
    const ok = refMatched[k++];
    out.push(
      ok ? (
        <span key={`w${m.index}`}>{m[0]}</span>
      ) : (
        <mark key={`w${m.index}`} className="rounded bg-red-100 px-0.5 font-medium text-red-700">{m[0]}</mark>
      ),
    );
    last = m.index + m[0].length;
  }
  if (last < ref.length) out.push(<span key="tail">{ref.slice(last)}</span>);
  return out;
}

/** 默写回顾：显示「你写的」+ 参考原文（红＝漏/错）。古诗/英语文章默写复用。 */
function DictReview({ answer, refText, refLabel = "原文" }: { answer: string; refText?: string; refLabel?: string }) {
  return (
    <div className="mt-2 space-y-1.5 text-sm">
      <div>
        <span className="text-muted-foreground">你写的：</span>
        <span className="whitespace-pre-wrap">{answer?.trim() ? answer : "（空）"}</span>
      </div>
      {refText && (
        <div>
          <span className="text-muted-foreground">{refLabel}（红＝你漏写/写错的）：</span>
          <p className="mt-1 whitespace-pre-wrap rounded-md border bg-background p-2.5 leading-relaxed">{renderMistakes(refText, answer)}</p>
        </div>
      )}
    </div>
  );
}

function parseMetaObj(e: Entry): Record<string, unknown> {
  try {
    return e.meta ? JSON.parse(e.meta) : {};
  } catch {
    return {};
  }
}
const normEn = (s: string) => (s || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const normCn = (s: string) => (s || "").replace(/[\s，。,.、；;！!？?"'“”‘’（）()]/g, "").trim();
/**
 * 把一条中文释义拆成「可接受的答案」清单。
 *
 * ⚠️⚠️ **音标和括号注释绝不能进判题串**（2026-10-28 她实测撞到）：按注入规矩，
 * `meta.words[].cn` 里会带音标和注释（`请 /pliːz/`、`衣帽寄存处 /ˈkləʊkruːm/（cloak＝斗篷）`）
 * ——那是给**中译英**那一步当发音提示用的，而**英译中**这一步是拿 cn 当标准答案在比。
 * 原来整串直接比，于是她答「请」被判错：`请/pliːz/` 既不包含也不等于 `请`。
 * **这跟 2026-10-19「音标混进 en 导致十个词全判红叉」是同一个病换了一边**，
 * 当时定的规矩「音标放 cn」只解决了一半。
 *
 * ⚠️ 多义词写成「票、牌子」时，**答出其中任意一个就算对**——原来是整串比，
 * 答「票」要跟「票牌子」比，只有恰好是子串才侥幸过。
 */
function cnGlosses(a: string): string[] {
  const cleaned = (a || "")
    .replace(/\/[^/]*\//g, " ") // 音标 /ˈtɪkɪt/
    .replace(/[（(][^）)]*[）)]/g, " ") // 括号注释
    .replace(/\[[^\]]*\]/g, " ");
  return cleaned
    .split(/[、,，;；/|]+/)
    .map((t) => normCn(t))
    .filter(Boolean);
}
/** 中文连续公共子串的最长长度（只用来判「意思沾到边了没有」，不求精确） */
function cnOverlap(x: string, y: string): number {
  let best = 0;
  for (let i = 0; i < x.length; i++) {
    for (let j = i + best + 1; j <= x.length; j++) {
      if (y.includes(x.slice(i, j))) best = j - i;
      else break;
    }
  }
  return best;
}
/**
 * ⚠️ **这是自测不是考试，宁可放过也别误判**——「答对了被说错」对她的打击远大于放过一个。
 * 所以除了「一方包含另一方」，还接受**连着两个字对上**（储物间衣帽间 ≈ 衣帽寄存处）。
 * 两个汉字的巧合很少（号码 vs 数量 照样判错，是对的），再松就会开始放水。
 */
const cnOk = (u: string, a: string) => {
  const x = normCn(u);
  if (!x) return false;
  const ys = cnGlosses(a);
  if (ys.length === 0) return false;
  return ys.some((y) => x === y || y.includes(x) || x.includes(y) || cnOverlap(x, y) >= 2);
};
const enOk = (u: string, a: string) => {
  const x = normEn(u), y = normEn(a);
  return !!x && x === y;
};

// ---- 复习默写：断句 + 「句子词序完全一致」判对（忽略大小写/标点）----
/** 按标点/换行断句（英文按 .!?;、中文按 。！？；，标点跟着句子走） */
/** 断句。⚠️ 中文的「，、」也断——古诗一个五言句就是一句，
 *  这样订正时只重打真写错的那五个字，不用把整联重来（2026-07-29）。
 *  ASCII 逗号刻意**不**断，否则英语精读会被切成一堆从句碎片。 */
function splitSents(s: string): string[] {
  return (s || "")
    .replace(/([.!?。！？；;，、])\s*/g, "$1\n")
    .split(/[\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}
/** 归一成 token 序列：中文按字、英文按词，标点/空白/换行全丢掉 */
const tokensOf = (s: string): string[] =>
  (s || "").toLowerCase().match(/[一-鿿]|[a-z0-9']+/g) ?? [];
/** 一句是否默对：token 序列完全一致（中文按字序、英文按词序） */
function sentEq(ans: string, ref: string): boolean {
  const a = tokensOf(ans);
  const b = tokensOf(ref);
  return b.length > 0 && a.length === b.length && a.every((w, i) => w === b[i]);
}
/**
 * 把「她写的」和「原文」按**顺序**对齐，返回命中率 + 原文每个 token 有没有被按序对上。
 *
 * ⚠️⚠️ **2026-08-17 修的真 bug**（Rosie：「where there is a will there is a way，
 * 我写成 there where is a will there is a way 也给我判定正确了」）。
 * 原来 `ArticleDictation` / `ReadingDictation` / `renderMistakes` 三处都是
 * `new Set(tok(...))` 求交集算命中率——**集合无序，而且会把重复词合并成一个**，于是：
 *   ① 词序/字序整个打乱，命中率照样 100%（她那句就是把 there 挪到了句首）；
 *   ② 原文里出现两次的词（那句里的 there、is、a）只算一次，写漏一个也不扣分。
 * 这直接违反早就写明的原则——**判对要「宽容格式、严格内容」：换行/空格/标点随便敲，
 * 但字序、词序、拼写必须对**。复习板块的 `gradeSents` 一直是顺序查找、不受影响，
 * 所以这个坑只在「当天第一次学」的默写里，藏了很久。
 *
 * 算法＝token 序列的**最长公共子序列**（LCS）。选它而不是 `findSeq` 那种整段贪心，
 * 是因为默写要的是「按顺序对上了多少」而不是「有没有完整命中」：中间错一个词，
 * 后面的词仍应该算对。回溯出的 `refMatched` 同时供 `renderMistakes` 标红用——
 * ⚠️ **两处必须共用同一次对齐**，否则会出现「打分说错了、红标却什么都没标」的鬼状况
 * （她截图里那个「还没对，再来一遍」下面一个红字都没有，就是这么来的）。
 */
function alignSeq(answer: string, ref: string): { hit: number; total: number; score: number; refMatched: boolean[] } {
  const a = tokensOf(answer);
  const b = tokensOf(ref);
  const n = a.length;
  const m = b.length;
  const refMatched = new Array<boolean>(m).fill(false);
  if (m === 0) return { hit: 0, total: 0, score: 0, refMatched };
  // 保护：正常内容 ≤ 200 token（80 词精读 / 50 字古诗），走不到这里；
  // 万一贴进来一大段，退化成贪心顺序匹配，别让 DP 把页面卡死。
  if (n === 0 || n * m > 1_000_000) {
    let cursor = 0;
    let hit = 0;
    for (let j = 0; j < m; j++) {
      const at = a.indexOf(b[j], cursor);
      if (at >= 0) { refMatched[j] = true; hit++; cursor = at + 1; }
    }
    return { hit, total: m, score: Math.round((hit / m) * 100), refMatched };
  }
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  // 回溯：只关心原文那一侧哪些位置被对上了
  let i = n;
  let j = m;
  while (j > 0) {
    if (i > 0 && a[i - 1] === b[j - 1]) { refMatched[j - 1] = true; i--; j--; }
    else if (i > 0 && dp[i - 1][j] >= dp[i][j - 1]) i--;
    else j--;
  }
  const hit = dp[n][m];
  return { hit, total: m, score: Math.round((hit / m) * 100), refMatched };
}

/** 在 hay 的 from 位置起找 needle 这串 token，返回起点下标，找不到返回 -1 */
function findSeq(hay: string[], needle: string[], from: number): number {
  if (needle.length === 0) return -1;
  outer: for (let i = from; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
/**
 * 批改整篇默写，返回**没写对的句子下标**。
 *
 * ⚠️⚠️ **2026-07-29 修的真 bug**（Rosie：「我只错了一句，逐句订正不应该仅订正错的吗，
 * 为啥对的也要订正」）：原来是 `splitSents(她写的)[i]` 逐位去对 `sents[i]`——**按位置对齐**。
 * 她默《塞下曲》时每个五言句敲了个回车，她那边断出 4 段、原文断出 2 句，位置整体错开，
 * 于是写对的句子也被判错、两句全得订正。换行、空格、标点写不写，都不该影响判对。
 *
 * 现在改成**顺序查找**：把她写的整段归一成一串 token，每句原文按顺序在里面找，
 * 找到就把游标推到该句之后。于是
 * ①换行/标点/空格怎么敲都无所谓；②句内字序仍须完全一致；
 * ③句子顺序也仍须对（游标只前进，写颠倒了后一句就找不到）。
 */
function gradeSents(answer: string, sents: string[]): number[] {
  const hay = tokensOf(answer);
  const bad: number[] = [];
  let cursor = 0;
  sents.forEach((s, i) => {
    const need = tokensOf(s);
    const at = findSeq(hay, need, cursor);
    if (at < 0) bad.push(i);
    else cursor = at + need.length;
  });
  return bad;
}
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 默写时把内容「高糊」（看不清→不会偷看）；文章和单词本复用同一个组件 */
function Blurred({ active, children }: { active: boolean; children: React.ReactNode }) {
  return <div className={cn("transition", active && "pointer-events-none select-none blur-md")}>{children}</div>;
}

/** 单词本：可增删（会的删、缺的加）；默写时高糊；点默写单词进听写 */
function WordBook({
  words,
  wordAtt,
  dictated,
  mode,
  onSetMode,
  onWords,
  accent,
}: {
  words: Word[];
  wordAtt: WordAtt[];
  /** 单词本自己那一份完成状态（跟文章互不影响，见 dictState） */
  dictated: boolean;
  mode: "none" | "word" | "article";
  onSetMode: (m: "none" | "word" | "article") => void;
  onWords: (w: Word[]) => void;
  accent: string;
}) {
  const [adding, setAdding] = useState(false);
  const [en, setEn] = useState("");
  const [cn, setCn] = useState("");
  function add() {
    if (!en.trim()) return;
    onWords([...words, { en: en.trim(), cn: cn.trim() }]);
    setEn(""); setCn(""); setAdding(false);
  }
  return (
    <div className="rounded-md border p-2.5" style={{ background: accent + "0d" }}>
      <p className="mb-1.5 text-xs text-muted-foreground">
        单词本 · {words.length}（生词/短语，可增删）
        {dictated && <span className="ml-1 font-medium text-emerald-600">✓ 已默写</span>}
      </p>
      <Blurred active={mode === "word"}>
        <div className="space-y-0.5">
          {words.map((w, i) => (
            <div key={i} className="group flex items-center gap-1 text-sm">
              <span className="font-medium">{w.en}</span>
              {w.cn && <span className="text-xs text-muted-foreground">{w.cn}</span>}
              <button
                className="invisible ml-auto shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
                title="删除（这个我会）"
                onClick={() => onWords(words.filter((_, idx) => idx !== i))}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </Blurred>
      {mode === "word" && <p className="mt-1 text-[11px] text-muted-foreground">默写中，单词本已模糊</p>}
      {mode !== "word" && (
        adding ? (
          <div className="mt-2 space-y-1">
            <input value={en} onChange={(e) => setEn(e.target.value)} placeholder="生词/短语" className="h-7 w-full rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-primary/40" />
            <input value={cn} onChange={(e) => setCn(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="中文意思" className="h-7 w-full rounded border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-primary/40" />
            <div className="flex gap-1">
              <button onClick={add} className="flex-1 rounded px-2 py-1 text-xs text-primary-foreground" style={{ background: accent }}>加入</button>
              <button onClick={() => { setAdding(false); setEn(""); setCn(""); }} className="rounded border px-2 py-1 text-xs">取消</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-dashed py-1 text-xs text-muted-foreground hover:bg-accent">
            <Plus className="size-3.5" /> 加生词/短语
          </button>
        )
      )}
      {words.length > 0 && (
        <button onClick={() => onSetMode(mode === "word" ? "none" : "word")} className="mt-2 w-full rounded-md px-2 py-1 text-xs text-primary-foreground" style={{ background: accent }}>
          {mode === "word" ? "收起默写" : `默写单词${wordAtt.length ? ` (${wordAtt.length}/3)` : ""}`}
        </button>
      )}
    </div>
  );
}

/** 单词默写：英译中 → 批改 → 中译英 → 批改 → 完成本遍；三遍留存对比 */
function WordDictation({ words, attempts, onSave, accent }: { words: Word[]; attempts: WordAtt[]; onSave: (a: WordAtt) => void; accent: string }) {
  const [order, setOrder] = useState<Word[]>(() => shuffle(words));
  const [phase, setPhase] = useState<"e2c" | "c2e">("e2c");
  const [e2c, setE2c] = useState<Record<number, string>>({});
  const [c2e, setC2e] = useState<Record<number, string>>({});
  const [gE, setGE] = useState(false);
  const [gC, setGC] = useState(false);
  const [view, setView] = useState<number | null>(null); // 看第几遍；null=正在写

  function reset() {
    setOrder(shuffle(words)); setPhase("e2c"); setE2c({}); setC2e({}); setGE(false); setGC(false); setView(null);
  }
  function finish() {
    const items: WordItem[] = order.map((w, i) => ({
      en: w.en, cn: w.cn,
      a1: e2c[i] ?? "", ok1: cnOk(e2c[i] ?? "", w.cn),
      a2: c2e[i] ?? "", ok2: enOk(c2e[i] ?? "", w.en),
    }));
    onSave({
      e2c: { c: items.filter((x) => x.ok1).length, t: order.length },
      c2e: { c: items.filter((x) => x.ok2).length, t: order.length },
      items,
    });
    reset();
  }

  const tabs = (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {attempts.map((a, i) => (
        <button key={i} onClick={() => setView(i)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", view === i ? "text-primary-foreground" : "")} style={view === i ? { background: accent, borderColor: accent } : undefined}>
          第{i + 1}遍 {a.e2c.c + a.c2e.c}/{a.e2c.t + a.c2e.t}
        </button>
      ))}
      {(
        <button onClick={() => setView(null)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", view === null ? "text-primary-foreground" : "")} style={view === null ? { background: accent, borderColor: accent } : undefined}>
          ✏️ 写{attempts.length ? "新一遍" : ""}
        </button>
      )}
    </div>
  );

  if (view !== null && attempts[view]) {
    const a = attempts[view];
    return (
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {tabs}
        <p className="text-sm">第 {view + 1} 遍：英译中 <b>{a.e2c.c}/{a.e2c.t}</b> · 中译英 <b>{a.c2e.c}/{a.c2e.t}</b></p>
        {a.items && a.items.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {a.items.map((it, i) => (
              <div key={i} className="rounded-md border bg-background px-2.5 py-1.5 text-xs">
                <span className="font-medium">{it.en}</span> · {it.cn}
                <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5">
                  <span>英译中：{it.ok1 ? <span className="text-emerald-600">✓ {it.a1 || "（空）"}</span> : <span className="text-red-600">✗ 你写「{it.a1 || "空"}」，应「{it.cn}」</span>}</span>
                  <span>中译英：{it.ok2 ? <span className="text-emerald-600">✓ {it.a2 || "（空）"}</span> : <span className="text-red-600">✗ 你写「{it.a2 || "空"}」，应「{it.en}」</span>}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        {attempts.length > 1 && <p className="mt-1.5 text-xs text-muted-foreground">切换标签对比各遍，看有没有进步。</p>}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      {tabs}
      <p className="mb-2 text-sm font-medium">{phase === "e2c" ? "① 英译中（看英文，写中文）" : "② 中译英（看中文，写英文）"}</p>
      <div className="space-y-1.5">
        {order.map((w, i) => {
          const val = phase === "e2c" ? (e2c[i] ?? "") : (c2e[i] ?? "");
          const graded = phase === "e2c" ? gE : gC;
          const ok = phase === "e2c" ? cnOk(val, w.cn) : enOk(val, w.en);
          return (
            <div key={i} className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-sm">{phase === "e2c" ? w.en : w.cn} →</span>
              <input
                value={val}
                onChange={(e) => (phase === "e2c" ? setE2c((s) => ({ ...s, [i]: e.target.value })) : setC2e((s) => ({ ...s, [i]: e.target.value })))}
                className="h-8 flex-1 rounded-md border bg-background px-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/40"
                placeholder={phase === "e2c" ? "中文意思" : "English"}
              />
              {graded && (ok ? <span className="text-sm text-emerald-600">✓</span> : <span className="shrink-0 text-xs text-red-600">✗ {phase === "e2c" ? w.cn : w.en}</span>)}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        {phase === "e2c" && !gE && <Button size="sm" onClick={() => setGE(true)}>批改</Button>}
        {phase === "e2c" && gE && <Button size="sm" onClick={() => setPhase("c2e")}>下一步：中译英</Button>}
        {phase === "c2e" && !gC && <Button size="sm" onClick={() => setGC(true)}>批改</Button>}
        {phase === "c2e" && gC && <Button size="sm" onClick={finish}>完成本遍</Button>}
      </div>
    </div>
  );
}

/** 文章默写：写→批改（按词命中率+标出漏词）；三遍留存 */
function ArticleDictation({ article, attempts, onSave, accent }: { article: string; attempts: ArtAtt[]; onSave: (a: ArtAtt) => void; accent: string }) {
  const [text, setText] = useState("");
  const [graded, setGraded] = useState(false);
  const [view, setView] = useState<number | null>(null);

  // ⚠️ 按**顺序**判（中文按字序、英文按词序），别再用集合求交集——
  // 集合无序且吞掉重复词，词序打乱照样 100%（2026-08-17 修，详见 alignSeq 注释）。
  const { hit, total, score } = alignSeq(text, article);
  const missCount = total - hit;
  function finish() {
    onSave({ score, text, ref: article });
    setText(""); setGraded(false); setView(null);
  }
  const tabs = (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {attempts.map((a, i) => (
        <button key={i} onClick={() => setView(i)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === i ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          第{i + 1}遍 {a.score}%
        </button>
      ))}
      {(
        <button onClick={() => setView(null)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === null ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          ✏️ 写{attempts.length ? "新一遍" : ""}
        </button>
      )}
    </div>
  );
  if (view !== null && attempts[view]) {
    const a = attempts[view];
    return (
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {tabs}
        <p className="text-sm">第 {view + 1} 遍命中 <b>{a.score}%</b>{attempts.length > 1 && "（切标签对比进步）"}</p>
        {a.text != null && <DictReview answer={a.text} refText={a.ref ?? article} />}
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      {tabs}
      <p className="mb-2 text-sm font-medium">默写（凭记忆写出原文）</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="在这里默写整篇……" className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40" />
      {graded && (
        <div className="mt-2 text-sm">
          <p className="mb-1">
            命中 <b>{score}%</b>（{hit}/{total} 个，按顺序算）{missCount === 0 && "，全对，太棒了！"}
          </p>
          {missCount > 0 && <DictReview answer={text} refText={article} />}
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {!graded ? <Button size="sm" onClick={() => setGraded(true)}>批改</Button> : <Button size="sm" onClick={finish}>完成本遍</Button>}
      </div>
    </div>
  );
}

/** 英语精读 5 遍递进默写：①看英写中（中文按关键词覆盖，宽松）②看中写英 ③④⑤直接默写英文（按词严格）。留 5 遍对比 */
function ReadingDictation({ articleEn, articleCn, attempts, onSave, accent }: { articleEn: string; articleCn: string; attempts: ArtAtt[]; onSave: (a: ArtAtt) => void; accent: string }) {
  const [text, setText] = useState("");
  const [graded, setGraded] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const hasCn = !!articleCn.trim();
  const pass = attempts.length; // 0=第1遍
  const mode: "en2cn" | "cn2en" | "blind" = !hasCn ? "blind" : pass === 0 ? "en2cn" : pass === 1 ? "cn2en" : "blind";
  const ref = mode === "en2cn" ? articleCn : articleEn; // 回顾时对照的原文

  // ⚠️⚠️ 两遍的判法**刻意不同**，别一起「统一」掉：
  // ①「看英写中」＝翻译，判的是**意思到没到**，所以保持**集合覆盖率**的宽松档
  //   （2026-07-21 Rosie 选的 B 方案：App 里没有模型、判不了语义，只能按关键字覆盖）。
  //   翻译本来就允许换语序，这一遍要求字序反而是错的。
  // ②「看中写英」和「纯默写」＝默原文，**字序/词序必须对**，走 alignSeq 按顺序判
  //   （2026-08-17 修：原来这里也是集合，词序打乱照样满分）。
  const cnTok = (s: string) => (s.match(/[一-鿿]/g) ?? []);
  let score = 0;
  let missCount = 0;
  if (mode === "en2cn") {
    const exp = new Set(cnTok(articleCn));
    const got = new Set(cnTok(text));
    const hit = [...exp].filter((c) => got.has(c)).length;
    score = exp.size ? Math.round((hit / exp.size) * 100) : 0;
  } else {
    const r = alignSeq(text, articleEn);
    score = r.score;
    missCount = r.total - r.hit;
  }

  function finish() {
    onSave({ score, mode, text, ref });
    setText(""); setGraded(false); setView(null);
  }
  const label = (m?: string) => (m === "en2cn" ? "译中" : m === "cn2en" ? "写英" : "默写");
  const tabs = (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {attempts.map((a, i) => (
        <button key={i} onClick={() => setView(i)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === i ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          第{i + 1}遍·{label(a.mode)} {a.score}%
        </button>
      ))}
      {(
        <button onClick={() => setView(null)} className="rounded-full border px-2.5 py-0.5 text-xs" style={view === null ? { background: accent, borderColor: accent, color: "#fff" } : undefined}>
          ✏️ 第{attempts.length + 1}遍
        </button>
      )}
    </div>
  );
  if (view !== null && attempts[view]) {
    const a = attempts[view];
    const aRef = a.ref ?? (a.mode === "en2cn" ? articleCn : articleEn);
    return (
      <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {tabs}
        <p className="text-sm">第 {view + 1} 遍（{label(a.mode)}）命中 <b>{a.score}%</b></p>
        {a.text != null && <DictReview answer={a.text} refText={aRef} refLabel={a.mode === "en2cn" ? "中文原意" : "英文原文"} />}
      </div>
    );
  }
  const prompt = mode === "en2cn" ? "① 看英文，写中文翻译（意思到了就行）" : mode === "cn2en" ? "② 看中文，写出英文" : "凭记忆默写英文（什么都不看）";
  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      {tabs}
      <p className="mb-2 text-sm font-medium">{prompt}</p>
      {mode === "en2cn" && <p className="mb-2 whitespace-pre-wrap rounded-md border p-2.5 text-sm leading-relaxed" style={{ background: accent + "10", borderColor: accent + "33" }}>{articleEn}</p>}
      {mode === "cn2en" && <p className="mb-2 whitespace-pre-wrap rounded-md border p-2.5 text-sm leading-relaxed text-muted-foreground" style={{ background: accent + "10", borderColor: accent + "33" }}>{articleCn}</p>}
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === "en2cn" ? "写中文翻译……" : "写英文……"} className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40" />
      {graded && (
        <div className="mt-2 text-sm">
          <p className="mb-1">
            命中 <b>{score}%</b>
            {mode === "en2cn" ? (
              <span className="text-muted-foreground">（中文按关键词覆盖，意思到了就算过）</span>
            ) : (
              <span className="text-muted-foreground">
                （按词序算{missCount === 0 ? "，全对，太棒了！" : `，还差 ${missCount} 个`}）
              </span>
            )}
          </p>
          <DictReview answer={text} refText={ref} refLabel={mode === "en2cn" ? "中文原意" : "英文原文"} />
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {!graded ? <Button size="sm" onClick={() => setGraded(true)}>批改</Button> : <Button size="sm" onClick={finish}>完成本遍</Button>}
      </div>
    </div>
  );
}

/** 英语精读卡：左文章（可展开整段中文 + 默写），右竖排单词本（可默写） */
function ReadingCard({ entry, accent, onPatch }: { entry: Entry; accent: string; onPatch: (id: string, patch: Record<string, unknown>) => void }) {
  const m = parseMetaObj(entry);
  const articleEn = (m.article_en as string) || entry.body || "";
  const articleCn = (m.article_cn as string) || "";
  const words = (m.words as Word[]) || [];
  const notes = (m.notes as string) || "";
  const recite = (m.recite as string) || "";
  const wordAtt = (m.wordAtt as WordAtt[]) || [];
  const artAtt = (m.artAtt as ArtAtt[]) || [];
  // 文章／单词本各自独立打勾，`done`＝该默的都默过（没配生词时只看文章）。规则唯一实现在 dictState
  const { hasWordBook, artOk, wordOk, allOk: done } = dictState(m);
  const [showCn, setShowCn] = useState(false);
  const [mode, setMode] = useState<"none" | "word" | "article">("none");
  const [noting, setNoting] = useState(false);
  const myNote = (m.myNote as string | undefined) ?? "";

  return (
    <div className={cn("group", CARD, done && "opacity-70")}>
      <div className="mb-2 flex items-center gap-2">
        {entry.kind && <span className="rounded-full px-2 py-0.5 text-xs" style={{ background: accent + "22", color: accent }}>{entry.kind}</span>}
        {entry.title && <span className={READ_TITLE}>{entry.title}</span>}
        <div className="ml-auto flex items-center gap-2">
          <NoteButton note={myNote} accent={accent} onOpen={() => setNoting(true)} />
          {/* 顶部这枚是**总状态**（两边都齐才变绿）；文章／单词各自的勾挂在各自那一块上，见下 */}
          <span
            className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs", done ? "bg-emerald-500 text-white" : "border text-muted-foreground")}
            title={hasWordBook ? "文章和单词本各记各的，两边都默过≥1遍才算看完" : "默写过≥1遍才算看完"}
          >
            {done
              ? "✓ 已默写"
              : hasWordBook
                ? `文章 ${artOk ? "✓" : "—"} · 单词 ${wordOk ? "✓" : "—"}`
                : "默写后算看完"}
          </span>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_190px]">
        <div className="min-w-0">
          {/* 默写文章时把原文/学习点/背诵句都高糊，杜绝偷看 */}
          <Blurred active={mode === "article"}>
            <p className={cn("whitespace-pre-wrap", READ_BODY)}>{articleEn}</p>
            {notes && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">📝 {notes}</p>}
            {recite && <p className="mt-1.5 text-sm" style={{ color: accent }}>🔖 背这句：{recite}</p>}
          </Blurred>
          {mode === "article" && (
            <p className="mt-2 text-xs text-muted-foreground">✍️ 默写中，原文已模糊——写完点「批改」再看。（点「收起默写」可退出）</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {articleCn && (
              <button onClick={() => setShowCn((v) => !v)} className="rounded-md border px-2.5 py-1 text-xs hover:bg-accent">
                {showCn ? "▴ 收起中文" : "▾ 展开中文翻译"}
              </button>
            )}
            <button onClick={() => setMode(mode === "article" ? "none" : "article")} className="rounded-md px-2.5 py-1 text-xs text-primary-foreground" style={{ background: accent }}>
              {mode === "article" ? "收起默写" : `默写文章${artAtt.length ? ` (${artAtt.length}/5)` : ""}`}
            </button>
            {artOk && <span className="self-center text-xs font-medium text-emerald-600">✓ 文章已默写</span>}
          </div>
          {showCn && articleCn && (
            <Blurred active={mode === "article"}>
              <p className={cn("mt-2 whitespace-pre-wrap rounded-md border p-2.5 text-muted-foreground", READ_BODY)} style={{ background: accent + "10", borderColor: accent + "33" }}>{articleCn}</p>
            </Blurred>
          )}
        </div>

        <WordBook
          words={words}
          wordAtt={wordAtt}
          dictated={wordOk}
          mode={mode}
          onSetMode={setMode}
          onWords={(w) => onPatch(entry.id, { words: w })}
          accent={accent}
        />
      </div>

      {mode === "word" && (
        <WordDictation words={words} attempts={wordAtt} accent={accent} onSave={(a) => onPatch(entry.id, { wordAtt: [...wordAtt, a].slice(-3) })} />
      )}
      {mode === "article" && (
        <ReadingDictation articleEn={articleEn} articleCn={articleCn} attempts={artAtt} accent={accent} onSave={(a) => onPatch(entry.id, { artAtt: [...artAtt, a].slice(-5) })} />
      )}
      <MyNote note={myNote} accent={accent} editing={noting} setEditing={setNoting} onSave={(v) => onPatch(entry.id, { myNote: v })} />
      {/* 精读文章也会进复习队列，所以同样画曲线 */}
      <ReviewTrack entry={entry} accent={accent} />
    </div>
  );
}

/** 英语板块：精读卡（ReadingCard）+ 其它（谚语等用 EntryDoc）；按日期折叠，今天展开 */
function EnglishBoard({ cfg, entries, onPatch }: { cfg: BoardCfg; entries: Entry[]; onPatch: (id: string, patch: Record<string, unknown>) => void }) {
  return (
    // 当天新加了内容才自己展开；平时让位给上面的新概念
    <Collapse
      title="之前的内容"
      count={entries.length}
      hint="短文、谚语、场景对话和批改过的练习"
      defaultOpen={entries.some((e) => e.entry_date === todayStr())}
    >
      <DateGroupedBoard
        entries={entries}
        cfg={cfg}
        renderItem={(e) =>
          e.kind === "精读文章" ? (
            <ReadingCard key={e.id} entry={e} accent={cfg.c.accent} onPatch={onPatch} />
          ) : (
            <EntryDoc key={e.id} entry={e} accent={cfg.c.accent} onPatch={onPatch} />
          )
        }
      />
    </Collapse>
  );
}

function AddEntryForm({ kinds, onAdd }: { kinds: string[]; onAdd: (k: string, t: string, b: string) => void }) {
  const [kind, setKind] = useState(kinds[0]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <div className="mb-4 rounded-xl border bg-muted/30 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-md border">
          {kinds.map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={cn("px-3 py-1 text-sm", kind === k ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
            >
              {k}
            </button>
          ))}
        </div>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题（可选）" className="min-w-40 flex-1" />
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="内容"
        className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary/40"
      />
      <div className="mt-2 flex justify-end">
        <Button size="sm" onClick={() => { if (title.trim() || body.trim()) { onAdd(kind, title.trim(), body.trim()); setTitle(""); setBody(""); } }}>
          <Plus className="size-4" /> 添加
        </Button>
      </div>
    </div>
  );
}
function Card() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    listAllEntries()
      .then((es) => setN(es.filter((e) => e.kind !== "note" && !["book", "movie", "project"].includes(e.board)).length))
      .catch(() => setN(0));
  }, []);
  return <p className="text-sm text-muted-foreground">{n === null ? "加载中…" : `共 ${n} 条`}</p>;
}

/* 复习要默的「原文」已移到 review.ts 的 reviewTarget(e, stage)——
   因为它现在跟「第几轮」有关（精读第 3 轮起只默背诵句），排程和取文得放一起。 */

/** 复习专用默写：总体默写 → 批改按句标错 → 逐句订正（默到词序全对才进下一句）
 *  → 全部订正后再总体默写 → 全对即「复习通过」。判对＝该句词序完全一致（忽略大小写/标点）。 */
function ReviewDictation({
  target,
  hint,
  hintLabel: hintCaption,
  passed,
  accent,
  onPass,
}: {
  target: string;
  /** 认出「这是哪一条」的提示（古诗＝标题作者、谚语＝中文、精读＝中文对照）。
   *  ⚠️ 不能不给：只给个空框她根本不知道要默什么（2026-07-29 修）。 */
  hint?: string;
  hintLabel?: string;
  passed: boolean;
  accent: string;
  /** 通过时回报这次默得难不难：wrong＝第一遍整篇错了几句，rounds＝默了几轮才全对 */
  onPass: (stats: { wrong: number; rounds: number }) => void;
}) {
  const sents = splitSents(target);
  const [phase, setPhase] = useState<"total" | "fix">("total");
  const [round, setRound] = useState(1);
  const [text, setText] = useState("");
  const [graded, setGraded] = useState(false);
  const [wrong, setWrong] = useState<number[]>([]); // sents 里还没订正对的句 index
  const [fixIdx, setFixIdx] = useState(0);
  const [fixText, setFixText] = useState("");
  const [fixWrong, setFixWrong] = useState(false);
  const [done, setDone] = useState(passed);
  /**
   * 复验范围＝**本轮订正过的那几句**的下标（全局下标，对应 sents）。
   *
   * ⚠️⚠️ 2026-08-21 改（Rosie：「有的错漏其实比较小，写错了没什么影响，但是订正后
   * 还要写全篇，耗时太久」）。原来订正完一律回到**默全文**且必须零错——于是
   * **复验成本跟文章长度成正比，跟她错了多少无关**：8 句的精读里错 6 个冠词/介词/三单，
   * 也要把 8 句重默一遍，而其中大半是她本来就写对的。
   *
   * ⚠️ 但**判定标准一个字都没放松**：她错的 for a walk / she walks / after the walk
   * 全是冠词、介词、三单，正好是 A2 阶段最该练的，判宽了等于放过她最需要的部分。
   * 所以改的是**范围**不是**尺度**——跟「精读第 3 轮起只默背诵句」(`isShortRound`)
   * 是同一个思路：**保持严格、压缩范围**。
   *
   * 空数组＝默全文（第 1 轮永远是全文，只有订正后的复验才缩范围）。
   */
  const [verifySents, setVerifySents] = useState<number[]>([]);
  /** 她主动选择「这一轮还是默全文」（想加深印象时用）。默认关＝只默订正过的那几句 */
  const [scopeAll, setScopeAll] = useState(false);
  // 第一遍整篇默写错了几句——存进复习记录当「难度」，用来回答
  // 「是真记牢了还是每次都在重新背」（只有日期答不了这个）
  const [firstWrong, setFirstWrong] = useState<number | null>(null);

  /** 这一轮实际要默的句子（全局下标）。第 1 轮＝全文；订正后的复验＝只默订正过的那几句 */
  const activeIdx =
    verifySents.length > 0 && !scopeAll ? verifySents : sents.map((_, i) => i);
  const partial = activeIdx.length < sents.length;

  function gradeTotal() {
    // 顺序查找对齐，不按位置——她敲的换行不该让写对的句子背锅。见 gradeSents 注释
    // ⚠️ 只拿 activeIdx 里那几句去比；返回的下标是 activeIdx 内部的位置，
    //    要映射回**全局**下标再存进 wrong，否则逐句订正会拎错句子。
    const bad = gradeSents(text, activeIdx.map((i) => sents[i])).map((k) => activeIdx[k]);
    setGraded(true);
    setWrong(bad);
    // 只记第一遍的错句数（后面几轮是订正后的复验，不代表记忆强度）
    const first = firstWrong ?? bad.length;
    if (firstWrong === null) setFirstWrong(bad.length);
    if (bad.length === 0) {
      setDone(true);
      onPass({ wrong: first, rounds: round });
    }
  }
  function submitFix() {
    const idx = wrong[fixIdx];
    if (!sentEq(fixText, sents[idx])) {
      setFixWrong(true);
      return;
    }
    if (fixIdx + 1 >= wrong.length) {
      // 全部订正完 → 回去复验。⚠️ 只复验**刚订正过的这几句**，不再默全文（见 verifySents 注释）
      setVerifySents(wrong);
      setScopeAll(false);
      setPhase("total");
      setText("");
      setGraded(false);
      setWrong([]);
      setRound((r) => r + 1);
    } else {
      setFixIdx(fixIdx + 1);
      setFixText("");
      setFixWrong(false);
    }
  }
  function redo() {
    setDone(false);
    setPhase("total");
    setRound(1);
    setText("");
    setGraded(false);
    setWrong([]);
    setFixIdx(0);
    setFixText("");
    setFixWrong(false);
    setFirstWrong(null);
    setVerifySents([]); // 重来一遍就是从全文开始
    setScopeAll(false);
  }

  if (done) {
    return (
      <div className="mt-2 rounded-lg border p-3" style={{ borderColor: "#10b98155", background: "#10b98110" }}>
        <p className="text-sm font-medium text-emerald-700">✓ 复习通过——今天已默到全对</p>
        <button onClick={redo} className="mt-2 rounded-md border px-2.5 py-1 text-xs hover:bg-accent">再默一遍</button>
      </div>
    );
  }

  if (phase === "fix") {
    const idx = wrong[fixIdx];
    return (
      <div className="mt-2 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
        {/* ⚠️ 「只写这一句」必须说在明处（2026-08-17 加）：她在这个框里默了整首诗，
            于是跟单句一比不相等、判错，而当时的红标又是无序集合、一个字都标不出来，
            界面等于说了「错了」却指不出错在哪（原话「这个我错哪了，我看一样啊」）。 */}
        <p className="mb-1 text-sm font-medium">
          订正第 {fixIdx + 1}/{wrong.length} 句
          <span className="text-red-600">（只写这一句）</span>
          <span className="font-normal text-muted-foreground">，默到字序/词序全对才进下一句</span>
        </p>
        <p className="mb-2 whitespace-pre-wrap rounded-md border p-2.5 text-sm leading-relaxed" style={{ background: accent + "10", borderColor: accent + "33" }}>
          {sents[idx]}
        </p>
        <textarea
          value={fixText}
          onChange={(e) => { setFixText(e.target.value); setFixWrong(false); }}
          placeholder="照着上面这句，默写一遍……"
          className="min-h-16 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40"
        />
        {fixWrong && (() => {
          // 「你写对了这一句，但把别的也写进来了」要单独说——这是她最容易踩的一种，
          // 只回一句「还没对」等于没说。判据：这一句能在她写的内容里按顺序整段找到，
          // 但她写的 token 明显更多。
          const mine = tokensOf(fixText);
          const need = tokensOf(sents[idx]);
          const extra = findSeq(mine, need, 0) >= 0 && mine.length > need.length;
          return (
            <div className="mt-1.5 text-sm">
              {extra ? (
                <span className="text-red-600">
                  这一句你写对了，但<b>这一步只要写这一句</b> —— 你还多写了 {mine.length - need.length} 个字/词
                  （看着像把整段都默进来了）。把多余的删掉再交。
                </span>
              ) : (
                <span className="text-red-600">还没对，再来一遍。</span>
              )}
              <DictReview answer={fixText} refText={sents[idx]} refLabel="正确" />
            </div>
          );
        })()}
        <div className="mt-2 flex justify-end">
          <Button size="sm" onClick={submitFix}>订正这句</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-lg border p-3" style={{ borderColor: accent + "55" }}>
      <p className="mb-2 text-sm font-medium">
        凭记忆默写{round > 1 ? `（第 ${round} 轮 · 订正后复验）` : ""}
      </p>
      {/* 复验范围提示 + 让她能主动改成默全文（2026-08-21）。
          默认只复验刚订正过的那几句——原来一律默全文，成本跟文章长度成正比、
          跟她错多少无关，8 句里错 6 个小词也要重默 8 句。 */}
      {verifySents.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted px-2.5 py-2 text-xs">
          {partial ? (
            <span>
              这一轮<b className="text-foreground">只默你刚订正过的 {verifySents.length} 句</b>
              （原文第 {verifySents.map((i) => i + 1).join("、")} 句），按顺序连着写就行
            </span>
          ) : (
            <span>这一轮默<b className="text-foreground">整篇</b></span>
          )}
          <button
            onClick={() => {
              setScopeAll((v) => !v);
              setText("");
              setGraded(false);
            }}
            className="ml-auto rounded-md border bg-card px-2 py-0.5 hover:bg-accent"
          >
            {scopeAll ? `→ 只默那 ${verifySents.length} 句` : "→ 改成默整篇"}
          </button>
        </div>
      )}
      {/* 提示：告诉她默哪一条，但不给答案。古诗给标题作者、谚语给中文、精读给中文对照 */}
      {hint && (
        <div
          className="mb-2 rounded-md border p-2.5"
          style={{ background: accent + "0e", borderColor: accent + "33" }}
        >
          <p className="mb-0.5 text-[11px]" style={{ color: accent }}>
            {hintCaption ?? "提示"}
          </p>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{hint}</p>
        </div>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="在这里默写（对着上面的提示，别看原文）……"
        className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus:ring-1 focus:ring-primary/40"
      />
      {graded && wrong.length > 0 && (
        <div className="mt-2 text-sm">
          <p className="mb-1 text-red-600">
            有 {wrong.length} 句没对，逐句订正一下。
            {partial && <span className="text-muted-foreground">（这一轮只算那 {activeIdx.length} 句）</span>}
          </p>
          {/* ⚠️ 部分复验时参考原文只能给**这一轮要默的那几句**——给整篇的话，
              没被要求默的句子会全被标红（红＝漏写），看着像错了一片。 */}
          <DictReview answer={text} refText={activeIdx.map((i) => sents[i]).join(" ")} />
        </div>
      )}
      <div className="mt-2 flex justify-end gap-2">
        {!graded ? (
          <Button size="sm" onClick={gradeTotal}>批改</Button>
        ) : wrong.length > 0 ? (
          <Button size="sm" onClick={() => { setPhase("fix"); setFixIdx(0); setFixText(""); setFixWrong(false); }}>
            去逐句订正（{wrong.length}）
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** 接下来几天排着的复习，一行小字 */
function UpcomingLine({ entries, today }: { entries: Entry[]; today: string }) {
  const upcoming = upcomingByDate(entries, today);
  const days = Object.keys(upcoming).sort().slice(0, 4);
  if (days.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      接下来：{days.map((d) => `${formatDateCn(d)} ${upcoming[d]} 条`).join("　·　")}
    </p>
  );
}

/** 复习板块：按「学完后第 1/3/7/15/30 天」的间隔，把以前学的古诗 + 英语精读排回来重默
 *  （旧版只拉昨天，过一天就再也不出现）。逐句订正闭环，默到全对才算通过；
 *  通过即把今天记进 meta.revs，自动推进到下一个间隔，五轮走完＝记牢了。 */
function ReviewBoard({
  entries,
  onPass,
  onWordPass,
}: {
  entries: Entry[];
  onPass: (id: string, stats: { wrong: number; rounds: number; fail?: boolean }) => void;
  onWordPass: (card: WordCard, stats: { wrong: number; rounds: number }) => void;
}) {
  const today = todayStr();
  const acc = (k: Board) => BOARDS.find((b) => b.key === k)!.c.accent;
  /**
   * 默到全对的条目**直接从列表消失**（2026-07-29 Rosie：「我默写全对那就应该算完成复习了，
   * 就从复习里消失了，现在是全对也还在里面，这不对呀」）。
   *
   * ⚠️ 原来是反着做的：怕「通过后卡片立刻被抽走」很跳，所以用 justPassed 把它留在页面上
   * 显示「✓ 通过 · 下次 X 月 X 日」。方向错了——列表是**待办**，做完就该清掉，
   * 留着反而看不出还剩几条。确认感改由下面这行绿字承担：条目走了，但「刚过了哪几条、
   * 下次什么时候」还看得见。
   */
  const [passedNow, setPassedNow] = useState<{ id: string; label: string; due: string }[]>([]);
  /**
   * 这一轮里答错过的条目 id（答错顺序）——**它们排到列表最末尾**，别的题做完再回来答。
   *
   * ⚠️ 2026-10-28 加，她拍板的那档。为什么不是原地重答：答错后紧接着照抄一遍答案
   * 几乎不产生记忆（那是抄写不是提取）。隔几道题再问一次才是真的在考"记住了没有"。
   * 卡片的 key 是 e.id、顺序变了组件不会重挂载，所以它自己的「我刚才答错过」状态留得住。
   */
  const [missed, setMissed] = useState<string[]>([]);
  /** 今天的额度做完之后她主动要的加餐条数（「再来 5 条」）。只活在这一页，刷新归零 */
  const [extra, setExtra] = useState(0);
  // 封顶后的今日队列（见 review.ts 的 reviewQueue）；到期但没排进今天的在 q.deferred
  const q = reviewQueue(entries, today, extra);
  const items = q.shown
    .slice()
    .sort((a, b) => {
      const ia = missed.indexOf(a.id), ib = missed.indexOf(b.id);
      // 没答错过的排前面；都答错过的按答错先后排
      return (ia < 0 ? -1 : ia) - (ib < 0 ? -1 : ib);
    });

  /** 刚过了哪几条（条目已从列表移除，这行是唯一的完成反馈） */
  const passedLine =
    passedNow.length > 0 ? (
      <p className="text-sm text-emerald-700">
        ✓ 刚默完 <span className="font-medium">{passedNow.length}</span> 条：
        {passedNow.map((p) => `${p.label}${p.due ? `（下次 ${p.due}）` : "（五次走完·记牢了）"}`).join("　·　")}
      </p>
    ) : null;

  if (items.length === 0) {
    return (
      <div>
        {/* 单词队列独立于条目队列——条目都复习完了单词也可能还有 */}
        <WordReview entries={entries} onPass={onWordPass} />
        <div className="space-y-2 py-10 text-sm text-muted-foreground">
          <p className="font-medium text-emerald-700">
            {q.deferred > 0
              ? `今天这 ${q.passedToday} 条复习完了 🎉`
              : passedNow.length > 0 ? "今天的复习都默完了 🎉" : "今天没有到期的条目复习 🎉"}
          </p>
          {passedLine}
          {q.deferred > 0 && (
            <p>
              攒下的还有 {q.deferred} 条，已经排到后面几天，明天再来就行。{" "}
              <button onClick={() => setExtra((n) => n + 5)} className="text-primary hover:underline">
                还有力气，再来 5 条
              </button>
            </p>
          )}
          <p>
            每默过一次，下次就隔 {REVIEW_GAPS.join("/")} 天再来（越往后越疏）——古诗、英语精读、
            英语谚语、成语都会回到这里，五次全对就算记牢了。
          </p>
          <UpcomingLine entries={entries} today={today} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <WordReview entries={entries} onPass={onWordPass} />
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          今天要复习 <span className="font-medium text-foreground">{items.length}</span> 条：
          整篇默一遍→批改→把写错的句子一句句订正到全对→再整篇默一遍全对，才算通过。
        </p>
        {q.deferred > 0 && (
          <p className="text-sm text-muted-foreground">
            攒下来的不用一次还清：每天最多排 {REVIEW_DAILY_CAP} 条，另外 {q.deferred} 条自动顺延到后面几天。
          </p>
        )}
        {passedLine}
        <UpcomingLine entries={entries} today={today} />
      </div>
      {items.map((e) => {
        // 列表里只剩「今天还没过」的，所以这一轮就是第 stage+1 次、原文按 stage 取
        const stage = reviewStage(e);
        const nth = stage + 1;
        const short = isShortRound(e, stage);
        const over = overdueDays(e, today);
        return (
          <div key={e.id} className={CARD}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full px-2 py-0.5 text-xs" style={{ background: acc(e.board) + "22", color: acc(e.board) }}>
                {reviewKindOf(e)?.label ?? "复习"}
              </span>
              {short && (
                <span
                  className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground"
                  title="精读第 3 轮起只默背诵句——全文默一次要 8-9 分钟，五轮全默扛不住"
                >
                  只默背诵句
                </span>
              )}
              {/* ⚠️ recall 型（成语）的标题**就是答案**（「成语 · 韦编三绝」），不能显示——
                  2026-07-29 Rosie 发现答案写在题目上方。答对后卡片就走了，所以这里只藏不放。 */}
              {e.title &&
                (reviewKindOf(e)?.mode !== "recall" ? (
                  <span className="text-sm font-medium">{e.title}</span>
                ) : (
                  <span className="text-sm text-muted-foreground">（答对了才显示是哪个）</span>
                ))}
              <span className="text-xs text-muted-foreground">
                第 {nth}/{REVIEW_GAPS.length} 次{e.entry_date ? ` · 学于 ${formatDateCn(e.entry_date)}` : ""}
              </span>
              {/* 在还积压时不显示：38 条每条挂一个「晚了 47 天」只会劝退，见 REVIEW_DAILY_CAP */}
              {over > 0 && !q.backlog && (
                <span
                  className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700"
                  title="上次之后该复习的那天没打开，攒下来了。今天默过就顺延，不会一直逾期"
                >
                  晚了 {over} 天
                </span>
              )}
              <span className="ml-auto shrink-0 rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">
                默到全对算复习过
              </span>
            </div>
            {/* 完整复习曲线：五次各自的状态 + 历次难度明细 */}
            <ReviewTrack entry={e} accent={acc(e.board)} />
            {/* 两种复习形式：默写型走 ReviewDictation，成语这类 recall 型走 ReviewQuiz */}
            {(() => {
              const pass = (stats: { wrong: number; rounds: number; fail?: boolean }) => {
                // 记一行「刚默完」再上报——上报后这条就不再到期、卡片会从列表消失，
                // 所以完成反馈得先留下来（label 对成语用标题，此时已经可以露答案了）
                // ⚠️ 答错过（fail）的那条级数清零 ⇒ 下次就是 REVIEW_GAPS[0]＝明天，
                //    别拿 stage+1 去算，不然这行绿字会报一个它自己都不信的日期
                const nextStage = stats.fail ? 0 : stage + 1;
                const nextD = addDays(today, REVIEW_GAPS[nextStage] ?? 0);
                setPassedNow((p) =>
                  p.some((x) => x.id === e.id)
                    ? p
                    : [
                        ...p,
                        {
                          id: e.id,
                          label: e.title || reviewKindOf(e)?.label || "这条",
                          due: nextStage >= REVIEW_GAPS.length ? "" : formatDateCn(nextD),
                        },
                      ],
                );
                onPass(e.id, stats);
              };
              if (reviewKindOf(e)?.mode === "recall") {
                const card = recallCard(e);
                if (!card) return null;
                return (
                  <ReviewQuiz
                    prompt={card.prompt}
                    answer={card.answer}
                    passed={false}
                    accent={acc(e.board)}
                    onPass={pass}
                    onMiss={() => setMissed((m) => (m.includes(e.id) ? m : [...m, e.id]))}
                  />
                );
              }
              return (
                <ReviewDictation
                  target={reviewTarget(e, stage)}
                  hint={reviewHint(e)}
                  hintLabel={hintLabel(e)}
                  passed={false}
                  accent={acc(e.board)}
                  onPass={pass}
                />
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}

/**
 * 答案集里的一张卡（2026-12-22）：收起时只露「分数 + 一句话心法」，点开才是整份批改。
 *
 * **为什么默认只给心法**：这一页是面试前拿来快速扫的，27 份批改全文加起来四万字，
 * 全摊开等于没有索引。心法是每份批改里我已经替她压好的那一句，扫心法、看到眼生的再点开。
 *
 * ⚠️ 顶层组件（不嵌在 AnswerBook 里）——同全站那条规矩，嵌套定义会在父组件重渲染时被卸载重挂。
 * ⚠️ 标题行是一整个 <button>，所以心法和批改正文**必须在它外面**：RichText 会把 [[术语]]
 *   渲染成 <button>，套进去就是 button 里嵌 button。
 */
function AnswerCard({ a, open, onToggle, onRedo }: { a: Answer; open: boolean; onToggle: () => void; onRedo: () => void }) {
  const [term, setTerm] = useState<string | null>(null);
  const cfg = BOARDS.find((b) => b.key === a.entry.board);
  const pal = cfg?.c ?? BLUE_MAIN;
  return (
    <div className={CARD}>
      {/* 同 EntryDoc 标题行：窄屏必须能折，标题给 min-w 兜底，别写裸的 min-w-0 flex-1 */}
      <button onClick={onToggle} className="flex w-full flex-wrap items-center gap-2 text-left">
        {open ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
        <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={{ background: pal.accent + "22", color: pal.sub }}>
          {cfg?.name ?? a.entry.board}
          {a.entry.kind ? ` · ${a.entry.kind}` : ""}
        </span>
        {/* 窄屏：标题独占第二行（order-last + basis-full），标签和日期分数留在第一行；
            不这样的话 375px 上标题被标签挤成四个字一行的窄条（2026-12-22 线上实看到的） */}
        <span className={cn(READ_TITLE, "order-last min-w-[7rem] flex-1 basis-full sm:order-none sm:basis-0")}>{a.entry.title ?? "（无标题）"}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {a.entry.entry_date}
          {a.grade && (
            <span className="rounded-full border px-2 py-0.5 text-sm font-semibold" style={{ borderColor: pal.accent, color: pal.text }}>
              {a.grade}
            </span>
          )}
        </span>
      </button>
      {!open && a.maxim && (
        <p className={cn("mt-2 whitespace-pre-wrap text-foreground/90", READ_BODY)}>
          <RichText text={plainMaxim(a.maxim)} accent={pal.accent} term={term} setTerm={setTerm} />
        </p>
      )}
      {open && (
        <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: pal.accent, background: pal.accent + "0e" }}>
          <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>
            <RichText text={a.homework} accent={pal.accent} term={term} setTerm={setTerm} />
          </p>
        </div>
      )}
      {/* 重做记录只在展开时给（新的在前）：收起状态是拿来扫心法的，不往里塞长文 */}
      {open && a.redos.length > 0 && (
        <div className="mt-3 space-y-2">
          {a.redos
            .slice()
            .reverse()
            .map((r, i) => (
              <div key={`${r.on}-${i}`} className={SUBCARD}>
                <p className="mb-1 text-xs font-medium" style={{ color: pal.sub }}>重做 · {r.on}</p>
                <p className={cn("whitespace-pre-wrap text-foreground/90", READ_BODY)}>{r.text}</p>
                {r.fb && (
                  <p className={cn("mt-2 whitespace-pre-wrap border-t pt-2 text-foreground/90", READ_BODY)}>
                    <RichText text={r.fb} accent={pal.accent} term={term} setTerm={setTerm} />
                  </p>
                )}
              </div>
            ))}
        </div>
      )}
      {/* 重做入口：独立一行放在标题按钮外面（标题行是整个 <button>，不能再套按钮） */}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <button
          onClick={onRedo}
          className="shrink-0 rounded-full border px-2.5 py-0.5 transition-colors hover:bg-accent"
          style={{ borderColor: pal.accent + "88", color: pal.sub }}
        >
          遮住再答一遍
        </button>
        <span>{a.redos.length > 0 ? `重做过 ${a.redos.length} 次 · 最近 ${a.redos[a.redos.length - 1].on}` : "只答过一次"}</span>
      </div>
      {term && a.glossary[term] && (
        <div className={cn("mt-2 rounded-md border p-2.5", READ_BODY)} style={{ borderColor: pal.accent + "55", background: pal.accent + "0e" }}>
          <p className="mb-1 font-medium" style={{ color: pal.accent }}>{term}</p>
          <p className="whitespace-pre-wrap text-foreground/85">{a.glossary[term]}</p>
        </div>
      )}
    </div>
  );
}

/**
 * 答案集（`#/study-log/answers[/<板块>]`）：所有被批改过的作业，新的在前，可按板块筛。
 * 数据全部来自 `answers.ts` 的 `listAnswers`（只读各条目的 meta.homework，不复制）。
 *
 * ⚠️ 筛选是「换页」级别的状态 ⇒ 进 hash 子路径（铁律 3），由 Page 传进来；
 *   「展开了哪一张」只是页内手风琴，留在组件 state 里。
 */
function AnswerBook({
  entries,
  filter,
  onFilter,
  onRedo,
}: {
  entries: Entry[];
  filter: string | null;
  onFilter: (b: string | null) => void;
  onRedo: (id: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const answers = listAnswers(entries);
  if (answers.length === 0) {
    return <p className="text-sm text-muted-foreground">还没有批改过的作业。做完一道题把答案发给 Claude，批改写回来之后会出现在这里。</p>;
  }
  // 只列出「真有批改」的板块；URL 里带了个没有批改的板块就当没筛
  const boards = BOARDS.filter((b) => answers.some((a) => a.entry.board === b.key));
  const active = filter && boards.some((b) => b.key === filter) ? filter : null;
  const shown = active ? answers.filter((a) => a.entry.board === active) : answers;
  const redone = answers.filter((a) => a.redos.length > 0).length;
  const chip = "rounded-full border px-3 py-1 text-sm transition-colors";
  const on = { background: BLUE_MAIN.bg, borderColor: BLUE_MAIN.accent, color: BLUE_MAIN.text };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => onFilter(null)} className={chip} style={active === null ? on : undefined}>
          全部 {answers.length}
        </button>
        {boards.map((b) => (
          <button key={b.key} onClick={() => onFilter(b.key)} className={chip} style={active === b.key ? on : undefined}>
            {b.name} {answers.filter((a) => a.entry.board === b.key).length}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        每张卡先给那份批改的一句话心法，点标题看完整批改。想练表达就点「遮住再答一遍」：只留题目重写，写完再对照。
        {redone > 0 && ` ${answers.length} 道里重做过 ${redone} 道。`}
      </p>
      {shown.map((a) => (
        <AnswerCard
          key={a.entry.id}
          a={a}
          open={openId === a.entry.id}
          onToggle={() => setOpenId(openId === a.entry.id ? null : a.entry.id)}
          onRedo={() => onRedo(a.entry.id)}
        />
      ))}
    </div>
  );
}

/**
 * 重做草稿存在这台设备的 localStorage 里（key 带条目 id）。
 * ⚠️ 不能只放组件 state：云同步拉到新数据会 `key={syncTick}` 整个视图重挂，
 *   一段写了十分钟的回答就没了；刷新、误触后退也一样。提交后清掉。
 * ⚠️ 草稿**不进云端**（没提交的半成品没必要跨设备），提交的那一版才写进 meta.redo。
 */
const redoDraftKey = (id: string) => `pwt-redo-draft:${id}`;
function readRedoDraft(id: string): string {
  try {
    return localStorage.getItem(redoDraftKey(id)) ?? "";
  } catch {
    return "";
  }
}
function writeRedoDraft(id: string, v: string) {
  try {
    if (v) localStorage.setItem(redoDraftKey(id), v);
    else localStorage.removeItem(redoDraftKey(id));
  } catch {
    /* 存不下（隐私模式／配额满）就只留在内存里，不影响她继续写 */
  }
}

/**
 * 遮住重做（`#/study-log/redo/<条目id>[/done]`，2026-12-23）。
 *
 * 两个阶段，**阶段在 URL 里**（铁律 3，刷新不丢）：
 *  - 写：左边题目（条目正文原样），右边输入框；当时的回答、批改、示范改写一概不出现。
 *  - 对照（`/done`）：左边这次写的，右边当时的整份批改。
 *
 * ⚠️ 「题目」＝条目的 body 原样。各板块的题目小节名并不统一（今天的题／轮到你／今天的思考题／
 *   没有小节名），所以**不去抽「题目那一节」**——抽错了就是她对着半道题答。
 * ⚠️ 顶层组件（含 textarea，嵌进 Page 会每敲一字失焦）。调用方用 `key={条目id}` 保证换题时草稿重读。
 * ⚠️ 调用方必须等库读完才渲染它（草稿只取一次初值，同全站草稿型输入那条规矩）。
 */
function RedoPage({
  a,
  done,
  onSave,
  onAgain,
  onBack,
}: {
  a: Answer;
  done: boolean;
  onSave: (text: string) => void;
  onAgain: () => void;
  onBack: () => void;
}) {
  const [term, setTerm] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => readRedoDraft(a.entry.id));
  const cfg = BOARDS.find((b) => b.key === a.entry.board);
  const pal = cfg?.c ?? BLUE_MAIN;
  const last = a.redos.length > 0 ? a.redos[a.redos.length - 1] : null;
  // 带着 /done 进来但一版都没有（手敲的 URL）⇒ 当成还没写
  const compare = done && last !== null;
  const label = "mb-1.5 text-xs font-medium";
  const body = cn("whitespace-pre-wrap text-foreground/90", READ_BODY);

  function submit() {
    const v = draft.trim();
    if (!v) return;
    writeRedoDraft(a.entry.id, "");
    setDraft("");
    setTerm(null);
    onSave(v);
  }

  const gloss =
    term && a.glossary[term] ? (
      <div className={cn("mt-2 rounded-md border p-2.5", READ_BODY)} style={{ borderColor: pal.accent + "55", background: pal.accent + "0e" }}>
        <p className="mb-1 font-medium" style={{ color: pal.accent }}>{term}</p>
        <p className="whitespace-pre-wrap text-foreground/85">{a.glossary[term]}</p>
      </div>
    ) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 rounded-full px-2 py-0.5 text-xs" style={{ background: pal.accent + "22", color: pal.sub }}>
          {cfg?.name ?? a.entry.board}
          {a.entry.kind ? ` · ${a.entry.kind}` : ""}
        </span>
        <span className={cn(READ_TITLE, "order-last min-w-[7rem] flex-1 basis-full sm:order-none sm:basis-0")}>{a.entry.title ?? "（无标题）"}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {a.entry.entry_date}
          {a.grade && <span>当时 {a.grade}</span>}
        </span>
      </div>

      {compare && last ? (
        <div className={cn(TWO_COL, "items-start gap-4")}>
          <div className={cn(CARD, "min-w-0")}>
            <p className={label} style={{ color: pal.accent }}>这次写的 · {last.on}</p>
            <p className={body}>{last.text}</p>
            {last.fb && (
              <div className="mt-3 rounded-lg border-l-4 p-3" style={{ borderColor: pal.accent, background: pal.accent + "0e" }}>
                <p className={label} style={{ color: pal.accent }}>Claude 的点评</p>
                <p className={body}>
                  <RichText text={last.fb} accent={pal.accent} term={term} setTerm={setTerm} />
                </p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button onClick={onBack} className="rounded-md px-3 py-1.5 text-sm text-primary-foreground" style={{ background: pal.accent }}>
                回答案集
              </button>
              <button onClick={onAgain} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">
                再答一遍
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">想让 Claude 批这一版：跟他说「批一下我重做的这道」就行，这里写的他读得到。</p>
          </div>
          <div className={cn(CARD, "min-w-0")}>
            <p className={label} style={{ color: pal.accent }}>当时的回答和批改{a.grade ? ` · ${a.grade}` : ""}</p>
            <p className={body}>
              <RichText text={a.homework} accent={pal.accent} term={term} setTerm={setTerm} />
            </p>
            {gloss}
          </div>
        </div>
      ) : (
        <div className={cn(TWO_COL, "items-start gap-4")}>
          <div className={cn(CARD, "min-w-0")}>
            <p className={label} style={{ color: pal.accent }}>题目和当时的材料</p>
            {a.entry.body ? (
              <p className={body}>
                <RichText text={a.entry.body} accent={pal.accent} term={term} setTerm={setTerm} />
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">这条没有正文，照标题答。</p>
            )}
            {gloss}
          </div>
          {/* 宽屏：输入框吸在右栏顶上，左边题目再长也不用来回滚；窄屏：排在题目下面 */}
          <div className={cn(CARD, "min-w-0 lg:sticky lg:top-4")}>
            <p className={label} style={{ color: pal.accent }}>再答一遍</p>
            <p className="mb-2 text-sm text-muted-foreground">
              当时的回答、批改和示范改写都先遮着，写完再对照。
              {last && ` 这道重做过 ${a.redos.length} 次，最近 ${last.on}。`}
            </p>
            <textarea
              rows={12}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                writeRedoDraft(a.entry.id, e.target.value);
              }}
              placeholder="不翻旧答案，按现在的理解重新写一遍…"
              className={cn("w-full resize-y rounded-lg border p-2.5 outline-none", READ_BODY)}
              style={{ borderColor: pal.accent + "66", background: pal.accent + "08" }}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={submit}
                disabled={!draft.trim()}
                className="rounded-md px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-40"
                style={{ background: pal.accent }}
              >
                写完了，对照
              </button>
              <span className="text-xs text-muted-foreground">草稿自动存在这台设备上，刷新不丢</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 合法板块 key（含不进 BOARDS 的复习） */
const BOARD_KEYS: string[] = [...BOARDS.map((b) => b.key), "review"];

function Page() {
  const [all, setAll] = useState<Entry[]>([]);
  // 答案集是带着子路径直接进来的页：库没读完前不能把「空」当成「没有批改」渲染出去
  const [loaded, setLoaded] = useState(false);
  // 在用的板块（其余的折叠起来，见 boards.ts）
  const [active, setActive] = useState<Set<Board>>(() => new Set(CORE_BOARDS));
  // 位置全进 URL：#/study-log/<板块>，书籍再多一段 #/study-log/book/<书id>
  // ——板块和「翻开的那本书」刷新都不丢（她原话：老是一刷新就回外面了）
  const [sub, nav] = useSubPath("study-log");
  const board = BOARD_KEYS.includes(sub[0]) ? (sub[0] as Board) : null;
  // 答案集不是板块（不进 BOARD_KEYS / Board 类型），单独一个子路径：#/study-log/answers[/<板块>]
  const isAnswers = sub[0] === "answers";
  // 遮住重做：#/study-log/redo/<条目id>[/done]，同样不是板块
  const isRedo = sub[0] === "redo";

  const setBoard = useCallback(
    (b: Board | null) => nav(b ? [b] : []),
    [nav],
  );

  const reload = useCallback(() => {
    // 两样一起读完再渲染：先出题目后出「在用板块」会让复习条数闪一下
    Promise.all([listAllEntries(), getActiveBoards().catch(() => new Set<Board>(CORE_BOARDS))]).then(([a, act]) => {
      setAll(a);
      setActive(act);
      setLoaded(true);
    });
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);

  const cfg = board ? (board === "review" ? REVIEW_CFG : BOARDS.find((b) => b.key === board)!) : null;
  const rvToday = todayStr();
  // 复习待办数：**今天排给她的**条数（封顶之后的，见 reviewQueue），不是全部到期数；通过一条即减一
  // 收起来的板块不排复习（inUse），恢复之后自动回来
  const used = inUse(all, active);
  const reviewCount = reviewQueue(used, rvToday).shown.length;
  // 单词是另一条队列（进度存在精读条目的 meta.wordSrs 里），按钮上分开显示
  const wordDue = dueWords(all, rvToday).length;
  // 答案集入口上的数字：被批改过的条目数（单一来源 listAnswers，别在这儿另数一遍）
  const answerCount = listAnswers(all).length;
  // 重做的是哪一道：只能是「有批改」的条目（没批改就没有可对照的东西）
  const redoAnswer = isRedo ? (listAnswers(all).find((a) => a.entry.id === sub[1]) ?? null) : null;

  async function addLearning(kind: string, title: string, body: string) {
    const e = await createEntry({ board: board!, kind, entry_date: todayStr(), title, body });
    setAll((a) => [e, ...a]);
  }
  /* addBook / addMovie / addNote 已随书影一起搬去 `modules/bookshelf`（2026-09-01）。
     数据还在同一张 study_entries 表里，只是入口独立了。 */
  /** patch: 特殊键 __body 写 body 列；其余并进 meta（status/finish_date 特判） */
  async function patchEntry(id: string, patch: Record<string, unknown>) {
    const cur = all.find((e) => e.id === id);
    if (!cur) return;
    const dbPatch: Record<string, unknown> = {};
    const metaPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (k === "__body") dbPatch.body = v;
      else if (k === "status") dbPatch.status = v;
      else metaPatch[k] = v;
    }
    if (Object.keys(metaPatch).length > 0) {
      /**
       * 记下「哪天做完的」（`meta.doneOn`）——今日进度按它归属，见 todayProgress。
       * ⚠️ 判据是**完成状态是否由未完成翻成完成**，而不是"有没有点标看完"：
       * 这样三种完成方式（手动标看完 / 默写够遍数 / 交作业被批改）全都自动记上日期，
       * 不用在每个入口各写一遍（漏一个就会有条目永远算不进当天进度）。
       * 取消完成时清掉它，免得下次重新完成还挂着旧日期。
       */
      const probe = entryDone({ ...cur, meta: withMeta(cur, metaPatch) });
      if (!entryDone(cur) && probe) metaPatch.doneOn = todayStr();
      else if (entryDone(cur) && !probe) metaPatch.doneOn = null;
      dbPatch.meta = withMeta(cur, metaPatch);
    }
    setAll((a) => a.map((e) => (e.id === id ? { ...e, ...("body" in dbPatch ? { body: dbPatch.body as string } : {}), ...("status" in dbPatch ? { status: dbPatch.status as string } : {}), ...("meta" in dbPatch ? { meta: dbPatch.meta as string } : {}) } : e)));
    await updateEntry(id, dbPatch);
  }
  /* del() 也随书影搬去了 bookshelf——日日学这边的条目是我推进来的、只读不删
     （EntryDoc 刻意「只展示不可删，防误删」），所以这里不再需要删除函数。 */

  const boardEntries = board ? all.filter((e) => e.board === board) : [];
  // 板块页头部的圆环统计（2026-09-19 Rosie：「每个科目的主界面里都有一个圆环进度统计」）：
  // 环＝累计看完/全部（今日的环首页格子上已经有，这里给纵深），旁注今日进度
  const boardReal = boardEntries.filter((e) => e.kind !== "note");
  const boardDone = boardReal.filter(entryDone).length;
  // 同首页格子共用一套口径（按标完的日子归属，含补完的欠账），见 todayProgress
  const boardTp = todayProgress(boardReal, todayStr());

  return (
    <div className={PAGE}>
      {/* ⚠️ 窄屏要能折，否则「产品经理」这种四字标题会被 hint 和右边的环挤成竖排 */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {/* 返回顶层只调 setBoard(null)：nav([]) 一次把板块和书 id 一起清掉。
            别再补 setOpenBookId(null)，那会 nav(["book"]) 反而跳进书籍板块。 */}
        {(board || isAnswers) && (
          <button onClick={() => setBoard(null)} className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> 日日学
          </button>
        )}
        {isRedo && (
          <button onClick={() => nav(["answers"])} className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> 答案集
          </button>
        )}
        <h1 className="shrink-0 text-2xl font-semibold" style={{ color: isAnswers || isRedo ? BLUE_MAIN.text : cfg?.c.text }}>
          {isRedo ? "遮住重做" : isAnswers ? "答案集" : cfg ? cfg.name : "日日学"}
        </h1>
        {isAnswers && <span className="hidden text-sm text-muted-foreground sm:inline">批改过的作业都在这里，面试前翻这一页</span>}
        {/* hint 是一次性的说明，手机上让位给标题和进度环 */}
        {cfg && <span className="hidden text-sm text-muted-foreground sm:inline">{cfg.hint}</span>}
        {board && board !== "review" && board !== "code" && board !== "english" && cfg && (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <ProgressRing done={boardDone} total={boardReal.length} accent={cfg.c.accent} />
            <span className="text-xs leading-snug" style={{ color: cfg.c.sub }}>
              累计看完
              <br />
              今日 {boardTp.total > 0 ? `${boardTp.done}/${boardTp.total}` : "无新内容"}
              {boardTp.backfilled > 0 && (
                <>
                  <br />
                  补旧 {boardTp.backfilled}
                </>
              )}
            </span>
          </span>
        )}
        {!board && !isAnswers && !isRedo && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
          {answerCount > 0 && (
            <button
              onClick={() => nav(["answers"])}
              className="flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-sm transition-colors"
              style={{ borderColor: BLUE_MAIN.accent, color: BLUE_MAIN.text, background: BLUE_MAIN.bg }}
              title="所有被批改过的作业：分数 + 一句话心法，点开看完整批改"
            >
              <PenLine className="size-4" /> 答案集 ({answerCount})
            </button>
          )}
          <button
            onClick={() => setBoard("review")}
            className="flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-sm transition-colors"
            style={{ borderColor: REVIEW_CFG.c.accent, color: REVIEW_CFG.c.text, background: REVIEW_CFG.c.bg }}
            title="按 1/2/4/8/15 天间隔复习在用的板块，收起来的不排"
          >
            <RotateCcw className="size-4" /> 复习
            {reviewCount > 0 || wordDue > 0
              ? ` (${[reviewCount > 0 && `${reviewCount} 条`, wordDue > 0 && `${wordDue} 词`]
                  .filter(Boolean)
                  .join(" · ")})`
              : ""}
          </button>
          </span>
        )}
      </div>

      {!board && !isAnswers && !isRedo && (
        <Landing
          entries={all}
          active={active}
          onOpen={setBoard}
          onToggle={(b, on) => {
            const next = new Set(active);
            if (on) next.add(b);
            else next.delete(b);
            setActive(next);
            void setBoardActive(b, on);
          }}
        />
      )}

      {board === "code" && (
        <CodeBoard
          entries={all}
          loaded={loaded}
          openId={sub[1] ?? null}
          onOpen={(id) => nav(id ? ["code", id] : ["code"])}
          onSaved={(id, p) => setAll((a) => a.map((e) => (e.id === id ? { ...e, ...p } : e)))}
        />
      )}

      {isAnswers &&
        (loaded ? (
          <AnswerBook
            entries={all}
            filter={sub[1] ?? null}
            onFilter={(b) => nav(b ? ["answers", b] : ["answers"])}
            onRedo={(id) => nav(["redo", id])}
          />
        ) : (
          <p className="text-sm text-muted-foreground">加载中…</p>
        ))}

      {isRedo &&
        (!loaded ? (
          <p className="text-sm text-muted-foreground">加载中…</p>
        ) : redoAnswer ? (
          <RedoPage
            key={redoAnswer.entry.id}
            a={redoAnswer}
            done={sub[2] === "done"}
            onSave={(text) => {
              patchEntry(redoAnswer.entry.id, redoPatch(redoAnswer.entry, text, todayStr()));
              nav(["redo", redoAnswer.entry.id, "done"]);
            }}
            onAgain={() => nav(["redo", redoAnswer.entry.id])}
            onBack={() => nav(["answers"])}
          />
        ) : (
          <p className="text-sm text-muted-foreground">这条还没有批改过的作业，没法重做。回答案集挑一道。</p>
        ))}

      {board === "review" && (
        <ReviewBoard
          entries={used}
          onPass={(id, stats) => {
            const e = all.find((x) => x.id === id);
            if (e) patchEntry(id, passPatch(e, rvToday, stats));
          }}
          onWordPass={(card, stats) => {
            // 单词进度写回它所属精读条目的 meta.wordSrs（不建新表）。
            // 必须用最新的 all 里那条重算——同一条目的多个词会连着过，
            // 每次都要基于上一次叠加后的 wordSrs。
            const e = all.find((x) => x.id === card.entryId);
            if (!e) return;
            const patch = wordPassPatch(e, card.en, rvToday, stats);
            if (Object.keys(patch).length > 0) patchEntry(card.entryId, patch);
          }}
        />
      )}

      {board === "english" && cfg && (
        <div className="space-y-6">
          <NceBoard
            entries={all}
            loaded={loaded}
            openId={sub[1] ?? null}
            doing={sub[2] === "do"}
            onNav={(id, doing) => nav(id ? (doing ? ["english", id, "do"] : ["english", id]) : ["english"])}
            onSaved={(id, p) => setAll((a) => a.map((e) => (e.id === id ? { ...e, ...p } : e)))}
          />
          {!sub[1] && loaded && <EnglishBoard cfg={cfg} entries={boardEntries.filter((e) => e.kind !== "note" && e.kind !== NCE_KIND)} onPatch={patchEntry} />}
        </div>
      )}

      {board && cfg && (board === "chinese" || board === "ai" || board === "history" || board === "finance" || board === "pm" || board === "fde" || board === "psych" || board === "philo" || board === "misc") && (
        <LearningBoard cfg={cfg} entries={boardEntries.filter((e) => e.kind !== "note")} onAdd={addLearning} onPatch={patchEntry} />
      )}

      {/* 书籍/电影的渲染分支已搬去 `modules/bookshelf`（2026-09-01）。
          ⚠️ 如果哪天要把它们搬回来，记得 BOARD_KEYS 也要加回 book/movie——
          现在带 `#/study-log/book` 进来会因为 BOARD_KEYS 不含它而落回首页，这是对的。 */}
    </div>
  );
}

const studyLogModule: AppModule = {
  manifest: {
    id: "study-log",
    name: "日日学",
    icon: BookOpen,
    description: "代码 / 英语 / AI，每天一点",
    defaultSize: { w: 1, h: 1 },
  },
  Card,
  Page,
};

export default studyLogModule;
