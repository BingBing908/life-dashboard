/** 复习页：复习专用默写（按句订正）+ 今天的复习队列。排程规则在 review.ts。 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CARD } from "@/lib/ui";
import { addDays, formatDateCn, todayStr } from "@/lib/dates";
import { type Board, type Entry } from "./data";
import { ReviewQuiz } from "./ReviewQuiz";
import { WordReview } from "./WordReview";
import { ReviewTrack } from "./ReviewTrack";
import { type WordCard } from "./wordReview";
import {
  REVIEW_DAILY_CAP,
  REVIEW_GAPS,
  hintLabel,
  isShortRound,
  overdueDays,
  recallCard,
  reviewHint,
  reviewKindOf,
  reviewQueue,
  reviewStage,
  reviewTarget,
  upcomingByDate,
} from "./review";
import { findSeq, gradeSents, sentEq, splitSents, tokensOf } from "./grading";
import { DictReview } from "./Dictation";
import { BOARDS } from "./boardCfg";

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
          data-draft="1"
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
        data-draft="1"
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
export function ReviewBoard({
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
