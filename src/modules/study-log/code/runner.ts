/** 主线程这边：懒加载 worker、发代码过去、等结果、超时就杀掉重来 */

export interface CodeTest {
  /** 这条测试在查什么，直接显示给她看 */
  name: string;
  /** 程序运行时喂给 input() 的内容，一行一个 */
  stdin?: string;
  /** 期望的屏幕输出（和 call/uses 三选一） */
  out?: string;
  /** 调一次她写的函数，如 `add(2, 3)`；期望值写成 Python 表达式放 expect */
  call?: string;
  expect?: string;
  /** 必须用到的语法：AST 节点名（For / If / FunctionDef…）或 `call:len` */
  uses?: string;
  /** 这条测试换用的文件（只写要换的那几个） */
  files?: Record<string, string>;
}

export interface PyError {
  type: string;
  msg: string;
  line: number | null;
  text: string;
}

export interface TestResult {
  name: string;
  pass: boolean;
  want: string | null;
  got: string | null;
  err: PyError | null;
}

export interface RunResult {
  run: { out: string; err: PyError | null };
  tests: TestResult[];
}

export interface RunRequest {
  src: string;
  stdin?: string;
  files?: Record<string, string>;
  tests?: CodeTest[];
}

/** 硬超时。正常的死循环由 runner.py 数行数拦下，走不到这里 */
const HARD_TIMEOUT_MS = 30000;

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (r: RunResult) => void; no: (e: Error) => void }>();

function reset(reason: string) {
  worker?.terminate();
  worker = null;
  ready = null;
  for (const w of waiting.values()) w.no(new Error(reason));
  waiting.clear();
}

/** 加载 Python（重复调用只加载一次；失败了下次再调会重试） */
export function loadPython(): Promise<void> {
  if (ready) return ready;
  const w = new Worker(new URL("./py.worker.ts", import.meta.url), { type: "module" });
  worker = w;
  ready = new Promise<void>((ok, no) => {
    const fail = (raw: string) => {
      // 断网时加载不起来，原因基本只有一个：这台设备还没存过 Python 的文件（见 lib/offline.ts）
      const msg =
        navigator.onLine === false
          ? "现在没联网，而这台设备还没存好 Python（约 12 MB）。联网打开一次这一页，它会自己存好，之后断网也能做题。"
          : raw;
      no(new Error(msg));
      if (worker === w) reset(msg);
    };
    w.onerror = (e) => fail(e.message || "Python 没加载起来");
    w.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: string; id: number; json: string; message: string };
      if (m.type === "ready") return ok();
      if (m.type === "fail") return fail(m.message);
      const cb = waiting.get(m.id);
      if (!cb) return;
      waiting.delete(m.id);
      if (m.type === "result") cb.ok(JSON.parse(m.json) as RunResult);
      else cb.no(new Error(m.message));
    };
  });
  w.postMessage({ type: "init", base: new URL(`${import.meta.env.BASE_URL}${__PYODIDE_DIR__}/`, document.baseURI).href });
  return ready;
}

export async function runPython(req: RunRequest): Promise<RunResult> {
  await loadPython();
  const w = worker;
  if (!w) throw new Error("Python 没加载起来");
  const id = ++seq;
  return new Promise<RunResult>((ok, no) => {
    const timer = window.setTimeout(() => reset("跑了太久，已经停掉了。多半是有个循环停不下来。"), HARD_TIMEOUT_MS);
    waiting.set(id, {
      ok: (r) => {
        clearTimeout(timer);
        ok(r);
      },
      no: (e) => {
        clearTimeout(timer);
        no(e);
      },
    });
    w.postMessage({ type: "run", id, payload: JSON.stringify(req) });
  });
}

/**
 * 把 Python 的英文报错翻成人话。她刚开始学，报错看不懂就会卡住去问 AI——
 * 但**原文也要一起显示**（界面负责），她以后得认得它。
 */
