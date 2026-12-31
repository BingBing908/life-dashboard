import { useCallback, useEffect, useState } from "react";
import { Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CARD, CARD_BTN, CARD_TITLE, SUBCARD, TWO_COL } from "@/lib/ui";
import { addDays, toDateStr, todayStr } from "@/lib/dates";
import { useSubPath } from "@/lib/hashRoute";
import { type AppModule } from "../types";
import { dayNumOf, getPeriodOn } from "../study-plan/data";
import {
  deleteTreat,
  getCalTarget,
  getMeals,
  getSuppTaken,
  getWeightLog,
  listDrinks,
  listSnacks,
  logDrink,
  logSnack,
  setCalTarget,
  setMeal,
  setSuppTaken as setSuppTakenDb,
  setWeightEntry,
  SNACK_SUBTYPES,
  type Drink,
  type DrinkSubtype,
  type MealKey,
  type Snack,
  type SnackSubtype,
  type SuppSlot,
} from "./data";
import {
  BMR,
  DAY_NAMES,
  DRINK_COLOR,
  drinkColor,
  MEALS,
  PERIOD_MEAL_TIPS,
  SCHEDULE,
  SUBTYPES,
  SUGARS,
} from "./consts";
import { DateLine, DrinkCalendar, MealRow, Slot, TreatRow, WeightPair } from "./parts";

function Card() {
  const [periodOn, setPeriodOn] = useState(false);
  useEffect(() => {
    getPeriodOn().then(setPeriodOn).catch(() => {});
  }, []);
  if (periodOn) {
    return <p className="text-xs text-pink-700">🩸 经期：无需进食补剂</p>;
  }
  const s = SCHEDULE[dayNumOf(todayStr())];
  return (
    <div className="space-y-1.5">
      <Slot label="早" items={s.morning} />
      <Slot label="午" items={s.noon} />
      <Slot label="晚" items={s.evening} />
    </div>
  );
}

