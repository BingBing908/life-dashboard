import { cn } from "@/lib/utils";
import { READ_BODY } from "@/lib/ui";

/** 行内：`代码` 和 **粗体**，别的标记代码题里用不到 */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`\n]+`|\*\*[^\n]+?\*\*)/g).map((p, i) => {
        if (/^`.+`$/.test(p))
          return (
            <code key={i} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.92em]">
              {p.slice(1, -1)}
            </code>
          );
        if (/^\*\*.+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

export function CodeBlock({ code }: { code: string }) {
  return <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2.5 font-mono text-sm leading-relaxed">{code}</pre>;
}

/** 讲解正文：三个反引号围起来的是代码块，其余是普通段落 */
export function LessonText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("space-y-3 text-foreground/90", READ_BODY, className)}>
      {text.split(/```(?:python)?\n?([\s\S]*?)```/g).map((p, i) => {
        if (i % 2 === 1) return <CodeBlock key={i} code={p.replace(/\n$/, "")} />;
        const t = p.trim();
        return t ? (
          <p key={i} className="whitespace-pre-wrap">
            <Inline text={t} />
          </p>
        ) : null;
      })}
    </div>
  );
}
