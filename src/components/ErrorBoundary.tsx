import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CARD, CARD_TITLE, PAGE } from "@/lib/ui";

/**
 * 出错兜底：某一页渲染时抛了错，只让这一页换成一张说明卡，侧栏和底部标签栏照常能用。
 *
 * 没有它的时候，任何一条形状不对的数据（该是数组的字段是对象、该有字的字段是 null……）
 * 都会让整个应用变成白屏，连换一页都做不到。
 *
 * ⚠️ 放在哪：包住「当前这一页」，别包到侧栏和标签栏外面去（见 App.tsx）。
 * ⚠️ 怎么恢复：调用方给它一个随「当前模块 + 数据版本」变化的 `key`，换页面或数据刷新后
 *    它会被整个换掉、重新试一次；这里自己不去猜什么时候该重试。
 * ⚠️ 只接得住渲染阶段的错。事件回调、定时器、Promise 里抛的错不会到这里。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("[页面出错]", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className={PAGE}>
        <div className={CARD}>
          <h2 className={CARD_TITLE}>这一页出错了</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            别的页面不受影响。可以先回总览，或者刷新再试；还是不行就把下面这段报错发给 Claude。
          </p>
          <pre className="mt-3 max-h-48 overflow-auto text-xs break-all whitespace-pre-wrap text-muted-foreground select-text">
            {error.message || String(error)}
          </pre>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                window.location.hash = "";
                this.setState({ error: null });
              }}
            >
              回总览
            </Button>
            <Button onClick={() => window.location.reload()}>刷新页面</Button>
          </div>
        </div>
      </div>
    );
  }
}
