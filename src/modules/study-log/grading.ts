/** 默写批改的纯函数：归一、断句、对齐、判对错。不含界面。 */
// ---- 英语精读：双译 + 单词本 + 默写（方案 A）----

export interface Word { en: string; cn: string }

export interface WordItem { en: string; cn: string; a1: string; ok1: boolean; a2: string; ok2: boolean }

export interface WordAtt { e2c: { c: number; t: number }; c2e: { c: number; t: number }; items?: WordItem[] }

export interface ArtAtt { score: number; mode?: string; text?: string; ref?: string }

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
export const cnOk = (u: string, a: string) => {
  const x = normCn(u);
  if (!x) return false;
  const ys = cnGlosses(a);
  if (ys.length === 0) return false;
  return ys.some((y) => x === y || y.includes(x) || x.includes(y) || cnOverlap(x, y) >= 2);
};

export const enOk = (u: string, a: string) => {
  const x = normEn(u), y = normEn(a);
  return !!x && x === y;
};

// ---- 复习默写：断句 + 「句子词序完全一致」判对（忽略大小写/标点）----
/** 按标点/换行断句（英文按 .!?;、中文按 。！？；，标点跟着句子走） */
/** 断句。⚠️ 中文的「，、」也断——古诗一个五言句就是一句，
 *  这样订正时只重打真写错的那五个字，不用把整联重来（2026-07-29）。
 *  ASCII 逗号刻意**不**断，否则英语精读会被切成一堆从句碎片。 */
export function splitSents(s: string): string[] {
  return (s || "")
    .replace(/([.!?。！？；;，、])\s*/g, "$1\n")
    .split(/[\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 弯撇号等：iPad 的智能标点、中文输入法打出来的 `’` 都当成 `'`，否则 wasn’t 会被切成两个词、整句判错 */
const APOS = /[‘’ʼ＇`´]/g;

/** 归一成 token 序列：中文按字、英文按词，标点/空白/换行全丢掉 */
//  · NFKC：中文输入法全角模式下打的 Ｈｅｌｌｏ 也认（原来整个被丢掉，整句判错）
//  · 撇号只留**夹在字母数字中间**的（wasn't、o'clock）。当引号用的单引号（'Go.'、boys'）丢掉——
//    否则原文带单引号对话时，她不打引号或者打成双引号就整句判错
export const tokensOf = (s: string): string[] =>
  (s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(APOS, "'")
    // ⚠️ 不用「向后看」的写法 (?<!…)：旧一点的 iPad Safari 不认，整个页面会在加载时就报语法错
    .replace(/(^|[^a-z0-9])'+/g, "$1 ")
    .replace(/'+(?![a-z0-9])/g, " ")
    .match(/[一-鿿]|[a-z0-9']+/g) ?? [];

/** 一句是否默对：token 序列完全一致（中文按字序、英文按词序） */
export function sentEq(ans: string, ref: string): boolean {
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
export function alignSeq(answer: string, ref: string): { hit: number; total: number; score: number; refMatched: boolean[] } {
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
export function findSeq(hay: string[], needle: string[], from: number): number {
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
export function gradeSents(answer: string, sents: string[]): number[] {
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

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
