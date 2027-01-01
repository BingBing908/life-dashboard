# life-dashboard 项目说明

Rosie 的个人工具：模块化仪表盘。工作日在电脑/网页用，周末在 iPad。中文交流。

> ⚠️ **这份文件每次会话全文自动加载，所以必须小**（2026-11-30 从 286 KB 拆过一次，12-30 又从 57 KB 压到现在）。
> 往这里加东西的判据＝**「不知道这条就会把事做错」**。经过、来历、她的原话、已退役的方案**写进 `private/`，不要写这里**。
> 这里每条规矩只留结论；想知道为什么这么定、当时怎么翻的车 ⇒ 在 `private/规矩详解.md` 里搜关键词。
>
> | 要查什么 | 读哪份 |
> |---|---|
> | 产品定位 / 每个设计决定的理由 / 她是谁 | [PRODUCT.md](private/PRODUCT.md)（换对话时值得读一遍） |
> | 这里某条规矩的来历和完整版 | `private/规矩详解.md`（压缩前的原样存档） |
> | 某个模块的实现细节、踩坑史、**文件地图** | `private/模块详情.md` |
> | 日日学每个板块的完整配方、内容规则、批改格式 | `private/喂养详情.md` |
> | 手机适配 / 三次数据覆盖事故 / 作息调整史 | `private/历史-适配与事故.md` |
> | 历次改版流水账 | `private/历史-路线图.md` |
>
> **改某个模块之前先读 `private/模块详情.md` 里它那一段；写日日学内容之前先读 `private/喂养详情.md` 里那个板块那一段。**

## 公开仓库的边界（2027-01-01 定；越过一次线，整个仓库删掉重建过）

这个仓库和线上站点都是**公开的**。**下面这些一个字都不许进仓库**——代码、注释、文档、提交说明都算：
公司名和公司里任何系统／项目／流程的名字、内部数字、同事和客户；找工作、换工作的打算；
体检、诊断、身体数据；住在哪、和谁住；薪资；所在城市；带日期的整套作息表。

- 这类内容只进 **`private/`**：私有仓库 `life-dashboard-notes` 克隆在这个文件夹里，公开仓库的 `.gitignore` 挡着它。
  **改完 `private/` 里的文件，要在那个文件夹里单独提交、推送**（它是另一个仓库）。
- `private/personal.md` 记着她本人的目标、起点、作息和当前进展，**每次会话开头读一遍**（下面这行是自动引入）：

@private/personal.md

- 这台机器上没有 `private/` ⇒ 私有仓库还没克隆到这里。先跟她说，别凭印象补。
- **提交署名只用 GitHub 的匿名邮箱**（已写进本仓库的 git 配置；换了机器先 `git config user.email` 看一眼，
  不是 `…@users.noreply.github.com` 就别提交）。**重建之前的旧历史不要再推上来。**
- 写文档和注释时讲「做了什么、为什么这么做」，别讲「她这个人怎么样」。拿不准进不进 ⇒ 进 `private/`。

## 技术栈

- **桌面端** Tauri 2（Rust 壳）+ React 19 + TypeScript + Vite；**UI** Tailwind v4 + shadcn/ui（**Base UI 版**，组件在 `src/components/ui/`）。
  ⚠️ trigger 用 `render` prop，不是 `asChild`；`<SelectValue>` 要传 render 函数 `{(v) => 名字映射}`，否则显示原始 value。
- **主题**（`src/index.css`）：白底＋深浅蓝，primary ≈ oklch 0.66 0.125 252（**别调深**），`--radius` 0.8rem，字体幼圆。
  **粗体也保持幼圆、不要黑体。** 新板块用 `BLUE_MAIN`/`BLUE_SOFT` 两阶蓝，别配彩虹色（保留的语义色只有健康绿、书影粉）。
  整站换色先出视觉稿让她选——她对颜色的偏好要看了实机才作数（蓝→绿→蓝折返过一次）。
- **数据** SQLite，`src/lib/db.ts` 自动判环境：Tauri → tauri-plugin-sql（文件 `portwritingtool.db`，迁移在 `src-tauri/src/lib.rs`，现 **v16**）；
  浏览器 → sql.js + localStorage（key `pwt-sqljs-db`），建表 SQL 在 `src/lib/schema.ts`。SQL 占位符用 `$1..$n`。
- **云端** Supabase，本地库仍是工作库，`src/lib/sync.ts` 做全量双向合并（见「云端同步」）。

## 架构约定

- **一切功能皆模块**：`manifest` + `Card` + `Page`（接口在 `src/modules/types.ts`），在 `src/modules/<名字>/` 自包含，`registry.ts` 注册一行上架。
- **不把功能硬编码进壳子**（`App.tsx`、`components/dashboard/`）。唯一例外：`DashboardShell`＝今日总览，**只读**汇总各模块数据；新模块想上总览就在那里加一块。
- 业务表都带 `id`(UUID)/`created_at`/`updated_at`/`device_id`/`deleted_at`。
- **通用件别重写**：`EditableText`、`Collapse`、`DoneToggle`（三态：已完成／未完成＝今天做不了；按钮放行首）、`QuickAdd`、
  `lib/openLink.ts`、`lib/dates.ts`（日期）、study-plan/data 的 `dayNumOf`（周几的唯一实现）、`lib/hashRoute.ts`。
  ⚠️ **时间戳（`done_at` 这类 ISO 串）要取「哪一天」一律走 `localDateOf`，别 `.slice(0, 10)`**——那是 UTC 的日期，凌晨到早上八点做完的事会记到前一天。
