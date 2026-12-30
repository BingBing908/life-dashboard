import { useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * 写代码的输入框：行号 + 自动缩进 + iPad 符号条。
 *
 * ⚠️ 刻意不引 CodeMirror / Monaco：她写的是 30 行以内的小程序，一个 textarea 够用，
 *    而且 iPad 上重型编辑器的光标和输入法问题一大堆。
 * ⚠️ 字号 16px 不能再小：iOS 上小于 16px 的输入框一聚焦整页就会放大。
 * ⚠️ 不折行（wrap="off"）：一折行，左边的行号就对不上了。
 */
const SYMBOLS = ["    ", "(", ")", '"', ":", "=", "[", "]", "{", "}", "_", "#"];

/** 在光标处插入文字。优先走 execCommand，这样 Ctrl+Z 还能撤销 */
function insert(el: HTMLTextAreaElement, text: string, onChange: (v: string) => void) {
  el.focus();
  let ok = false;
  try {
    ok = document.execCommand("insertText", false, text);
  } catch {
    ok = false;
  }
  if (!ok) {
    el.setRangeText(text, el.selectionStart, el.selectionEnd, "end");
    onChange(el.value);
  }
}

export function CodeEditor({
  value,
  onChange,
  onRun,
  errorLine,
  minRows = 10,
}: {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  errorLine?: number | null;
  minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const rows = Math.max(minRows, value.split("\n").length + 1);

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return; // 中文输入法选字时的回车不归我们管
    const el = e.currentTarget;
    const before = el.value.slice(0, el.selectionStart);
    const row = before.slice(before.lastIndexOf("\n") + 1);
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onRun();
    } else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      insert(el, "    ", onChange);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const pad = row.match(/^ */)?.[0] ?? "";
      // 上一行以冒号结尾 ⇒ 自动多缩进一层
      const deeper = /:\s*(#.*)?$/.test(row) ? "    " : "";
      insert(el, `\n${pad}${deeper}`, onChange);
    } else if (e.key === "Backspace" && el.selectionStart === el.selectionEnd && /^( {4})+$/.test(row)) {
      // 光标在行首缩进里：一次退一层
      e.preventDefault();
      el.setSelectionRange(el.selectionStart - 4, el.selectionStart);
      insert(el, "", onChange);
      if (el.selectionStart !== el.selectionEnd) {
        el.setRangeText("", el.selectionStart, el.selectionEnd, "end");
        onChange(el.value);
      }
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border bg-card focus-within:border-primary/50">
      <div className="flex font-mono text-[16px] leading-[1.6]">
        <div aria-hidden className="shrink-0 border-r bg-muted px-2 py-2.5 text-right text-muted-foreground select-none">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className={cn(errorLine === i + 1 && "font-semibold text-red-600")}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={ref}
          value={value}
          rows={rows}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-label="代码"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 resize-none overflow-x-auto overflow-y-hidden bg-transparent px-3 py-2.5 outline-none"
        />
      </div>
      {/* 触屏才出：这些符号在 iPad 键盘上要切两层。onPointerDown 里拦默认行为，按了不丢焦点 */}
      <div className="hidden flex-wrap gap-1.5 border-t bg-muted p-2 pointer-coarse:flex">
        {SYMBOLS.map((s) => (
          <button
            key={s}
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              if (ref.current) insert(ref.current, s, onChange);
            }}
            className="min-w-9 rounded-md border bg-card px-2 py-1.5 font-mono text-sm"
          >
            {s.trim() ? s : "缩进"}
          </button>
        ))}
      </div>
    </div>
  );
}
