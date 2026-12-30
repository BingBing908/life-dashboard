/** 板块配置：BOARDS（名字/图标/配色/kinds）、首页顺序、合法板块 key。 */
import {
  BookOpen,
  Brain,
  Globe,
  Landmark,
  Layers,
  Lightbulb,
  LineChart,
  Network,
  PenLine,
  RotateCcw,
  Sparkles,
  SquareTerminal,
} from "lucide-react";
import { type Board } from "./data";
import { NCE_KIND } from "./nce/unit";

type Palette = { bg: string; text: string; sub: string; accent: string };

export type BoardCfg = {
  key: Board;
  name: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  kinds?: string[];
  hint: string;
  c: Palette;
};

// 复习不进 BOARDS（不占大磁贴），单独一个小按钮进入
export const REVIEW_CFG: BoardCfg = { key: "review", name: "复习", icon: RotateCcw, hint: "每默过一次，下次隔 1/2/4/8/15 天再来；默到全对才算过、这条就从列表里消失", c: { bg: "#FCEBEB", text: "#791F1F", sub: "#A32D2D", accent: "#E24B4A" } };

/**
 * 板块配色（2026-09-19 整站定稿**白底＋深浅蓝**，Rosie 看过青绿版后改的方向）：
 * 不再一板块一个彩虹色——主线（AI/PM）用深一阶的蓝、其余用浅一阶，
 * 层次靠深浅不靠色相。金融暂停中，配色同其他次线（用 opacity 区分状态，不用颜色）。
 */
export const BLUE_MAIN = { bg: "#E6F1FB", text: "#042C53", sub: "#185FA5", accent: "#378ADD" };

const BLUE_SOFT = { bg: "#F0F6FD", text: "#0C447C", sub: "#4A80B0", accent: "#85B7EB" };

/** 2026-09-21 七大板块定稿（她拿 Copilot 对话来的重构，目标＝AI PM / AI FDE 双线转岗）：
 *  英语 AI 化（AI词汇1+短文≤5句+地道表达3，看懂国外 AI 文档）；语文保留成语谚语诗+练笔，
 *  加名句赏析（她的原话「腹有诗书气自华」，兴趣线别动）；历史＝人物+事件+**决策启示**
 *  （商鞅变法学推动改革，不背年表）；金融升级「商业金融」（ARR/LTV/SaaS/CAC 商业认知，
 *  K线基金降级存量）；AI＝术语2+新闻5（每条带 PM 视角/FDE 视角）+趋势；
 *  PM＝概念+产品拆解+PRD练习+面试题；**新增 FDE**＝技术知识点+架构图+实战案例+面试题
 *  （最好与当天 PM 拆同一产品，对照双方视角）。kinds 只喂「加一条」下拉框，渲染不看它。 */
export const BOARDS: BoardCfg[] = [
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
export const HOME_ORDER: Board[] = ["code", "english", "ai", "pm", "fde", "finance", "chinese", "history", "psych", "philo", "misc"];

export const HOME_BOARDS = HOME_ORDER.map((k) => BOARDS.find((b) => b.key === k)!).filter(Boolean);

/** 合法板块 key（含不进 BOARDS 的复习） */
export const BOARD_KEYS: string[] = [...BOARDS.map((b) => b.key), "review"];