- **路由**是 hash：`#/<模块id>/<子路径>`。`parseHash` 只取第一段，子路径归模块自己用 `useSubPath(moduleId)` 解析（默认值不占段）。
  带 id 进来但数据还没读完 ⇒ 先渲染「加载中…」；删掉当前打开的那条要 `nav([])`；多级路径回顶层只调最外层那个 setter 一次。
- **单个文件别再长过 ~600 行**（2026-12-30 把日日学 2622 行、时间轴 1867 行、饮食 1020 行拆开了，文件地图在 `private/模块详情.md` 末尾）。
  新组件、新纯函数开新文件，别往 `index.tsx` 里堆。跨模块要判「这条看完没有」⇒ 引 `study-log/entryState`，别引 `study-log` 的 index。

## 模块现状

`registry.ts` 注册 10 个：时间轴 `study-plan` / 日程 `schedule` / 待办 `todo` / 饮食 `supplement` / 日日学 `study-log` /
项目台账 `projects` / 小表格 `mini-table` / 书架 `bookshelf` / 备忘录 `notes` / 备份 `backup`。打卡 `habit-checkin` 嵌在待办页右栏。

### 动数据前必须知道的（违反就会丢她的记录）

- **铁律 1 · 时间戳**：写云端任何行，`created_at`/`updated_at` **必须是真实当前时间**（`date -u`）。
  同步是「最后写入胜出」，**一个未来时间戳会永久压住她之后的所有编辑**。
- **铁律 2 · 软删**：所有查询过滤 `deleted_at IS NULL`，删除一律软删。
- **铁律 3 · 模块内会「换页」的状态一律进 hash 子路径**（列表→详情、板块、tab），否则一刷新就被弹回模块首页。
- **铁律 4 · 变更只影响今天及以后**：`plan_items` 有 `valid_from`/`valid_to`。**所有编辑走 `editItemFrom`**
  （旧行封存到昨天 + 新行从今天起），删除走 `retireOrDeleteItem`。⚠️ **修错 ≠ 改计划**：
  「从今天起换做法」⇒ 拆行；「这个格子本来就填错了」⇒ **原地 PATCH 原 id**（打卡一条不丢）。
  - `editItemFrom` **返回从那天起管这件事的那一行的 id**（拆了行就是新 id）：调用方手里还攥着旧 id 的要跟着换。
    新行的 `valid_to` 跟旧行一样；已经结束的旧行（`isEnded`）不会再拆出新行。
    它和 `retireOrDeleteItem` 都是**排队执行、进来先按 id 重读这一行**再判断（页面手里的对象可能是旧的：连点、同步没刷新视图）；
    先插新行再封旧行；今天起的勾和笔记按「新行那天还排不排」逐条跟过去。**这两个函数在浏览器里用内存库实跑过，改它们之前先看 `private/规矩详解.md` 搜「实跑」。**
  - 日程页「只改周 X」「仅这一天」是新建一条来管那一天：建完要 `moveMarksTo` 把那天的勾挪过去，**选中换到新建的那条**（不是 `editItemFrom` 返回的那条）。
  - ⚠️ **从一个条目拆出去的副本（拆周几、一行拆多行、往块里加一条）必须带 `...spanFrom(原条目, 今天)`**，
    否则副本没有结束日，会穿过后面几档作息、和它们并排出现。「仅这一天」的条目 `valid_from`＝`valid_to`＝那一天。
- **改表结构四处同步**：`lib.rs` 加迁移 + `schema.ts` 的 `SCHEMA_SQL` + `schema.ts` 的 `BROWSER_MIGRATIONS`
  （**只给已有表补列**；新建表不用进这里）+ `supabase/schema.sql`（她到 SQL Editor 跑）；新表还要进 `sync.ts` 的 `TABLES`。
  ⚠️ **云端 DDL 必须自己 curl 验，别信「她说跑了」**：`PATCH …/<表>?id=eq.__nonexistent__` 带新列，
  **204＝列在**，**400 `PGRST204`＝列不存在**。缺一列会让那张表**整批上传失败**。
- **跨模块一律引用单一来源，别复印**。凡是「同步一份过去」的方案都会在删除/改名上漏（这个错犯过两次）。
- ⚠️ **「一键同步」`resetToSeed` 已整个删除，别加回来**（三次数据覆盖事故的唯一签名）。
  改她的作息＝去日程页改，或直接 PATCH 云端 `plan_items`。**改 `seed.ts` 不会生效**，它只服务新装机。
  种子 id 是确定性的（`seedUuid(key)`），新增种子条目保证 key 唯一。

### 写 UI 前必须知道的

