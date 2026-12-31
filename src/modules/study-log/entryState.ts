/** 一条内容「算不算看完」的判定（entryDone 及它的三条分支）+ 今日进度。别处要判完成一律从这里引，别重算。 */
import { type Entry } from "./data";
import { BOARDS, HOME_ORDER } from "./boardCfg";

export function withMeta(e: Entry, patch: Record<string, unknown>): string {
  let m: Record<string, unknown> = {};
  try {
    m = e.meta ? JSON.parse(e.meta) : {};
  } catch {
    m = {};
  }
  return JSON.stringify({ ...m, ...patch });
}

/** 需要默写的内容（古诗 / 英语精读 / 英语谚语）＝默写过才算看完 */
export function needsDictation(e: Entry): boolean {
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
export function gradedByHomework(e: Entry, m: Record<string, unknown>): boolean {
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
export function dictState(m: Record<string, unknown>) {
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
export function todayProgress(list: Entry[], today: string): { done: number; total: number; backfilled: number } {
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

/**
 * 往 `meta.wordAtt`／`meta.artAtt` 这类「历次记录」数组里追加一条的补丁（函数形式，交给 `patchEntry`）。
 * 在库里最新的那份上追加：别的设备刚默过的那一遍不会被这台设备上没刷新的旧页面顶掉。
 */
export function appendAtt(key: string, item: unknown, keep: number): (fresh: Entry) => Record<string, unknown> {
  return (fresh) => {
    const cur = parseMetaObj(fresh)[key];
    return { [key]: [...(Array.isArray(cur) ? cur : []), item].slice(-keep) };
  };
}

export function parseMetaObj(e: Entry): Record<string, unknown> {
  try {
    return e.meta ? JSON.parse(e.meta) : {};
  } catch {
    return {};
  }
}