export function explainError(e: PyError): string {
  const name = e.msg.match(/'([^']+)'/)?.[1] ?? "";
  switch (e.type) {
    case "_Stop":
      return e.msg === "too_much_output" ? "输出太多了，多半是循环停不下来，一直在 print。" : "这一行附近的循环停不下来。检查一下循环的条件会不会变成假。";
    case "IndentationError":
      return /expected an indented block/.test(e.msg)
        ? "上一行以冒号结尾，它下面的内容要往里缩进 4 个空格。"
        : "这一行前面的空格数不对，和同一组的其他行对齐。";
    case "TabError":
      return "缩进里混用了 Tab 和空格，统一用 4 个空格。";
    case "SyntaxError":
      if (/invalid character|invalid non-printable/.test(e.msg)) return "这一行有中文标点。括号、引号、逗号、冒号都要用英文的。";
      if (/unterminated string/.test(e.msg)) return "字符串的引号没有配对，少了一个收尾的引号。";
      if (/was never closed/.test(e.msg)) return "有个括号只开了头，没有关上。";
      if (/unmatched/.test(e.msg)) return "多了一个右括号，或者前面少了左括号。";
      if (/expected ':'/.test(e.msg)) return "这一行结尾少了一个英文冒号。";
      if (/Maybe you meant '=='/.test(e.msg)) return "判断相等要用两个等号 ==，一个等号是赋值。";
      if (/Missing parentheses in call to 'print'/.test(e.msg)) return "print 后面要加括号：print(...)。";
      return "这一行 Python 看不懂。先查标点、括号和引号，再看看上一行有没有漏东西。";
    case "NameError":
      return `Python 不认识「${name}」。可能是拼错了、还没给它赋值，或者它是文字、忘了加引号。`;
    case "UnboundLocalError":
      return `函数里用到「${name}」的时候，它还没有值。`;
    case "TypeError":
      if (/can only concatenate str|unsupported operand/.test(e.msg)) return "文字和数字不能直接相加减。要算数先用 int()，要拼成一句话就用 f 字符串。";
      if (/not supported between/.test(e.msg)) return "文字和数字不能比大小。input() 拿到的是文字，先用 int() 转成数字。";
      if (/positional argument/.test(e.msg)) return "调用函数时，给的东西和函数要的数量对不上。";
      if (/not callable/.test(e.msg)) return "你在一个不是函数的东西后面加了括号。看看是不是把变量名取成了函数名。";
      return "数据的类型不对，比如把文字当数字用了。";
    case "ValueError":
      return /invalid literal for int/.test(e.msg) ? `「${e.msg.match(/: '(.*)'$/)?.[1] ?? ""}」不是整数，int() 转不了。` : "给的值不合适，类型对但内容不对。";
    case "IndexError":
      return "列表没有那么多项。记住第一项是 0，最后一项是长度减 1。";
    case "KeyError":
      return `字典里没有「${name || e.msg}」这个键。`;
    case "ZeroDivisionError":
      return "除数是 0。";
    case "AttributeError":
      return "这个东西没有你点出来的那个功能，检查拼写，或者看看它是不是你以为的类型。";
    case "EOFError":
      return "程序还在等 input()，但是没有更多输入了。在下面的输入框里多写一行。";
    case "FileNotFoundError":
      return "找不到这个文件，检查文件名。";
    case "ModuleNotFoundError":
      return `没有叫「${name}」的模块，检查 import 后面的拼写。`;
    case "ImportError":
      return `那个模块里没有「${name}」，检查 import 后面的拼写。`;
    case "JSONDecodeError":
      return "这段文字不是正确的 JSON，json.loads 读不了。";
    case "TimeoutError":
      return "等太久没有回应。";
    case "RecursionError":
      return "函数一直在调用自己，停不下来。";
    default:
      return "程序在这里停下了。";
  }
}

const CN_PUNCT = /[（）【】｛｝，：；。“”‘’！＝＋]/;

/** 找代码里（字符串和注释之外）的中文标点：iPad 键盘最容易打出这个。返回第一处 */
export function findChinesePunct(src: string): { line: number; ch: string } | null {
  const rows = src.split("\n");
  for (let i = 0; i < rows.length; i++) {
    const bare = rows[i].replace(/"[^"]*"|'[^']*'/g, "").replace(/#.*$/, "");
    const m = bare.match(CN_PUNCT);
    if (m) return { line: i + 1, ch: m[0] };
  }
  return null;
}