- **组件（尤其含 `<input>` 的）必须定义在模块顶层**，不能嵌在页面组件函数体内——否则每次重渲染都卸载重挂，输入框失焦（「只能打一个字」）。
- **草稿型输入**（三餐、备忘录）：非受控 + `key=` + **刻意不写 effect 跟 props 同步**（否则云同步冲掉她正在打的字）；
  ⚠️ 正因为草稿只取一次初值，**调用方必须等库读完才渲染它**，否则「库里有字、框里是空的，一存就清空」。
- **页面全宽**：根节点 `PAGE`，**不加 max-w**；全宽后网格要多给一档断点，否则宽屏上卡片被拉成长条。
- **卡片规格单一来源 `src/lib/ui.ts`**（`CARD`/`SUBCARD`/`CARD_BTN`/`CARD_TITLE`/`PAGE`/`TWO_COL`/`READ_BODY`/`READ_TITLE`），**别手写那串 class**。
  只有两级：`CARD`（页面上的一块，标题放卡内）／`SUBCARD`（卡内一小块；里面的 `<Input>` 加 `bg-card`）。
  例外别「统一」掉：带 accent 边框的卡内功能面板（默写框、作业框、经期提示）保持 `rounded-lg` + 自己的配色。
  `CARD_SUB` 已删，别加回来（通用 utility 组合不值得起名）。替换后必查「导入了没用」。
- **密度分两套，别统一回一种字号**：仪表型（总览/饮食/小表格）求一屏看完，字小行密；
  阅读型（日日学正文）用 `READ_BODY`/`READ_TITLE`——只用在内容上，不用在徽标、按钮、磁贴预览这些界面元件上。
- **两栏**用 `TWO_COL`，别用内联 `style={{gridTemplateColumns}}`（没有断点）；`minmax(0,…)` 不能省。
- **剩余高度要给吃得下它的元素**（输入框、可滚区域、图表），别给某个块的外框——否则长出来的只是留白。
- ⚠️ **饮食页**（全站最挤，**别凭猜改**，必须开 `npm run dev` 看）：纵向比别页紧一档、刻意不套 `PAGE`；右栏四块固定高度是瓶颈；
  **别用栏内 `overflow-y-auto` 把它压成一屏**（卡片描边被裁、还多出横向滚动条）——宁可整页滚，要短就减内容。
- **窄屏**：凡是「文本列 + 若干 `shrink-0` 兄弟」的 flex 行，一律 `flex-wrap` + 文本列给 `min-w-[7~8rem]`，
  **别写裸的 `min-w-0 flex-1`**（这个病复发过五次）。兄弟是一整组固定宽度的格子时：文本列 `flex-auto`、那一组包成 `ml-auto shrink-0`。
  多栏 grid 的窄屏那一档必须显式 `grid-cols-1`。
- **表格列宽**：shadcn 的 `TableHead`/`TableCell` 默认不换行。要列窄得下来：格子显式 `whitespace-normal`、长表头叠两行；
  **按 1024px（iPad 横屏）算一遍列宽之和**再定 `min-w`。

### 日日学的判定逻辑（写内容/改复习前必读）

- **`entryDone(e)` 三条分支**（`study-log/entryState.ts`）：①要默写的（古诗/精读/英语谚语）看 `dictState(meta)`——
  **文章和单词本各记各的**；②`gradedByHomework`（`meta.exercise === true` **或** `kind === '练笔'`）看 `meta.homework`；
  ③其余看 `meta.done`。**别在组件里重算，也别拿 board/kind 猜——判据要显式。**
- **古诗注入硬要求**：`meta.recite`（纯诗）**必须填**，且 body 小节名必须是 **`【原诗】`**（不是【原文】）。
- **recall 型复习**（成语/PM概念/FDE技术点/AI术语卡）：body 要有 **`【一句话定义】`** + `meta.recallAnswer` **显式给答案**；
  定义里别出现答案词；答案形式有歧义就在定义末尾注明「答英文/答中文几个字」。
  **还没看过的 recall 卡不排复习**：判断在 `anchorOf`（没看过＝没有锚点；看过的锚点不早于看完那天），别挪回 `isDueToday` 那个出口。
- **「今天复习几条」一律走 `reviewQueue`**（`review.ts`）：每天封顶 `REVIEW_DAILY_CAP=10`，其余顺延。
  ⚠️ 别直接数 `dueEntries().length`（那是欠了多少，不是今天做多少）。积压期间**不显示「晚了 N 天」是故意的**。
- **复习排程锚点＝上一次实际作答那天**（`REVIEW_GAPS=[1,2,4,8,15]`，`anchorOf`）；**答错记 `fail` ⇒ 级数清零 ⇒ 明天还出现**（队列里上一次答错的排最前，积压时也不会被挤到几天后）。
  ⚠️ 同一个事实有多个展示口时，**只改共同上游 `anchorOf`，别在出口贴补丁**。
- `meta.words` 的 **`en` 只能放纯英文**，音标注释一律进 `cn`。
- **加新的复习类型必填 `mode` 和 `since`**（否则老条目一开通就顶着「晚了 96 天」的假数字）。

### 各模块最容易踩的坑

