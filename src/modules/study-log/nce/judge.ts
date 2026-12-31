/**
 * 新概念练习的判题（纯函数，不碰库）。
 *
 * 原则同单词默写那条：**这是自测不是考试，宁可放过也别误判**。
 * 大小写、标点、缩写与否都不算错，只在旁边提醒一句规范写法；
 * 判错的时候要说得出**错在哪一类**（少了 a、顺序不对……），但不把答案直接给出来。
 */
export interface NceQ {
  /** 填空 / 改写 / 回答 / 翻译 */
  t: string;
  q: string;
  /** 能接受的答案，第一条是规范写法 */
  a: string[];
  /** 常见的错答案 → 针对它的一句提醒 */
  no?: [string, string][];
}

export interface Verdict {
  ok: boolean;
  /** 判错时：错在哪；判对时：规范写法的提醒（没有就是空串） */
  tip: string;
}

/** 全角标点、弯引号统一成英文的，去掉标点，合并空格，转小写。撇号留着 */
function norm(s: string): string {
  return s
    .replace(/[\u2018\u2019\u02BC`\u00B4\uFF07]/g, "'")
    .replace(/[^A-Za-z0-9']+/g, " ")
    .trim()
    .toLowerCase();
}

/** 把缩写摊开，it's 和 it is 才能算同一句。名词后面的 's 多半是「……的」，这里不动（见 judge 里的 loose） */
function expand(s: string): string {
  return norm(s)
    .replace(/\bcan't\b/g, "cannot")
    .replace(/\bcan not\b/g, "cannot")
    .replace(/\b(is|are|do|does)n't\b/g, "$1 not")
    .replace(/\bi'm\b/g, "i am")
    .replace(/\b(you|we|they)'re\b/g, "$1 are")
    .replace(/\b(he|she|it|that|there|here|what|where|who|how)'s\b/g, "$1 is");
}

/** 填空题也接受把整句写出来：空填上、去掉中文说明 */
function accepted(q: NceQ): string[] {
  if (q.t !== "填空") return q.a;
  const line = q.q.replace(/（[^）]*）/g, "").trim();
  // 题面有两句时（`This is Tom. ___ is German.`、`What ___ is it? — It's a Volvo.`），
  // 只写带空的那一句也算对——91 道填空里有 23 道是这样的，原来只认把两句都抄上
  const part = (line.match(/[^.!?—]*___[^.!?—]*[.!?]?/)?.[0] ?? line).trim();
  return [...q.a, ...q.a.map((a) => line.replace("___", a)), ...(part !== line ? q.a.map((a) => part.replace("___", a)) : [])];
}

const ENDS_SHORT = /^yes\b.*\b(i'm|(he|she|it|that)'s|(you|we|they)'re)$/;

/** 漏了撇号的缩写。its、were 这种本身也是词的不收 */
const NO_APOS = /\b(whats|wheres|whos|hows|thats|theres|hes|shes|im|youre|theyre|isnt|arent|dont|doesnt|cant)\b/;

/** 跟最接近的答案比，说出错在哪一类。不透露答案 */
function diffTip(got: string[], answers: string[]): string {
  const want = answers
    .map((a) => expand(a).split(" "))
    .sort((x, y) => distance(got, x) - distance(got, y))[0];
  const left = [...got];
  const miss: string[] = [];
  for (const w of want) {
    const i = left.indexOf(w);
    if (i >= 0) left.splice(i, 1);
    else miss.push(w);
  }
  if (miss.length === 0 && left.length === 0) return "词都对，顺序不对。";
  if (left.length === 0) {
    if (miss.every((w) => w === "a" || w === "an")) return "少了 a 或 an。";
    if (miss.every((w) => w === "the")) return "少了 the。";
    return `少了 ${miss.length} 个词。`;
  }
  if (miss.length === 0) return `多了「${left.join("、")}」。`;
  if (miss.length === 1 && left.length === 1) {
    const [m, l] = [miss[0], left[0]];
    if (want.length === 1) return distance([...l], [...m]) <= 2 ? "很接近了，检查一下拼写。" : "不是这个词。";
    return distance([...l], [...m]) <= 2 ? `「${l}」差一点点，检查拼写或词尾。` : `「${l}」这个词不对。`;
  }
  return `这几个词再看看：${left.join("、")}。`;
}

/** 编辑距离（词数组和字母数组共用） */
function distance(a: string[], b: string[]): number {
  let prev = b.map((_, j) => j + 1);
  prev.unshift(0);
  a.forEach((x, i) => {
    const cur = [i + 1];
    b.forEach((y, j) => cur.push(Math.min(prev[j + 1] + 1, cur[j] + 1, prev[j] + (x === y ? 0 : 1))));
    prev = cur;
  });
  return prev[b.length];
}

export function judge(q: NceQ, answer: string): Verdict {
  const raw = norm(answer);
  if (!raw) return { ok: false, tip: "还没写。" };
  const bad = q.no?.find(([w]) => norm(w) === raw) ?? q.no?.find(([w]) => expand(w) === expand(answer));
  // 先看是不是对的：常见错里难免有和正确答案摊开后一样的，以正确答案为准
  const got = expand(answer);
  const list = accepted(q);
  /**
   * 名词后面的 's 也可能是 is：`The kettle's boiling.`、`What colour's your case?`
   * ——课文自己就这么写，原来却判错。只摊开**她写的这一边**，而且放在最后兜底：
   * 标准答案里真正的所有格（my brother's tie）在前两步就已经对上了，轮不到这里。
   */
  const looseOf = (s: string) => s.replace(/\b([a-z]+)'s\b/g, "$1 is");
  const loose = looseOf(got);
  /**
   * 填空题把整句写出来时，题面自己可能带着名词 's（`The kettle's ___.`），她写成
   * `The kettle is boiling.` 也该对——所以**由题面拼出来的整句**两边都摊开再比。
   * 只对拼出来的整句这么做（`q.a` 里原样的答案不摊）：答案本身是所有格（brother's）时，
   * 不能让 `brother is` 混过去。
   */
  const whole = q.t === "填空" ? list.filter((a) => !q.a.includes(a)) : [];
  const hit =
    list.find((a) => norm(a) === raw) ??
    list.find((a) => expand(a) === got) ??
    (loose !== got ? list.find((a) => expand(a) === loose) : undefined) ??
    whole.find((a) => looseOf(expand(a)) === loose);
  if (hit && ENDS_SHORT.test(raw)) return { ok: false, tip: "Yes 开头的短回答，结尾不能用缩写。" };
  if (hit) return { ok: true, tip: styleTip(answer, hit) };
  if (bad) return { ok: false, tip: bad[1] };
  const bare = raw.match(NO_APOS);
  if (bare) return { ok: false, tip: `「${bare[1]}」少了撇号（'）。` };
  return { ok: false, tip: diffTip(got.split(" "), list) };
}

/** 对了，但大小写不规范：只提醒，不算错 */
function styleTip(answer: string, model: string): string {
  const words = (s: string): string[] => s.match(/[A-Za-z']+/g) ?? [];
  const mine = new Set(words(answer));
  const wrong = words(model).filter((w) => /^[A-Z]/.test(w) && !mine.has(w) && mine.has(w.toLowerCase()));
  return wrong.length > 0 ? `对了。注意大写：${[...new Set(wrong)].join("、")}` : "";
}

/** 单词题：拼写全等（不分大小写）。连字符写不写都算对 */
export function judgeWord(en: string, answer: string): Verdict {
  const flat = (s: string) => norm(s).replace(/ /g, "");
  const got = flat(answer);
  if (!got) return { ok: false, tip: "还没写。" };
  if (got === flat(en)) return { ok: true, tip: styleTip(answer, en) };
  return { ok: false, tip: distance([...got], [...flat(en)]) <= 2 ? "很接近了，检查一下拼写。" : "不是这个词。" };
}