function Page() {
  const today = todayStr();
  const todayNum = dayNumOf(todayStr());
  const [periodOn, setPeriodOn] = useState(false);
  const [drinks, setDrinks] = useState<Drink[]>([]);
  const [snacks, setSnacks] = useState<Snack[]>([]);
  const [calTarget, setCalTargetState] = useState(1400);
  // 目标框的草稿：打字时只改这里，失焦或回车才写库（原来每敲一个键就写一次，打「1500」要落库四次，
  // 中间那几个「1」「15」「150」还会同步出去）。null＝没在改，框里显示库里的值
  const [calDraft, setCalDraft] = useState<string | null>(null);
  // 体重两格：前晚睡前（昨天的 pm）+ 今晨空腹（今天的 am），走同一个体重库
  const yesterday = addDays(today, -1);
  const [wLastPm, setWLastPm] = useState("");
  const [wTodayAm, setWTodayAm] = useState("");
  const [meals, setMeals] = useState<Record<MealKey, { content: string; calories: string }>>({
    早: { content: "", calories: "" },
    午: { content: "", calories: "" },
    晚: { content: "", calories: "" },
  });
  // 读完库了吗——MealRow 的草稿只取一次初值，读完之前不能渲染它（见渲染处注释）
  const [mealsLoaded, setMealsLoaded] = useState(false);

  // 记一杯 表单
  const [dSub, setDSub] = useState<DrinkSubtype>("奶茶");
  const [dBrand, setDBrand] = useState("");
  const [dName, setDName] = useState("");
  const [dSugar, setDSugar] = useState("五分糖");
  const [dCal, setDCal] = useState("");
  const [drinkDate, setDrinkDate] = useState(today); // 记到哪天（点日历改，默认今天）
  /** 饮品 / 零食 两档切换（2026-10-28 合卡后加）——日期 `drinkDate` 是两档共用的，别拆。
   *  哪一档在 URL 里：`#/supplement`＝饮品（默认值不占段）、`#/supplement/snack`＝零食，刷新不会跳回饮品 */
  const [sub, nav] = useSubPath("supplement");
  const treatTab: "drink" | "snack" = sub[0] === "snack" ? "snack" : "drink";

  // 今天已服用的补剂（元素形如 "morning|维D"，存 app_settings、零改库）
  const [suppTaken, setSuppTaken] = useState<Set<string>>(new Set());

  // 记一笔零食 表单（跟饮品共用 drinkDate，所以点一次日历两边都补记到那天）
  const [sSub, setSSub] = useState<SnackSubtype>("坚果");
  const [sName, setSName] = useState("");
  const [sCal, setSCal] = useState("");

  const reloadTreats = useCallback(() => {
    const since = toDateStr(new Date(Date.now() - 100 * 864e5));
    listDrinks(since).then(setDrinks).catch(() => {});
    listSnacks(since).then(setSnacks).catch(() => {});
  }, []);

  useEffect(() => {
    getPeriodOn().then(setPeriodOn).catch(() => {});
    getCalTarget().then(setCalTargetState).catch(() => {});
    getSuppTaken(today).then(setSuppTaken).catch(() => {});
    getWeightLog()
      .then((w) => {
        setWLastPm(w[yesterday]?.pm != null ? String(w[yesterday].pm) : "");
        setWTodayAm(w[today]?.am != null ? String(w[today].am) : "");
      })
      .catch(() => {});
    reloadTreats();
    setMealsLoaded(false);
    getMeals(today)
      .then((m) => {
        setMeals({
          早: { content: m.早.content ?? "", calories: m.早.calories?.toString() ?? "" },
          午: { content: m.午.content ?? "", calories: m.午.calories?.toString() ?? "" },
          晚: { content: m.晚.content ?? "", calories: m.晚.calories?.toString() ?? "" },
        });
      })
      // ⚠️ 读失败也要放行，否则三餐永远卡在「读取中」、连手填都做不了
      .finally(() => setMealsLoaded(true));
  }, [today, yesterday, reloadTreats]);

  /** 存体重：前晚睡前写昨天的 pm，今晨空腹写今天的 am（同一个体重库，别另存） */
  async function saveWeight(which: "lastPm" | "todayAm", str: string) {
    const v = str.trim() === "" ? null : Number(str);
    if (v != null && !isFinite(v)) return;
    if (which === "lastPm") {
      setWLastPm(str);
      await setWeightEntry(yesterday, "pm", v);
    } else {
      setWTodayAm(str);
      await setWeightEntry(today, "am", v);
    }
  }

  async function addDrink() {
    await logDrink({
      subtype: dSub,
      brand: dBrand.trim() || undefined,
      name: dName.trim() || undefined,
      sugar: dSugar,
      calories: dCal ? Number(dCal) : null,
      date: drinkDate, // 支持补记到选中的过去日期
    });
    setDBrand("");
    setDName("");
    setDCal("");
    reloadTreats();
  }

  async function addSnack() {
    await logSnack({
      subtype: sSub,
      name: sName.trim() || undefined,
      calories: sCal ? Number(sCal) : null,
      date: drinkDate,
    });
    setSName("");
    setSCal("");
    reloadTreats();
  }

  /** 点了「确认提交」才写库（不再 onBlur 自动存，见 MealRow 的注释）。
   *  ⚠️ **先写库、写成功了才更新父级 saved**（MealRow 的 dirty 这时才变 false、按钮回到「已保存」）。
   *  原来是反过来：先把界面改成已保存再写，写失败也没人接 ⇒ 没存上的那一餐照样显示「已保存 ✓」。
   *  写失败就让它抛出去，MealRow 接住后在按钮上显示「没存上，再点一次」；saved 没动，所以不用回滚。 */
  async function submitMeal(k: MealKey, content: string, calories: string) {
    const c = content.trim();
    await setMeal(today, k, c, calories ? Number(calories) : null);
    setMeals((s) => ({ ...s, [k]: { content: c, calories } }));
  }

  const shownDrinks = drinks.filter((d) => d.date === drinkDate);
  const shownSnacks = snacks.filter((s) => s.date === drinkDate);
  const monthPrefix = today.slice(0, 8);
  const monthCount = drinks.filter((d) => d.date.startsWith(monthPrefix)).length;
  const snackMonthCount = snacks.filter((s) => s.date.startsWith(monthPrefix)).length;

  const todaySupp = SCHEDULE[todayNum];
  const suppTotal =
    todaySupp.morning.length + todaySupp.noon.length + todaySupp.evening.length;
  // 只数**今天排班里有的**。库里那天的打卡可能多出几条（排班改过、别的设备上点的是旧排班里的），
  // 直接拿 suppTaken.size 会数出「6/5」
  const suppDone = (["morning", "noon", "evening"] as const).reduce(
    (n, slot) => n + todaySupp[slot].filter((name) => suppTaken.has(`${slot}|${name}`)).length,
    0,
  );

  /** 点一下切换「已服用」。先改本地 state 再落库——等库回来再更新会有明显延迟感 */
  function toggleSupp(slot: SuppSlot, name: string) {
    const k = `${slot}|${name}`;
    const next = new Set(suppTaken);
    const took = !next.has(k);
    if (took) next.add(k);
    else next.delete(k);
    setSuppTaken(next);
    setSuppTakenDb(today, slot, name, took);
  }

  /** 目标框失焦／回车：草稿落库。空的、不是正数的、和原来一样的都不写，框里回到库里的值 */
  function commitTarget() {
    if (calDraft === null) return;
    const n = Math.round(Number(calDraft));
    setCalDraft(null);
    if (!(n > 0) || !isFinite(n) || n === calTarget) return;
    setCalTargetState(n);
    void setCalTarget(n);
  }

  // 卡路里预算：目标 − 今天已吃的全部（早 + 午 + 晚 + 饮品/零食，实时）。
  // 晚餐还没记热量时，这个数就是「晚餐还能吃」；晚餐记了之后它是「今天还剩」，标签跟着换——
  // 原来记完晚餐仍按「目标 − 早 − 午」算，明明已经吃超了还亮着绿色的「还能吃 N」。
  // ⚠️ 饮品和零食**必须**算进来：`dayCalories()`（今日总览、小表格用）一直是按
  // 三餐+treat_log 汇总的，这里以前只加三餐，导致记了奶茶后两处数字对不上（2026-07-28 修）。
  const num = (s: string) => Number(s) || 0;
  const bf = num(meals.早.calories);
  const lu = num(meals.午.calories);
  const dn = num(meals.晚.calories);
  const treatCal =
    drinks.filter((d) => d.date === today).reduce((s, d) => s + (d.calories ?? 0), 0) +
    snacks.filter((s) => s.date === today).reduce((sum, s) => sum + (s.calories ?? 0), 0);
  const eaten = bf + lu + dn + treatCal;
  const dinnerLogged = dn > 0;
  const dinnerAllow = calTarget - eaten;
  const scaleMax = Math.max(calTarget, BMR, eaten, 1) * 1.08;
  const pctOf = (v: number) => `${Math.min(100, (v / scaleMax) * 100)}%`;
  const belowBmr = calTarget > 0 && calTarget < BMR;

  const caloriePanel = (
    <section className={cn(CARD, "shrink-0")}>
      <div className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <h2 className={CARD_TITLE}>今日卡路里</h2>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          目标
          <input
            type="number"
            value={calDraft ?? (calTarget || "")}
            onChange={(e) => setCalDraft(e.target.value)}
            onBlur={commitTarget}
            onKeyDown={(e) => {
              // 回车＝失焦，落库走同一条路（commitTarget）
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="h-8 w-20 rounded-md border bg-transparent px-2 text-sm"
          />
          kcal
        </label>
        <span className="ml-auto text-sm">
          {dinnerAllow < 0 ? "今天已经" : dinnerLogged ? "今天还剩" : "晚餐还能吃"}{" "}
          <b className={cn("font-medium", dinnerAllow < 0 ? "text-red-600" : "text-emerald-600")}>
            {dinnerAllow < 0 ? `超 ${-dinnerAllow}` : dinnerAllow}
          </b>{" "}
          kcal
        </span>
      </div>
      <div className="relative h-4 overflow-hidden rounded-full bg-muted">
        <div className="absolute inset-y-0 left-0 bg-sky-500" style={{ width: pctOf(bf) }} />
        <div className="absolute inset-y-0 bg-sky-300" style={{ left: pctOf(bf), width: pctOf(lu) }} />
        <div className="absolute inset-y-0 bg-violet-400" style={{ left: pctOf(bf + lu), width: pctOf(dn) }} />
        {/* 饮品+零食单独一段琥珀色，一眼看出「今天超的是不是零食喝的」 */}
        <div className="absolute inset-y-0 bg-amber-400" style={{ left: pctOf(bf + lu + dn), width: pctOf(treatCal) }} title="饮品 + 零食" />
        <div className="absolute inset-y-0 z-10 w-0.5 bg-foreground/70" style={{ left: pctOf(calTarget) }} title="今日目标" />
        <div className="absolute inset-y-0 z-10 w-0.5 bg-red-500" style={{ left: pctOf(BMR) }} title="基础代谢，别低于" />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span><span className="text-red-500">│</span> 基代 {BMR}（别低于）</span>
        <span>│ 目标 {calTarget}</span>
        <span className="text-emerald-600">减脂安全区 {BMR}–1550</span>
        <span>
          已吃 {eaten}
          {treatCal > 0 && <span className="text-amber-600">（含饮品零食 {treatCal}）</span>}
        </span>
      </div>
      {belowBmr && (
        <p className="mt-1.5 text-xs text-red-600">
          ⚠ 目标低于基础代谢（{BMR}），长期这样当心掉发/停经；想减脂建议压在 {BMR}–1550、配够蛋白。
        </p>
      )}
    </section>
  );

  return (
    // 版式定稿（2026-07-29 方案 1）：统一一套规格——卡片 rounded-xl + p-4 + bg-card + 标题在卡内，
    // 卡内小块 rounded-lg + bg-muted（浅一层，层级一眼读得出）。三餐不再等分撑高（那片空白是撑出来的）。
    // 左栏＝今天吃什么（补剂 → 早 → 午 → 晚）+ 本周复盘；右栏＝体重 / 饮品 / 零食 / 月历。
    // 撑满视口（2026-07-29 Rosie 要求「删完没填满就自动扩充」）：两栏拉伸等高。
    // **左栏的剩余高度归「今天吃什么」**（2026-07-29 二次调整：「把本周复盘的跳转框
    // 长度缩短一点，多出来的高度分散到今天吃什么里面，可以给早午晚餐填写的框搞大一点」）——
    // 一路传到三餐的 textarea 上，长高的是**能写字的地方**。
    // ⚠️ 别再平摊给每张餐卡的**外框**：那样长高的是留白、每张卡中间空一块（踩过）。
    //    这次能分是因为里面有个 flex-1 的 textarea 真的吃得下高度。
    // 这一页是**仪表型**（目标「一屏看完」），所以纵向节奏比别页紧一档：
    // gap-4 / py-4，别页是 gap-6 / p-6。阅读型页面（日日学）反过来要更松，
    // 见 lib/ui.ts 的 READ_BODY / READ_TITLE。
    //
    // ⚠️⚠️ **别再用「给两栏各自 overflow-y-auto」来强行压成一屏**（2026-07-30 试过，当天回滚）。
    //    两个后果，Rosie 一眼就看出来了（原话「我包边没了」）：
    //    ① CSS 规则：`overflow-y` 一旦不是 visible，另一轴的 `visible` 会被**计算成 auto**——
    //       所以只写 `overflow-y-auto` 会凭空多出一条**横向**滚动条（她截图里左栏底下那条）；
    //    ② 滚动容器在 **padding box** 处裁切，而卡片的 `rounded-xl border` 正好贴着那条边，
    //       描边被切掉 ⇒ 卡片看起来"没有包边"。要保住描边就得在滚动容器里留出 padding，
    //       但那又会让卡片变窄、且滚起来上下边缘照样被切。
    //    结论：**这一页宁可整页滚，也不要栏内滚**。真要压进一屏就得**减内容高度**
    //    （合并饮品/零食两张卡、月历做小），不是加滚动容器——加容器只是把溢出藏起来，
    //    还顺手破了卡片规格。
    <div className="flex min-h-full flex-col gap-4 px-4 py-4 sm:px-6">
      {caloriePanel}

      {/* 窄屏（< lg，含浏览器放大到很大时）自动塞成一栏，别硬挤成两条竖线。
          用 Tailwind 断点类而不是内联 gridTemplateColumns——内联样式没有断点，缩放就崩。 */}
      <div className={cn(TWO_COL, "flex-1 items-stretch gap-4")}>
        {/* ───────── 左栏 ───────── */}
        <div className="flex flex-col gap-4">
          {/* 这张卡吸收本栏的剩余高度（flex-1），一路往下传给三餐的 textarea。
              ⚠️ 没用 max-height 做上限：到了上限它会**裁掉内容**（外卖那行窄屏会换行，
              一裁就看不见），所以是"能长多高长多高"而不是"限死"。 */}
          <section className={cn(CARD, "flex min-h-0 flex-1 flex-col")}>
            <h2 className={CARD_TITLE}>今天吃什么</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {today.slice(5).replace("-", "月")}日 {DAY_NAMES[todayNum]} · 补剂按早/午/晚跟着三餐走；
              三餐写下你实际吃了什么，把内容发我、我帮你算热量。
            </p>

            {periodOn && (
              <div className="mt-3 rounded-lg border border-pink-200 bg-pink-50 p-3">
                <p className="mb-1.5 text-sm font-medium text-pink-800">🩸 经期饮食建议</p>
                <ul className="space-y-1 text-sm text-pink-700">
                  {PERIOD_MEAL_TIPS.map((t) => (
                    <li key={t} className="flex gap-1.5">
                      <span className="shrink-0">·</span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* min-h-0 + flex-1：把 section 拿到的剩余高度往下传给三餐（补剂 shrink-0 不参与） */}
            <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5">
              {/* 补剂：搬到早餐上面（2026-07-29 Rosie 定）。它本来就按早/午/晚排，
                  跟三餐同一个时间轴；而且「随餐吃 / 跟早餐一起」这句提示终于挨着餐了。
                  **每颗可点＝已服用**（2026-07-29 二次要求），所以它不再是只读参考、
                  而是当天的一份打卡；但仍留 bg-muted 小块的形态，跟下面三张餐卡区分。
                  shrink-0：不参与分剩余高度。 */}
              <div className={cn("shrink-0", SUBCARD)}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">补剂</span>
                  {!periodOn && suppTotal > 0 && (
                    <span
                      className={cn(
                        "text-xs",
                        suppDone === suppTotal ? "font-medium text-emerald-600" : "text-muted-foreground",
                      )}
                    >
                      {suppDone === suppTotal ? `全吃完了 ${suppDone}/${suppTotal} ✓` : `已服用 ${suppDone}/${suppTotal}`}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    点一下＝已服用；脂溶性的（维D、辅酶Q10）随餐吃吸收好，复合维B 空腹易反胃、跟早餐一起
                  </span>
                </div>
                {periodOn ? (
                  <p className="mt-1.5 text-sm text-pink-700">🩸 经期中：无需进食补剂</p>
                ) : (
                  <div className="mt-1.5 space-y-1">
                    {(
                      [
                        ["早", "morning", todaySupp.morning],
                        ["午", "noon", todaySupp.noon],
                        ["晚", "evening", todaySupp.evening],
                      ] as const
                    ).map(([label, slot, arr]) => (
                      <div key={label} className="flex items-baseline gap-2.5 text-sm">
                        <span className="w-5 shrink-0 text-xs text-muted-foreground">{label}</span>
                        {arr.length ? (
                          <span className="flex flex-wrap gap-1.5">
                            {arr.map((name) => {
                              const took = suppTaken.has(`${slot}|${name}`);
                              return (
                                <button
                                  key={name}
                                  onClick={() => toggleSupp(slot, name)}
                                  title={took ? "点一下改回没吃" : "点一下标记已服用"}
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs transition-colors",
                                    took
                                      ? "bg-emerald-500 text-white"
                                      : // 补剂药丸紫→蓝（2026-09-20 Rosie：紫色跳脱）；饮品月历的酸奶紫是品类色，没动
                                        "bg-card text-[#185FA5] hover:ring-1 hover:ring-[#A6CBF1]",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "size-1.5 rounded-full",
                                      took ? "bg-white/90" : "bg-[#2E7CD6]",
                                    )}
                                  />
                                  {name}
                                  {took && <span aria-hidden="true">✓</span>}
                                </button>
                              );
                            })}
                          </span>
                        ) : (
                          <span className="text-sm text-muted-foreground/60">无</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ⚠️ 必须等库读完才渲染：MealRow 的草稿只取一次初值、不跟 props 同步，
                  先挂载会把草稿定格成空串 ⇒ 库里有记录、界面却是空框 + 亮着的
                  「确认提交」，一点就清空（2026-07-29 上线当天踩的）。
                  key={today} 让跨天时重新取初值，不会留着昨天的草稿。 */}
              {mealsLoaded ? (
                MEALS.map((m) => (
                  <MealRow
                    key={`${today}-${m.key}`}
                    meal={m}
                    saved={meals[m.key]}
                    onSubmit={(content, calories) => submitMeal(m.key, content, calories)}
                  />
                ))
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">读取三餐记录…</p>
              )}
            </div>
          </section>

          {/* 本周复盘：左栏最下（看完今天，顺着往下就是这周）。走 hash，Tauri 桌面端也通用。
              **shrink-0 + 一行版**（2026-07-29 Rosie：「跳转框长度缩短一点，多出来的高度
              分散到今天吃什么里面」）——它是个出口不是内容，占一行就够；原来 flex-1
              让它吃掉整栏剩余高度，撑成一大片空白。说明文字挪成同一行的小字。 */}
          <button
            onClick={() => {
              window.location.hash = "/mini-table/tbl-meals-week";
            }}
            className={cn(
              CARD_BTN,
              "flex w-full shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-0.5 px-5 py-3 text-center",
            )}
          >
            <span className="flex items-center gap-2 font-semibold text-primary">
              本周复盘 <span aria-hidden="true">→</span>
            </span>
            <span className="text-xs text-muted-foreground">
              体重 · 早午晚 · 零食饮品 · 总摄入，都自动填好了
            </span>
          </button>
        </div>

        {/* ───────── 右栏 ─────────
            这一栏是整页高度的**瓶颈**：体重 / 饮品 / 零食 / 月历四块都是固定高度，
            不像左栏三餐的 textarea 会自己缩。所以想让这页更短，只能从这四块里减。 */}
        {/* ⚠️ gap-3 不是 gap-4：右栏是整页高度的瓶颈，三个间距省下 12px。
            左栏（三餐）仍是 gap-4，它有 textarea 会自己缩，不参与瓶颈。*/}
        <div className="flex flex-col gap-3">
          <WeightPair lastNight={wLastPm} thisMorning={wTodayAm} onSave={saveWeight} />

          {/* 饮品 · 零食：2026-10-28 合成一张卡（她：「饮食的页现在一页放不下漫出来了」）。
              ⚠️ **这是文档里早就算好、唯一够量的那一刀**：省掉一圈 p-4 + 一个标题行 +
              一个 DateLine + 一个 gap ≈ 110px，右栏正是整页高度的瓶颈。
              ⚠️ 它俩本来就共用 `drinkDate` / `DateLine` / `TreatRow` / 同一张 `treat_log`（靠 kind 区分），
              拆成两张卡是「零食后加」的历史原因，不是设计。*/}
          <section className={CARD}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h2 className={CARD_TITLE}>饮品 · 零食</h2>
              <span className="text-sm text-muted-foreground">
                本月 {monthCount} 杯 · {snackMonthCount} 次
              </span>
            </div>
            {/* 两档切换：选哪档就只显示哪档的表单和清单 */}
            <div className="mt-2 flex gap-1.5">
              {([["drink", "🧋 饮品"], ["snack", "🥜 零食"]] as const).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => nav(k === "snack" ? ["snack"] : [])}
                  className={cn(
                    "rounded-full px-3 py-1 text-sm transition-colors",
                    treatTab === k ? "bg-primary text-primary-foreground" : "border text-muted-foreground hover:bg-accent",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className={cn("mt-2 space-y-2", SUBCARD)}>
              {/* 日期是两档共用的——点一次月历，饮品和零食都补记到那天 */}
              <DateLine date={drinkDate} today={today} onBackToToday={() => setDrinkDate(today)} />
              {treatTab === "drink" ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {SUBTYPES.map((t) => (
                      <button
                        key={t}
                        onClick={() => setDSub(t)}
                        className={cn(
                          "rounded-full px-3 py-1 text-sm transition-colors",
                          dSub === t
                            ? DRINK_COLOR[t].chip + " font-medium"
                            : "border bg-card text-muted-foreground",
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Input value={dBrand} onChange={(e) => setDBrand(e.target.value)} placeholder="品牌（喜茶…）" className="w-28 bg-card" />
                    <Input value={dName} onChange={(e) => setDName(e.target.value)} placeholder="名字（芝芝莓莓…）" className="min-w-28 flex-1 bg-card" />
                    <select
                      value={dSugar}
                      onChange={(e) => setDSugar(e.target.value)}
                      className="h-9 rounded-md border bg-card px-2 text-sm"
                    >
                      {SUGARS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <Input type="number" value={dCal} onChange={(e) => setDCal(e.target.value)} placeholder="kcal" className="w-20 bg-card" />
                    <Button onClick={addDrink}>记一杯</Button>
                  </div>
                  {/* 空态不显示「今天还没记…」（Rosie 2026-07-29 要求删）——表单就在上面 */}
                  {shownDrinks.length > 0 && (
                    <div className="space-y-1.5">
                      {shownDrinks.map((d) => (
                        <TreatRow
                          key={d.id}
                          dot={drinkColor(d.subtype).dot}
                          text={[d.brand, d.name].filter(Boolean).join(" ") + (d.sugar ? ` · ${d.sugar}` : "")}
                          calories={d.calories}
                          onDelete={async () => {
                            await deleteTreat(d.id);
                            reloadTreats();
                          }}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {SNACK_SUBTYPES.map((t) => (
                      <button
                        key={t}
                        onClick={() => setSSub(t)}
                        className={cn(
                          "rounded-full px-3 py-1 text-sm transition-colors",
                          sSub === t
                            ? "bg-amber-100 font-medium text-amber-700"
                            : "border bg-card text-muted-foreground",
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={sName}
                      onChange={(e) => setSName(e.target.value)}
                      placeholder="吃了什么（一小把巴旦木…）"
                      className="min-w-32 flex-1 bg-card"
                    />
                    <Input type="number" value={sCal} onChange={(e) => setSCal(e.target.value)} placeholder="kcal" className="w-20 bg-card" />
                    <Button onClick={addSnack}>记一笔</Button>
                  </div>
                  {shownSnacks.length > 0 && (
                    <div className="space-y-1.5">
                      {shownSnacks.map((s) => (
                        <TreatRow
                          key={s.id}
                          dot="bg-amber-500"
                          text={[s.subtype, s.name].filter(Boolean).join(" · ")}
                          calories={s.calories}
                          onDelete={async () => {
                            await deleteTreat(s.id);
                            reloadTreats();
                          }}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>


          {/* 月历：饮品零食共用（点某天两边都补记到那天）。
              flex-1＝这一栏的剩余高度归它，日历本身照旧顶对齐 */}
          <DrinkCalendar
            drinks={drinks}
            snacks={snacks}
            selected={drinkDate}
            onSelect={setDrinkDate}
            className="flex-1"
          />
        </div>
      </div>
    </div>
  );
}

const supplementModule: AppModule = {
  manifest: {
    id: "supplement",
    name: "饮食",
    icon: Utensils,
    description: "补剂 + 三餐记录 + 饮品日历打卡",
    defaultSize: { w: 1, h: 1 },
  },
  Card,
  Page,
};

export default supplementModule;