- **总览**（`components/dashboard/`）三档：默认／`#/dashboard/full`（回来模式下的「看完整总览」＝平常的总览，**休眠的照样收着**）／`#/dashboard/all`（什么都不收）。
  - **回来模式**（`comeback.ts`）：今天之前最后一次留痕距今 **≥4 天** ⇒ 只给三件事（一道代码题／今天的复习／一件待办）。
  - **收起休眠**（`dormant.ts`）：时间轴／打卡／卡路里／体重各自 **≥30 天**没留痕 ⇒ 收起，用一次自动回来。日日学、待办永远不收；从没用过不算休眠。
  - 两者都是**纯只读推导，不存「模式」状态**，共用 `tableTouches` 一次查询。「留痕」＝`ACTIVITY_TABLES` 的 `updated_at`
    + 待办 `done_at` + 日日学 `meta.doneOn`/`revs`/`work.at`。⚠️ **别把有播种或我会直接改的表加进去**（plan_items/habits/study_entries 的 updated_at）；
    ⚠️ 反过来，**我直接 PATCH 云端 plan_checks/meal_log/plan_notes 等会被算成她的痕迹**。新表要进 `ACTIVITY_TABLES` 才读得到。
  - **四条线的目标**（`goals.ts`）存在 `app_settings` 的 `goal:*`，读当前目标走 `getGoals()`；`seed.ts` 里的常量只是默认值。
    过了验收日不倒数成负数；`goal:folded` 存的是**被收起的那个日期**，别改成布尔。
- **备份 `backup`**：15 张表存成一个 JSON；恢复＝先同步成功、再逐条比对、她自己勾。
  ⚠️⚠️ **恢复绝不能改成「整库换回备份」**。默认只勾「现在彻底没有的」；永远不删东西。
  新表进了 `TABLES` 就自动进备份；有唯一约束的还要进 `backup/data.ts` 的 `NATURAL`。备份文件别进仓库。
- **项目台账 `projects`**：存 `study_entries` 的 board=`project`，`entry_date` 刻意为 null。
  ⚠️ 改 meta 一律走 `editProject`（排队 + 每次重读再合并）。⚠️ 云端谁都能读：**我别往里填公司的客户名、数字**，内容由她自己写。
- **课程／运动**同属 `track='sport'`：**只有 18:30 开始的算课程**（`isClassStart`，时间轴和周表共用），其余都是运动。别在 18:30 排运动。
  ⚠️ 时间轴的 `domains` 列表**必须非空**（周末没有工作域，数据没读完那一帧会被滤空 ⇒ 整页白屏过）；**验时间轴要拨到周末再看一遍**。
  **周末加班**：周末平时不出工作域；日程里那天排了「工作」块，或有明确排在当天／当天做完的待办才出（后一种不带钟点、不参与自动跟随）。
- **时间轴 `study-plan`**：当前一日简览，只有「当前／本周」两个视图（「今天」「路线」已删，别加回来——和日程重合）。`DOMAINS`（`domains.ts`）按**时间窗口**把一个 track 切成多个域；
  ⚠️ `weekdaysOnly`/`weekendOnly` **是一对，少一个就串域**；工作域时段**从日程的 frame 块读**，不写死。
  时间轴里的删除＝「今天不做这个」，临时加的＝只记今天；要每周重复去日程页加。
- **日程 `schedule`**：竖排周历，「本周／下一周」两档（`#/schedule/next`），**没有任意翻周**。
  周中改了「只影响以后」的东西，本周已过的列不会变 ⇒ **让她点「下一周」看**，别为了当周看得见而破例原地改。
  ⚠️ 「仅这一天」＝她看着的那一周里的那天；双击空白加待办落在**双击的那一列的日期**；高亮今天按 `d.date === today`，别按周几。
  ⚠️ 没有「工作」块的那天只挂明确排在那天的、或那天做完的待办（`looseTodos`）。
  ⚠️ **「某天挂哪些待办」只有 `todo/data` 的 `todosOnDate` 一处**（时间轴「当前」「本周」和日程共用），别在页面里再写一份。
  ⚠️ 时间轴 `index.tsx` 里 `workTodos` 必须定义在 `overtimeNoBlock` **前面**（周末渲染中途就会用到；挪到后面＝周末整页白屏）。
  ⚠️ **编辑条目时传给 `editItemFrom`／`createItem` 的必须是没套经期的原始条目**（日程 `rawItems`、时间轴 `rawOf`），否则经期文案会被写成正式说明。
  时间轴在经期模式下改「换成别的」那类条目的标题、说明，写的是 `period_title`／`period_detail`（`forPeriod`），平时的内容不动；日程页的编辑区始终是平时的内容。
- **待办 `todo`**：四象限 + 今天。已完成按 `done_at` 分流。**放久了的**（`isStaleTodo`：没做完且 30 天没动）收在页顶一行。
  ⚠️ **「今天要做」的口径有五处**：待办页、总览顶排、时间轴工作域、日程周视图、回来模式——都要带 `!isStaleTodo` 和 `!isStaleStudyTodo`，新增读待办的地方别漏。
  ⚠️ **我直接 PATCH 云端 `todos` 会刷新 `updated_at` ⇒ 等于替她点了「还要做」**。
