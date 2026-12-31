/**
 * 跑在 Pyodide 里的那段 Python：执行她写的代码、逐条跑测试、把报错整理成能读的样子。
 *
 * ⚠️ 用 String.raw：里面有 "\n" 这类反斜杠，普通模板字符串会先被 JS 吃掉一层。
 * ⚠️ 每条测试都**重新跑一遍整个程序**（新的命名空间、清空的工作目录），互不污染。
 * ⚠️ 死循环靠 settrace 数行数拦（`MAX_STEPS`），这样能说出卡在第几行；
 *    真卡死（比如在 C 代码里）才轮到 runner.ts 的硬超时去杀掉 worker——杀了要重新加载，贵。
 */
export const RUNNER_PY = String.raw`
import sys, io, os, json, ast, math, builtins, shutil, importlib

FN = "你的代码"
WORK = "/home/pyodide/lab"
MAX_OUT = 4000
MAX_STEPS = 1000000

# 题目可以带自己的 .py（比如假模型 model.py），让 import 找得到
sys.path.insert(0, WORK)
sys.dont_write_bytecode = True


class _Stop(BaseException):
    pass


class _Out(io.TextIOBase):
    def __init__(self):
        self.parts = []
        self.n = 0

    def writable(self):
        return True

    def write(self, s):
        self.n += len(s)
        self.parts.append(s)
        if self.n > MAX_OUT:
            raise _Stop("too_much_output")
        return len(s)

    def text(self):
        return "".join(self.parts)[:MAX_OUT]


def _tracer():
    n = [0]

    def local(frame, event, arg):
        if event == "line":
            n[0] += 1
            if n[0] > MAX_STEPS:
                raise _Stop("too_long")
        return local

    def start(frame, event, arg):
        return local if frame.f_code.co_filename == FN else None

    return start


def _last_line(tb):
    line = None
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == FN:
            line = tb.tb_lineno
        tb = tb.tb_next
    return line


def _norm(s):
    return "\n".join(x.rstrip() for x in s.replace("\r", "").split("\n")).strip("\n")


def _same(a, b):
    if isinstance(a, float) or isinstance(b, float):
        try:
            return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)
        except TypeError:
            return False
    return type(a) == type(b) and a == b


def _one(src, stdin_text, files, call=None, expect=None, echo=False):
    os.chdir("/")
    shutil.rmtree(WORK, ignore_errors=True)
    os.makedirs(WORK)
    os.chdir(WORK)
    for name, text in (files or {}).items():
        with open(name, "w", encoding="utf-8") as f:
            f.write(text)
    # 上一轮导入过的题目模块要忘掉，否则换了文件还在用旧的
    for name, mod in list(sys.modules.items()):
        if (getattr(mod, "__file__", None) or "").startswith(WORK):
            del sys.modules[name]
    importlib.invalidate_caches()

    lines = iter(stdin_text.split("\n") if stdin_text else [])
    out = _Out()

    def _input(prompt=""):
        try:
            v = next(lines)
        except StopIteration:
            raise EOFError("no_more_input") from None
        if echo:
            out.write(str(prompt) + v + "\n")
        return v

    res = {"out": "", "err": None, "value": None, "same": None}
    ns = {"__name__": "__main__"}
    old = (sys.stdout, sys.stderr, builtins.input)
    try:
        code = compile(src, FN, "exec")
        sys.stdout = out
        sys.stderr = out
        builtins.input = _input
        sys.settrace(_tracer())
        exec(code, ns)
        if call:
            v = eval(compile(call, "<check>", "eval"), ns)
            res["value"] = repr(v)
            res["same"] = _same(v, eval(expect, {}))
    except SyntaxError as e:
        res["err"] = {"type": type(e).__name__, "msg": e.msg or "", "line": e.lineno, "text": (e.text or "").rstrip()}
    except SystemExit:
        pass
    except BaseException as e:
        res["err"] = {"type": type(e).__name__, "msg": str(e), "line": _last_line(e.__traceback__), "text": ""}
    finally:
        sys.settrace(None)
        sys.stdout, sys.stderr, builtins.input = old
    res["out"] = out.text()
    return res


def _uses(src, what):
    try:
        tree = ast.parse(src)
    except SyntaxError:
        return False
    for node in ast.walk(tree):
        if what.startswith("call:"):
            if isinstance(node, ast.Call):
                name = getattr(node.func, "id", None) or getattr(node.func, "attr", None)
                if name == what[5:]:
                    return True
        elif type(node).__name__ == what:
            return True
    return False


def lab(payload):
    p = json.loads(payload)
    src = p["src"]
    files = p.get("files") or {}
    run = _one(src, p.get("stdin") or "", files, echo=True)
    tests = []
    for t in p.get("tests") or []:
        # 一条测试可以换掉其中几个文件，查她是不是真的在读文件
        tf = {**files, **(t.get("files") or {})}
        r = {"name": t.get("name") or "", "pass": False, "want": None, "got": None, "err": None}
        if t.get("uses"):
            r["pass"] = _uses(src, t["uses"])
        elif t.get("call"):
            o = _one(src, t.get("stdin") or "", tf, t["call"], t["expect"])
            r["err"] = o["err"]
            r["want"] = repr(eval(t["expect"], {}))
            r["got"] = o["value"]
            r["pass"] = o["err"] is None and bool(o["same"])
        else:
            o = _one(src, t.get("stdin") or "", tf)
            r["err"] = o["err"]
            r["want"] = _norm(t.get("out") or "")
            r["got"] = _norm(o["out"])
            r["pass"] = o["err"] is None and r["got"] == r["want"]
        tests.append(r)
    return json.dumps({"run": run, "tests": tests}, ensure_ascii=False)
`;