- **饮食 `supplement`**：三餐**显式确认提交**（不自动存）；热量由我在对话里算，App 不内嵌模型。
- **日日学 `study-log`**：内容全部由我注入云端。**主板块＝代码／英语／AI**（`boards.ts` 的 `CORE_BOARDS`），其余收进首页折叠。
  ⚠️ **收起来的板块不催也不排复习**：凡是「今天该看几条／复习几条」先过 `inUse(entries, active)`。
  - **代码练习** `#/study-log/code[/<id>|/scratch]`（`code/`）：Python 在浏览器 worker 里跑（Pyodide 随站发布）。
  - **新概念** `#/study-log/english[/<id>[/do]]`（`nce/`）：判题只在 `judge.ts`，**宁可放过别误判**；改它或加课之后把全部 `a`／`no` 跑一遍。
    判过还没改的题不重复计错（错两次才给看答案）。**课文原文不进库**（版权）。进单词复习的只有她答错过的词。
    她写的名词后面的 `'s` 当 `is`、填空只写带空的那一句，都算对——答案表里不用再补这两种写法。
    ⚠️ 反过来不成立：**题面自带「名词 's ＝ is」的填空**（`The kettle's ___.`）要认整句写 is 的，得在那题的 `a` 里显式加一条整句
    （判题分不清所有格和 is，自动摊开会把 `Tom is box` 判成对）。
    ⚠️ 讲拼写规则别写成「短词就双写」：是「一个元音字母 + 一个辅音字母」结尾才双写，末尾是 w、x、y 的直接加（2027-01-01 订正过）。
  - ⚠️ 代码题和新概念课组**没做的 `entry_date` 是 null**、按 `sort_order` 走，做完才填日期——别给没做的挂日期，否则又变成欠账。
  - **答案集** `#/study-log/answers`：只认 `【批改 · X】` 的字母档和 `【一句话心法】` 整节——**这两节的名字一个字别改**。
  - **遮住重做** `#/study-log/redo/<id>`：每一版存进那道题的 `meta.redo`（`[{on, text, fb?}]`）。**不参与 `entryDone`、不进复习队列**。
- **打卡 `habit-checkin`**：周表 + 月历热力图。深浅＝那天打了几项，**不是完成率**（算不出分母，别补）。
  ⚠️ **`seedIfEmpty`／`seedHabitsIfEmpty` 的返回值不能当清单用**（会话级缓存的单例）：播种归它，数据现查。
- **小表格 `mini-table`**：周复盘中枢，部分行从别的模块**实时算**（`sources.ts`），不复制数据。月视图不落库、没有达成率（没记录的格子是「—」）。
  ⚠️ 「日均热量」只平均三餐都算了热量的天；时间轴周表数完成记录时已删的条目也算（`ctx.gone`）。
  ⚠️ 周表「工作」行读 `listDoneTodosEver`（**含已经从待办页清掉的**）：换回 `listTodos`，她一点「清除已完成」那一周就空了。
  ⚠️ 给周表加一行自动行＝三处一起加：`autoItems`、`compute`、`daily`+`monthKinds`。「某天哪条线做了什么」只有 `planDayTitles` 一处。
- **备忘录 `notes`**：**刻意无 title 列**（标题取第一行）、自动存、不进任何统计。

## 日日学内容喂养（每个板块的完整配方在 `private/喂养详情.md`，写之前去读那一段）

目标和她的起点在 `private/personal.md`，写内容前要知道。这里只留硬规矩：
⚠️ 代码从 Python 基础讲起、一律**她亲手写**，AI 只解释报错和概念；英语从新概念第一册的难度出发，别拔高。
分阶段的路线在 `study-plan/roadmap.ts`（五阶段 + 6 月 30 日检查点；改阶段 `id` 前先查云端有没有 `roadmap:*`）。

### 怎么写（固定动作，别跳）

1. **先读后写**：`curl ".../study_entries?board=eq.<板块>&deleted_at=is.null&select=kind,title,entry_date&order=entry_date.desc"`，
   别重复讲过的。⚠️ 古诗必须**查全库 `kind=eq.古诗`**。
2. URL `https://mqzvjrhfvjjuanjkwfsw.supabase.co/rest/v1/study_entries`，Header `apikey:` + `Authorization: Bearer`
   （key 在 `src/lib/supabase.ts`，是公开值）。写＝POST 数组 + `Prefer: resolution=merge-duplicates,return=minimal`。
3. **id** `<board>-<YYYYMMDD>-<slug>`；**`entry_date` ＝她查看那天**。
4. ⚠️ **时间戳用真实当前时间**（铁律 1）。
5. ⚠️⚠️ **`meta` 覆盖铁律**：upsert 是**列级整体替换**。改已发布条目的文案时 **POST 里绝对别带 `meta`**
   （她的 `myNote`/`artAtt`/`revs`/`done`/`homework` 全在里面）；非改 meta 不可就**先 GET 再合并**。
6. ⚠️⚠️ **交付的最后一句必须是「刷新页面」**——后台同步刻意不刷新视图。
7. ⚠️⚠️ **perl 处理云端 JSON 必加 `-Mutf8`**（否则中文比较静默为假）；输出 JSON 用 `JSON::PP->new->ascii(1)->encode`；
   **含中文的 payload 写临时文件 `-d @file`**。
8. ⚠️ **批量 POST 里每条的 key 集合必须完全一致**（否则整批 400 `PGRST102`）；没有 meta 的给 `"meta": null`。
9. **注入前跑脚本自检**：recall 卡题面抽得出、答案被遮、不泄题；古诗有 `meta.recite` 且 body 是 `【原诗】`；`[[词]]` 都有 glossary；行内标记成对。

### 份量（2026-12-30 起）

| 板块 | 频率 | 配方 |
|---|---|---|
| **代码** | 工作日午休一道；周一三晚上、周日上午写小程序 | 题库按顺序推进、不挂日期（`content/code-lessons-*.txt`，现有 001–060）。她自己写，页面自动判 |
| **英语** | 新概念第一册**两天一组**（早上看 B 站网课，午休做站上的练习，页面当场判） | `content/nce-1*.txt`，现有 L5–48 共 22 组。**别等她报课号** |
| **AI** | 一周最多两张术语卡 | 只有术语卡；速览/长文停了 |
| **项目日志** | 周五，她自己写在项目台账里 | 我不替她写 |
| 其余板块（PM/FDE/语文/历史/商金…） | **点名才更** | 都收在首页折叠里，内容没删 |

- ⚠️ **动手前先看余量**：代码没过的题 **< 10 道**、新概念没做的 **< 5 组**就备下一批。术语卡有两张以上没看就不加。
- **出作业的条目要写 `meta.exercise: true`**；没出题就别写。代码题不用这个 key。
- **加一批代码题**：`content/code-lessons-3.txt`（格式见 `content/build-code.pl` 开头）→ `perl content/build-code.pl` →
  **在线上页面的 Pyodide 里把每道的 solution 和讲解例子都跑一遍**（solution 全过、starter 一道都不能过）→ POST（`resolution=ignore-duplicates`）。
- **她做完之后我要接的活**（都是**先 GET 整份 meta 再合并**）：
  新概念 `meta.work.mine`（她觉得自己写的也对）⇒ 对的补进那题的 `a`（同时改 `content/`），不对就告诉她为什么；
  「看看我写的」⇒ 读 `meta.code.src`／`say`，点评写进 `meta.fb`，**指出哪一行、为什么，别直接贴整段更好的代码**；
  「批一下我重做的」⇒ `meta.redo` 里最新那条没有 `fb` 的，点评写进那一条的 `fb`（朴素文本），**别动 `meta.homework`**。

### 内容规则（最容易漏的；其余看详情文件）

- **PM/FDE 卡只有四块，不许嵌第三层**：【先别往下看，想 30 秒】→ 正文（含【一句话定义】）→【接到你项目上】→【合上页面自测】。
  一张卡一个概念、一次只引入 1 个新术语；同一天的几条不许互相引用。
- **批改写进那道题自己的 `meta.homework`**，固定五节：**【原文】→【批改 · X】→【修改建议】→【示范改写】→【一句话心法】**，
  ⚠️ **分数那节别漏**（A / A- / B+ / B / B-）。行内标记 `**粗体**` `!!红字!!` `!!!红粗!!!` `[[术语]]`，**每个标记必须在同一行内**；
  嵌套只支持 `!!红字里 **粗体** !!` 一种。
- **生僻字必须注音**，也要收「不生僻但意思容易滑过去」的字。
- `[[术语]]` 的 `meta.glossary` 是**展开版**（280–390 字，分段写）；⚠️ **释义弹层是朴素文本，里面不许有 `**` `!!` `[[]]`**。

### 进度指针（每次写内容前对一眼）

- **代码**：001–060 已注入（说话／判断／循环／列表／字典／函数／出错和文件／和模型说话）。模型那段用的是题目自带的假模型 `model.py`。
  **下一批**＝在她自己电脑上装 Python、调一次真接口（key 只放她本机），再到工具调用。
- **英语**：新概念课组备到 **L47–48**，下一批从 **L49–50**。生活场景对话停了，她点名才写。
- **AI 术语卡**已讲：推理成本/开源权重/MoE/Agent/MCP/Token计价/提示注入/延迟TTFT/双重用途/RAG/Embedding/向量库/Chunking/PII脱敏/ReRank/evals/幻觉。
  待讲：微调vsRAG、上下文窗口、Tool Calling、Multi-Agent、Guardrails、可观测性、A/B与灰度、Human-in-the-loop、数据飞轮、SLO/SLA、幂等。
  ⚠️ **她项目里做过的（evals/幂等/脱敏/缓存降本）讲的时候必须接上她的实例**——那是「补名字」不是「学新东西」。
- **点名才更的板块**停在：PM 第 9 课四大风险（带作业 `pm-20261211-q` 待批改）；FDE 缓存降本（12/11）；
  语文 成语 14／谚语 14／古诗 Day 14 春夜喜雨／名句 4／练笔 7（古诗流派轮着来）；历史 诸子百家 ⑪ 吕不韦、战国到长平之战（接下来廉颇蔺相如／信陵君窃符救赵）。
  PM 题目优先用「这个决策你当初为什么这么定」；FDE 选题优先挑她已经做过的事。

## 云端同步

- Supabase 项目 `mqzvjrhfvjjuanjkwfsw`，**隐私档位 A**：无登录、anon key + 宽松 RLS（她 2026-07-20 拍板）。anon key 本就是放前端的公开值。
- `runSync()`：逐表本地↔云全量双向合并，`updated_at` 最后写入胜出，`deleted_at` 当普通字段同步。首次进入先同步再渲染，之后聚焦 + 每 30s 同步。
  - ⚠️ **刷新视图只走 `App.tsx` 的 `bump`**：后台那几轮拉到变化只记一笔 `oweRefresh`，回前台时一起还；**她正停在有字的输入框里就不刷**（重挂会清掉没提交的字）。别在别处直接加 `syncTick`。
    **显式提交的草稿（三餐）有没提交的字时，在自己的根节点上打 `data-unsaved="1"`**，`bump` 见到它也不刷；
    默写、复习、备注这类直接在输入框上写 `data-draft="1"`（框里有字就算）。新加「写了要点提交」的输入照这个做。
    反过来，自己会存的框（备忘录）写 `data-autosaved="1"`：光标停在里面也照刷，否则别的设备的改动进不来。
  - ⚠️ **写回 `meta` 一律「先从库里重读、在它上面合并」**（日日学 `patchEntry`、书架 `saveShelfPatch`、台账 `editProject`、代码题 `saveWork`）；往数组里追加的补丁用**函数形式** `patchEntry(id, (fresh) => …)`。拿页面上的旧 meta 整份写回＝盖掉别的设备和我刚写的东西。
  - 当前页面外面包着 `ErrorBoundary`（只接渲染阶段的错，侧栏在外面）。
  - `runSync` 断网或已有一轮在跑时是「没跑就返回 false」，和「跑完没变化」长得一样。要分清的地方（备份恢复的 `settle`）**在调用之前自己判**
    （`navigator.onLine`、`isSyncing()`），别读全局的 `lastRunSkipped()`——定时同步会把它改掉。
  - 本地库落盘有 300ms 防抖；**页面已经看不见时（切后台、关页面）立刻落盘**（`db.ts` 的 `schedulePersist`），各模块在 `pagehide` 里补存的字才真的存得下来。
- ⚠️ **开发模式默认不联云**（防测试数据污染生产）；dev 里要联云手动 `localStorage.setItem('pwt-sync-on','1')`。
- **我可以直接 curl 读写云**（`…/rest/v1/<表>`）。⚠️ 批量 DELETE 会被安全分类器拦 ⇒ 让她在 Supabase SQL Editor 跑。
- **铁律：个人 API Key 绝不进 GitHub，也不建议「加密后提交」**。需要时由她在运行时填进自己浏览器的 localStorage；要 App 自动调模型的正解是服务端代理（二期）。
- ⚠️ **免费版闲置约 7 天自动暂停** ⇒ 全部表报 `Failed to fetch`。**判据：挂 1 张＝那张表的事（建表/缺列）；全挂＝连接层的事，跑 SQL 没用。**
  她去 dashboard 点 **Resume project**（别点 Upgrade to Pro），数据不丢。暂停期间**别让她清浏览器数据**。
- **断网**（`navigator.onLine === false`）时 `runSync` 直接返回、不试，`online` 事件来了马上跑一轮；横幅在没有失败记录时也会说「没联网」。
  ⚠️ 别把这道判断去掉：请求发不出去时一轮同步要空转好几分钟，这期间网回来了也排不上。
- 同步失败横幅自己会判原因（`lib/syncDiagnosis.ts`）：她发横幅截图时**先读横幅上的结论和「原始报错」那行**，别从头 curl。
  新增一种失败模式就在 `classifyMessage`／`diagnose` 里加一类。连接层的结论**看探测结果**，别等一轮同步跑完（真故障时一轮要七八分钟）。

## 部署与验收

- GitHub `BingBing908/life-dashboard`（master，公开仓库）。推 master ⇒ Actions 自动部署到 https://bingbing908.github.io/life-dashboard/。
- **`try/**` 分支只构建、不部署**（2026-12-30 加）：没把握的改动先推 `try/<名字>`，构建绿了再合进 master，线上不受影响。
- ⚠️ **2027-01-01 的修复都在本地分支 `fix-0101` 上，线上还没有**（公开仓库等她删掉重建；逐项状态在 `private/审计清单-20270101.md`）。
  她建好新仓库后推上去的是这个分支的顶端，推成 `master`。
  **离线外壳、同步核心的改动各在一条单独的本地分支上，没有合进 `fix-0101`**（分支名和上线前要实测的步骤在审计清单「隔离分支」一节）：
  这两处错了就是白屏或丢数据，必须先在真实浏览器里按步骤测过再合，别因为构建是绿的就顺手合进去。
- **看 CI 不用 token**：`curl https://api.github.com/repos/BingBing908/life-dashboard/commits/<sha>/check-runs`；
  报错在 `annotations_url` 里（公开可读，workflow 里那段 `::error::` 别删）。构建 + 部署约 2–4 分钟，用 `run_in_background` 等。
- ⚠️ **不是每台机器都有 Node**（没有就跑不了 `npm run build`／`npm run dev`；先 `node -v` 问一下，哪台有写在 `private/personal.md`）。没有 Node 时的验收路径：
  1. 纯逻辑改动：手工自检「导入 + 局部变量」无孤儿（`noUnusedLocals`/`noUnusedParameters` 开着）→ 推 `try/**` 看构建。
  2. 部署后等线上 bundle 文件名变 → 内置浏览器打开线上页实看（桌面 + 375px）。
     **尺寸以量出来的为准**（`scrollWidth` 对 `clientWidth`），**颜色／高亮以 `getComputedStyle` 为准**（截图会拍到过渡帧、手机截图有时是放大裁切的）。
  3. **涉及布局的改动别在没有 Node 的机器上改**（尤其饮食页）。
  4. **成批搬代码／拆文件**：用 `tools/split/`（浏览器里的 TypeScript 编译器算每段用到的名字，生成 import，校验和核对后落盘）。别手工搬。
- ⚠️ **要点「会写她数据」的按钮时用写入沙箱**（`srcdoc` iframe，在 bundle **之前**注入脚本：拒掉发往 supabase 的非 GET、吞掉 `pwt-` 的 localStorage 写入）。
  验完删 iframe，再 curl 云端确认没有行被改。要看「过几天之后」的样子＝同一个沙箱里把 `Date` 往后拨，**拨时间的沙箱必须拦全部写入**（否则写出未来时间戳）。
  模拟同步故障同理：必须在 bundle 之前换掉 `window.fetch`。做法细节在 `private/规矩详解.md` 搜「写入沙箱」。
- **别对她的生产数据做测试写入。**
- 一次改好几个文件用 `tools/apply-patch.pl`（补丁文件里原文、新文照抄，不用转义；有一处对不上就一个文件都不写）。

## 离线外壳（2026-12-30）

三个零件：`public/sw.js`（怎么回应请求）、`vite.config.ts` 的 `precacheList`（构建时生成清单 `precache.json`）、`src/lib/offline.ts`（页面空闲时照清单把文件存到设备上、清旧版本）。

- ⚠️⚠️ **sw 的策略别改成全缓存**：`index.html` 网络优先（4 秒没回应才先给上次存的），只有**地址里带版本的**（`assets/*-<哈希>`、`pyodide-<版本>/`）才缓存优先。
  HTML 一旦缓存优先，她会一直打开旧版本。
- ⚠️ **「存哪些文件」不写在 sw.js 里**：它的内容不随发版变，浏览器不会重装它。
- ⚠️ 新加「用到才下载」的文件：在 `assets/` 下的自动进清单；**不在的要手动加进 `precacheList`**，否则断网时那个功能打不开。
- Pyodide 的目录名带版本号，页面里用 `__PYODIDE_DIR__`，**别写死 `pyodide/`**。缓存名 `pwt-shell-v1` 在 sw.js 和 offline.ts 各写了一份，改名两边一起改。
- 她能在**备份页**底下看到这台设备存好了没有。

## 常用命令

```bash
npm run dev          # 纯浏览器预览（端口 1420）
npm run tauri dev    # 桌面应用开发模式（需要 Rust + VS Build Tools）
npm run build        # 类型检查 + 前端构建（提交前跑一遍）
```

## 当前进展（只记「还没完的」；和她本人有关的那部分在 `private/personal.md`）

- **2026-12-29/30 的大改造**（她说「都做」）已做完：代码练习场、项目台账、做减法（主板块收成三个）、整站备份恢复、新概念按课推进、代码题补到 60 道、拆大文件和压文档、离线可用。
  **她明确说先不做的**（等她开口）：换技术栈·重做视觉·加登录（含台账加登录）；App 里嵌模型自动批改；再给饮食、时间轴、打卡加东西。
- **待办清单是空的。别为了有事做再列新的**，等她用了之后说哪里别扭。**下一个目标定成什么是她的事，别替她填。**「定时注入」要她明确开口才做。
- ⚠️ **2027-01-11 起云端 `plan_items` 换了一套新作息**，睡前几项（英语复习、睡前拉伸、揉腹）和周末起床分三档生效（工作日早上 2027-01-02 改成不分档）。所以**同一个标题有两三行、`valid_from`/`valid_to` 首尾相接是故意的，别当重复行清掉**
  （`device_id='claude-plan27'`）；旧的 32 行封存到 `valid_to='2027-01-10'`，没删。排了什么、为什么这么排，在 `private/personal.md`。
- ⚠️ **2027-01-01 做过一轮合规检查**，还没处理完的几项（云端谁都能写带来的问题、随站分发的开源库缺许可证声明）记在 `private/personal.md` 的末尾。

## 工作习惯

- **文档随代码同步更新，但要分清写哪一份**：硬规矩 / 会让人做错事的 → 本文件（**只写结论**，每次会话都付钱）；
  经过、踩坑细节、已退役的方案 → `private/` 下对应那份；推翻或新增了一条产品决策 → 还要改 [PRODUCT.md](private/PRODUCT.md)。
  `.claude/settings.json` 的 Stop hook 会在代码提交比 CLAUDE.md 新时提醒补文档。
- 完成一块有意义的改动就提交并推送（她多台电脑切换，靠 GitHub 同步代码）。
- **本地目录名各台机器不一样**，别照着文档猜路径，用 `git rev-parse --show-toplevel` 问。
- 关于她本人的事进不进仓库，看最上面「公开仓库的边界」。薪资和所在城市连 `private/` 也不进，只留在本地记忆里。
