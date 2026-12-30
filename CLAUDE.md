# life-dashboard 项目说明

Rosie 的个人工具：模块化仪表盘。工作日在电脑/网页用，周末在 iPad。中文交流。

> ## ⚠️ 这份文件是**每次会话全文自动加载**的，所以它必须小
>
> **2026-11-30 从 286 KB 拆到现在这个大小**（她点名「token 消耗太高」）。
> 拆之前它开头写着「按需查那一段，不用通读」——**那句话是错的**，CLAUDE.md 没有「按需」，
> 它整份塞进每一次对话。这个误解正是它敢一路长到 286 KB 的原因。
>
> **往这里加东西之前，先问一句：这条值不值得以后每次会话都付一遍钱？**
> 判据＝**「不知道这条就会把事做错」**。不满足的（某次改动的流水账、已退役的方案、
> 一次性排查过程、某条内容的措辞）**写进 `docs/` 下面那四份，不要写这里**。
>
> | 要查什么 | 读哪份 |
> |---|---|
> | 产品定位 / 每个设计决定的理由 / 她是谁 | [PRODUCT.md](PRODUCT.md)（38 KB，换对话时值得读一遍） |
> | 某个模块的完整实现细节与踩坑史 | `docs/模块详情.md` |
> | 日日学每个板块的完整配方、内容规则、批改格式 | `docs/喂养详情.md` |
> | 手机适配 / 三次数据覆盖事故 / 作息调整史 | `docs/历史-适配与事故.md` |
> | 历次改版流水账、已完成/待办清单 | `docs/历史-路线图.md` |
>
> **改某个模块之前，先读 `docs/模块详情.md` 里它那一段**；
> **写日日学内容之前，先读 `docs/喂养详情.md` 里那个板块那一段。** 下面只有硬规矩，没有细节。

## 技术栈

- **桌面端**：Tauri 2（Rust 壳）+ React 19 + TypeScript + Vite
- **UI**：Tailwind CSS v4 + shadcn/ui（**Base UI 版本**）
  - 组件在 `src/components/ui/`
  - ⚠️ trigger 用 `render` prop，不是 `asChild`
  - ⚠️ `<SelectValue>` 不会自动显示选中项文字，要传 render 函数：`<SelectValue>{(v) => 名字映射}</SelectValue>`，否则显示原始 value
  - 主题变量在 `src/index.css`：⚠️ **2026-09-19 起定稿「白底＋深浅蓝」**——青绿主题只活了一天，Rosie 看了实机说不喜欢，指定白底、蓝做辅助色、**主色要比设计稿的 #185FA5 浅一档**（现在 primary ≈ oklch 0.66 0.125 252，**别调深**）。`--radius` 保持 0.8rem（圆钝钝，一个变量管全部组件圆角）。字体幼圆（`YouYuan`，非 Windows 设备回退）。⚠️ 日日学 `BOARDS` 用 `BLUE_MAIN`/`BLUE_SOFT` 两阶蓝，层次靠深浅不靠色相——新增板块别再配彩虹色。品类语义色保留：养生/运动的绿（健康）、书架电影的粉。⚠️ **主题已经蓝→绿→蓝折返一次**，她对颜色的偏好要看实机才作数——再有整站换色需求，先出 show_widget 视觉稿让她选、再动代码。
  - ⚠️ **粗体保持幼圆、不要黑体**（2026-07-27 Rosie 要求）：`index.css` 里 `strong,b,.font-semibold,.font-bold` 的 `font-family` 用 `var(--font-sans)`（幼圆优先，浏览器合成加粗），**不能**再回退到 Geist/微软雅黑那种黑体（之前那样做过，Rosie 说"不要黑体"）
- **数据**：SQLite，运行环境自动检测（`src/lib/db.ts`）：
  - Tauri 内 → tauri-plugin-sql，本地文件 `portwritingtool.db`，迁移在 `src-tauri/src/lib.rs`（`migrations()`，目前到 **v12**）
  - 纯浏览器 → sql.js (WASM) + localStorage（key `pwt-sqljs-db`），建表 SQL 在 `src/lib/schema.ts`
  - ⚠️⚠️ **云端 DDL 必须亲自验证，别信「她说跑了」**（2026-09-22 的教训）：发版后立刻 curl 验一次——`curl -X PATCH ".../rest/v1/<表>?id=eq.__nonexistent__" -H "apikey:..." -H "Authorization: Bearer ..." -H "Content-Type: application/json" -d '{"<新列>":"x"}'`：返回 **204＝列在**（0 行被改，不写任何数据），返回 **400 `PGRST204 Could not find the '<新列>' column`＝列不存在**。列不存在时这张表的**整批上传都会失败**（`sync.ts` 走 `SELECT *` + upsert，带着云端没有的列一起推），而失败原来只进 console——所以 App 顶部现在有同步失败横幅（`sync.ts` 的 `syncFailures`）。
  - ⚠️ **改表结构必须四处同步**：`lib.rs` 加新 Migration + `schema.ts` 的 `SCHEMA_SQL`（新库建表）+ `schema.ts` 的 `BROWSER_MIGRATIONS`（旧浏览器库补列，幂等 ALTER）+ `supabase/schema.sql`（云端 Postgres 加列，Rosie 到 Supabase SQL Editor 跑）。新增的表还要加进 `src/lib/sync.ts` 的 `TABLES`
  - SQL 占位符用 `$1..$n`；浏览器层转成编号 `?N`（不是裸 `?`，因为同一参数可能复用，如软删除 `deleted_at=$1, updated_at=$1`）

## 架构约定（重要）

- **一切功能皆模块**。每个模块 = `manifest`（id/名称/图标/卡片尺寸）+ `Card`（仪表盘摘要卡）+ `Page`（完整页面），接口在 `src/modules/types.ts`
- 新模块在 `src/modules/<名字>/` 下自包含（index.tsx + data.ts），在 `src/modules/registry.ts` 注册一行即上架
- ⚠️ **列表/卡片组件（尤其含 `<input>` 的）必须定义在模块顶层，不能嵌套在页面组件函数体内**——否则父组件每次 setState 重渲染都会给嵌套组件新的函数身份→React 卸载重挂载→输入框失焦（"只能打一个字"）。数据用 props 传入。踩过：study-plan 的 `ItemRow`/`ThreeRowCard` 曾嵌套在 Page 内，笔记输入框每敲一字就失焦，2026-07-20 提到顶层修复。
- **不要**把功能硬编码进仪表盘壳子（`src/App.tsx`、`src/components/dashboard/`）。例外：`DashboardShell` 是**今日总览**（2026-07-21），会**汇总各模块今日数据**——全局经期开关 + 今日完成度(**日日学/待办/时间轴/打卡/卡路里**，2026-07-30 按真实使用频率重排，见下「总览顶排」) + 本周时间轴完成柱 + 模块入口卡。它按只读方式 import 各模块 data（listItems/listCheckStatus/listTodos/getMeals/dayCalories/getCalTarget/listHabits/getCheckins/listAllEntries/entryDone）；这是"总览"的合理跨模块读取，不是把功能塞进壳子。**新增模块若想上今日总览，在这里加一块**。
- 所有业务表带同步预留字段：`id`(UUID)、`created_at`、`updated_at`、`device_id`、`deleted_at`（软删除，查询过滤 `deleted_at IS NULL`）
- 通用组件/工具：`src/components/EditableText.tsx`（点文字就地编辑）；`src/components/Collapse.tsx`（通用折叠区 title/count/hint/right/defaultOpen，待办的「历史已完成」「今天的学练计划」等复用，重复即抽组件）；`src/components/DoneToggle.tsx`（计划项**三态**开关两按钮【已完成】【未完成】，替代方框勾：pending 两键都不亮／点【已完成】=done绿／点【未完成】=skip琥珀「今天做不了」／再点亮着的键撤销回 pending；可选 canComplete 门控【已完成】。**按钮统一放在每行/卡片最前**（今日卡片、一周列表、待办页镜像、待办本体条目四处一致）。待办本体条目也用它（含已完成区），待办每条下方带**选填**「我具体做了什么」输入，存 `plan_notes`（item_id=todo.id，与今日「工作」卡片共用同一份笔记）；`src/components/QuickAdd.tsx`（通用「加一行」输入框＝输入框+按钮，自带 state、回车/点按钮提交清空，props: placeholder/cta/onAdd(text)/variant；时间轴工作域「加工作」、计划域「加计划外」都用它；日日学加书/加电影/记一笔也走它，别再内联重写）；`src/lib/openLink.ts`（Tauri 系统浏览器 / 网页新标签，全应用共用，别再各写一份）；日期用 `src/lib/dates.ts`、周几用 study-plan/data 的 `dayNumOf`（唯一实现，别在模块里重写）。
- **页面宽度约定＝全宽 `p-6`，不加 max-w**（2026-07-28 定稿，Rosie 反馈：别老做很窄很居中、离边界太远）：模块 Page 根节点统一 `<div className="p-6">`，**跟待办、今日总览一致**——它俩一直是全宽，所以视觉基准是它俩。⚠️ **不要再加 `mx-auto max-w-6xl/7xl`**：那是 2026-07-20 为了治 max-w-3xl 过窄立的中间态规则，2026-07-28 Rosie 说时间轴/饮食/日日学/小表格「都窄窄的看起来很古怪」，已全部去掉（study-plan / study-log / mini-table 原为 max-w-6xl，supplement 原为 max-w-7xl）。内容要把宽度铺开、方框/卡片按合适大小放大，别缩成小块挤在中间。**改全宽后记得给网格加高一档断点**（如小表格磁贴 `sm:2 xl:3 2xl:4`），否则宽屏上卡片会被拉成大长条。
- **卡片规格＝全局统一，单一来源 `src/lib/ui.ts`**（2026-07-29 定稿，以**饮食页**为样板——Rosie 原话「这大小刚刚好，把全部的模块都默认这么大，然后放大缩小全部自适应」）。之前各页是散的：圆角 lg/xl 两种、padding p-2.5/p-3/p-4/p-5 四种、底色有的 `bg-card` 有的 `bg-background` 有的没有、标题有的在卡内有的飘在卡外——眼睛读不出层级，观感就是她说的「不和谐」。
  - **只有两级**：`CARD`＝`rounded-xl border bg-card p-4`（页面上的一块，**标题放卡内**）／`SUBCARD`＝`rounded-lg bg-muted px-3 py-2.5`（卡内的一小块，浅一层）。小块里的 `<Input>` 记得加 `bg-card`，否则在灰底上浮不起来。另有 `CARD_BTN`（可点卡片／磁贴的统一 hover）、`CARD_TITLE`、`PAGE`。
  - **写法**：`className={CARD}` 或 `className={cn(CARD, "额外的类")}`——**别再手写那串 class**。全局改一次大小就只动 `ui.ts` 一行，这正是 Rosie 要的「全部模块默认这么大」。
  - ✅ **2026-07-30 才真正落干净**（在此之前是**半成品**：只有 `CARD` 和 `TWO_COL` 真被用了，其余四个常量**一处都没落**，各页的小块／磁贴／标题全是手写 class ⇒ 「改 ui.ts 一行就全局生效」当时是**不成立的**，指望它的人会发现改了没反应）。这一轮的落点与两处**定义修正**：
    - `PAGE` **定义本来是错的**：原为 `space-y-6 p-6`，但**没有任何一页用这个组合**（六个页面根节点全是纯 `p-6`，纵向间距各页自己排）。所以它不是"没人用"，是**定错了没法用**。现已改成 `p-6`＝约定本身，落到 DashboardShell／todo／study-plan／study-log／mini-table／habit-checkin 六个根节点。⚠️ **饮食页刻意不套 PAGE**（仪表型、紧一档：`gap-4 px-6 py-4`）。
    - `CARD_SUB` **已删除，别加回来**：`text-sm text-muted-foreground` 全站 20+ 处，绝大多数**不是**卡副标题（加载中、空态、shadcn 的 card/dialog/table 原语）。给它起名字只会误导人以为「改 CARD_SUB 能改所有卡副标题」，实际要么漏一半、要么顺手把加载文案也改了。**通用 utility 组合不值得起名，只有真正的设计 token 才值得。**
    - `SUBCARD` 落到饮食页 4 处（原样同值，零外观变化）；`CARD_TITLE` 落到 9 处卡标题（supplement×5／todo／study-plan／study-log／mini-table 磁贴名）。⚠️ `App.tsx` 侧栏那个「个人工具」**刻意没换**——它是品牌名不是卡标题。
    - `CARD_BTN` 统一了**三套不同的可点 hover**：小表格磁贴（原「描边+阴影」）／总览顶排完成度卡（原「只有底色」）／饮食页「本周复盘」（原「描边+底色」）⇒ 现在都是「描边转主色 + 底色微亮」。**hover 改动不影响布局高度**，所以这轮改动对饮食页"太高"这个问题既不帮忙也不添乱。
    - ⚠️ **改这类替换后必查「导入了没用」**：`noUnusedLocals` 开着，替换掉某文件最后一处 `CARD` 用法却留着 import 会**直接构建失败**。这轮就踩到一次（mini-table 磁贴改用 `CARD_BTN` 后 `CARD` 成了孤儿 import），靠逐文件核对导入/使用数抓出来的——本机没 Node 时这个自检必须手动做。
  - ⚠️ **不要"统一"掉的例外**：带 accent 边框的**卡内功能面板**（默写框、作业框、经期提示框）保持 `rounded-lg` + 自己的配色——它们是卡里的东西，比卡小一号才对。study-log 里那 9 处 `rounded-lg border p-3` 就是这类，**不是漏改**。（饮食页「本周复盘」按钮曾用 `px-5 py-6` 吸收整栏剩余高度，2026-07-29 已改回 `py-3` 一行版——见下条。）
  - ⚠️ **剩余高度要给"吃得下它的东西"，不是给某个块的外框**（2026-07-29 定，饮食页来回改了三版才对）：①最早平摊给三张餐卡 → 每张卡中间空一块（Rosie：「白白的放在这里好丑555」）；②改成让「本周复盘」按钮 `flex-1` 全吃掉 → 按钮撑成一大片空白（Rosie：「跳转框长度缩短一点」）；③现在＝按钮 `shrink-0` 只占一行，剩余高度归「今天吃什么」这张卡，再 `min-h-0 flex-1` 一路传到每餐的 **textarea** 上。判据：链条末端得有个**真的能用掉高度的元素**（输入框、可滚区域、图表），否则长出来的只会是留白。
  - ⚠️⚠️ **密度按用途分成两套，别再"统一"回一种字号**（2026-07-30 定，Rosie 同一轮里提了两个**方向相反**的要求：「饮食这一页太大了，搞成刚刚合适一页放下」＋「日日学现在的文字都太小了，阅读起来对眼睛很不友好」）。结论：**仪表型页面**（总览／饮食／小表格）＝目标「一屏看完」，字小行密才装得下；**阅读型页面**（日日学的正文／作业框／精读文章）＝目标「连着看十分钟不累」，字要大一档、行距要松（她的历史长传一条上千字，14px/1.625 确实伤眼）。想用一套字号同时满足两者是不可能的。
    - 阅读型的单一来源＝`lib/ui.ts` 的 **`READ_BODY`**（`text-[15.5px] leading-[1.9]`）和 **`READ_TITLE`**（`text-base font-semibold`，原来条目标题跟正文同为 text-sm、压不出层级）。已用在 `EntryDoc` 的正文／作业框／术语释义、`ReadingCard` 的英文正文与整段中译、两处条目标题。
    - ⚠️ **只用在「内容」上，不要用在界面元件**（徽标、按钮、日期头、磁贴预览）——那些是 chrome，跟界面字号走；磁贴里的预览是 `line-clamp` 的，放大反而看得更少，所以 Landing 的预览刻意没改。
    - **饮食页的纵向节奏比别页紧一档**：根节点 `flex min-h-full flex-col gap-4 px-6 py-4`（别页是 `gap-6 p-6`）。**右栏是整页高度的瓶颈**——体重／饮品／零食／月历四块都是固定高度，不像左栏三餐的 textarea 会自己缩，所以想让这页更短只能从这四块里减。
    - ⚠️⚠️ **别用「给两栏各自 `overflow-y-auto`」去强行把这页压成一屏**（2026-07-30 试过，**当天就回滚了**）。Rosie 一眼看出来，原话「我包边没了」。两个后果：
      ① **CSS 规则**：`overflow-y` 一旦不是 `visible`，另一轴的 `visible` 会被**计算成 `auto`**——所以只写 `overflow-y-auto` 会凭空多出一条**横向**滚动条（截图里左栏底下那条）；
      ② 滚动容器在 **padding box** 处裁切，而卡片的 `rounded-xl border` 正好贴着那条边 ⇒ **描边被切掉、卡片看起来没有包边**。想保住描边就得在滚动容器内留 padding，但那会让卡片变窄、滚起来上下边缘照样被切。
      **结论：这页宁可整页滚，也不要栏内滚。** 真要压进一屏得**减内容高度**（合并饮品/零食两张卡是唯一够量的一刀，约省 96px＝一圈 p-4 + 一个标题行 + 一个 DateLine + 一个 gap），加滚动容器只是把溢出藏起来、还顺手破了卡片规格。**这条跟「别用 max-height 做上限」是同一类错误：用裁切/隐藏冒充布局。**
  - **自适应**：两栏布局用 `TWO_COL`（`lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]`，窄屏塞成一栏）。⚠️ **别用内联 `style={{gridTemplateColumns}}`**——内联样式没有断点，浏览器一放大就崩成两条竖线（饮食页原来就是这个毛病）。`minmax(0,…)` 也不能省，裸 `fr` 会被长内容撑破、整页横向滚动。
- **路由**：`App.tsx` 用 **hash 路由**（`#/<module-id>`，`parseHash()`），刷新停在当前页、不回仪表盘；GitHub Pages 无需服务端配置、Tauri 单页也通用。`setView` 改 `location.hash`，监听 `hashchange` 支持前进/后退。**parseHash 只取第一段做模块 id，子路径归模块自己解析**。

  ⚠️⚠️ **铁律：模块内会「换页」的状态一律进 hash 子路径**（2026-07-28 Rosie 拍板，原话：「以后这种小板块都默认加自己的 url，不然我每次在表格里刷新还要调到小表格界面重新进入」「原先语文英语也是的老是一刷新就回外面了」）。凡是列表→详情、板块切换、今日/一周这类 tab，**绝不能只存在组件 state 里**——否则刷新、误触后退、从别处跳回来都被弹回模块首页。
  - 公共实现 `src/lib/hashRoute.ts`：`useSubPath(moduleId)` → `[段数组, nav(段数组)]`，`nav([])` ＝回模块首页。**别再各模块自写 hashchange 监听**（原 study-log 的 `boardFromHash` 已并入它）。段值会 encode/decode，畸形 `%` 转义不会崩页。
  - 已接入：`#/mini-table/<表id>`（哪张表）、`#/study-log/<board>` + `#/study-log/book/<书id>`（板块 + 翻开的那本书）、`#/study-plan/<week|roadmap>`（今日＝无子段，默认值不占段、URL 更干净）。
  - ⚠️ **带 id 进来但数据还没读完**：先渲染「加载中…」，别闪一下列表再跳详情（mini-table 用 `loaded` 标志）。删掉当前打开的那条时要 `nav([])`，否则停在死 id 上。
  - ⚠️ 多级路径下「返回顶层」只调最外层那个 setter 一次即可（study-log 踩过：`setBoard(null)` 后又补 `setOpenBookId(null)`，后者 `nav(["book"])` 反而跳进书籍板块）。

## 模块现状（硬规矩；细节看 `docs/模块详情.md`）

`registry.ts` 注册 10 个：**备份 `backup`** / **项目台账 `projects`** / **时间轴 `study-plan`** / **日程 `schedule`** / **待办 `todo`** /
**饮食 `supplement`** / **日日学 `study-log`** / **小表格 `mini-table`** / **书架 `bookshelf`** /
**备忘录 `notes`**。仪表盘壳子＝**今日总览**（`DashboardShell`，唯一允许跨模块读数据的地方）。
打卡 `habit-checkin` 未单独注册，嵌在待办页右栏。

### 动数据前必须知道的（违反就会丢她的记录）

- **铁律 1 · 时间戳**：写云端任何行，`created_at`/`updated_at` **必须是真实当前时间**（`date -u`）。
  同步是「最后写入胜出」，**一个未来时间戳会永久压住她之后的所有编辑**。
- **铁律 2 · 软删**：所有查询过滤 `deleted_at IS NULL`，删除一律软删。
- **铁律 3 · 模块内换页状态进 hash 子路径**（`lib/hashRoute.ts` 的 `useSubPath`），
  否则一刷新就被弹回模块首页。已接入 mini-table / study-log / study-plan / notes / schedule。
- **铁律 4 · 变更只影响今天及以后**：`plan_items` 有 `valid_from`/`valid_to`。
  **所有编辑走 `editItemFrom`**（旧行 `valid_to=昨天` 封存 + 新行 `valid_from=今天`），
  删除走 `retireOrDeleteItem`。⚠️ **细分判据——修错 ≠ 改计划**：
  「从今天起换做法」⇒ 拆行；「这个格子本来就填错了」⇒ **原地 PATCH 原 id**（打卡一条不丢）。
- **改表结构四处同步**：`lib.rs` 迁移（现 **v16**）+ `schema.ts` 的 `SCHEMA_SQL` +
  `schema.ts` 的 `BROWSER_MIGRATIONS`（**只给已有表补列；新建表不用进这里**，`db.ts` 每次开库都跑 SCHEMA_SQL）
  + `supabase/schema.sql`；新表还要进 `sync.ts` 的 `TABLES`。
  ⚠️ **云端 DDL 必须自己 curl 验，别信「她说跑了」**——缺一列会让那张表**整批上传失败**。
- **跨模块一律引用单一来源，别复印**。凡是「同步一份过去」的方案都会在删除/改名上漏
  （待办学习行、工作域时段，这个错犯过两次）。
- ⚠️ **「一键同步」`resetToSeed` 已整个删除，别加回来**（三次数据覆盖事故的唯一签名）。
  改她的作息＝去日程页改，或直接 PATCH 云端 `plan_items`。**改 `seed.ts` 不会生效**，它只服务新装机。

### 写 UI 前必须知道的

- **组件（尤其含 `<input>` 的）必须定义在模块顶层**，不能嵌在页面组件函数体内——否则重渲染时
  React 卸载重挂载，输入框失焦（「只能打一个字」）。
- **草稿型输入**（三餐、备忘录）：非受控 + `key=` + **刻意不写 effect 跟 props 同步**（否则云同步冲掉她正在打的字）；
  ⚠️ **正因为草稿只取一次初值，调用方必须等库读完才渲染它**，否则「库里有字、框里是空的，一存就清空」。
- **窄屏**：凡是「文本列 + 若干 `shrink-0` 兄弟」的 flex 行，一律 `flex-wrap` + 文本列给 `min-w-[7~8rem]`，
  **别写裸的 `min-w-0 flex-1`**（它的意思是「允许缩到 0」，这个病复发过五次，第五次是打卡周表的习惯名）。
  兄弟是一整组固定宽度的格子时：文本列 `flex-auto`（按内容宽度占位）+ 那一组包成 `ml-auto shrink-0`，摆不下就整组换行。
  多栏 grid 的窄屏那一档必须显式 `grid-cols-1`（`truncate` 会把 `auto` 轨道顶开）。
- **表格列宽**：shadcn 的 `TableHead`/`TableCell` **默认不换行**，一格里最长的那串字就是这一列的最小宽度。
  要列窄得下来：格子显式 `whitespace-normal`、表头别把长串写成一行（叠两行）。
  **按 1024px（iPad 横屏）算一遍列宽之和**再定 `min-w`（月视图为这个连改了三版）。
- **页面宽度**＝全宽，根节点 `PAGE`，**不加 max-w**。卡片规格单一来源 `src/lib/ui.ts`
  （`CARD`/`SUBCARD`/`CARD_BTN`/`CARD_TITLE`/`PAGE`/`TWO_COL`/`READ_BODY`/`READ_TITLE`），**别手写那串 class**。
- **密度分两套**：仪表型（总览/饮食/小表格）求一屏看完，字小行密；
  阅读型（日日学正文）用 `READ_BODY`/`READ_TITLE`，**别统一回一种字号**。
- ⚠️ **别凭猜改饮食页**（全站最挤的一页，必须开 `npm run dev` 看）。

### 日日学的判定逻辑（写内容/改复习前必读）

- **`entryDone(e)` 三条分支**：①要默写的（古诗/精读/英语谚语）看 `dictState(meta)`——
  **文章和单词本各记各的**；②`gradedByHomework`（`meta.exercise === true` **或** `kind === '练笔'`）看 `meta.homework`；
  ③其余看 `meta.done`。**别在组件里重算，也别拿 board/kind 猜——判据要显式。**
- **古诗注入硬要求**：`meta.recite`（纯诗）**必须填**，且 body 小节名必须是 **`【原诗】`**（不是【原文】）。
  两道保险同时失效过一次 ⇒ 把 585 字整条 body 当成默写答案、批改显示命中 7%。
- **recall 型复习**（成语/PM概念/FDE技术点/AI术语卡）：body 要有 **`【一句话定义】`** +
  `meta.recallAnswer` **显式给答案**；定义里别出现答案词；答案形式有歧义就在定义末尾注明「答英文/答中文几个字」。
- **「今天复习几条」一律走 `reviewQueue`**（`review.ts`，2026-12-22）：每天封顶 `REVIEW_DAILY_CAP=10`，其余自然顺延，**常开**。
  ⚠️ 别再直接数 `dueEntries().length`——那是「欠了多少」不是「今天做多少」；复习页／日日学首页按钮／总览三件事三个出口同一个来源。
  积压期间（到期数 > 封顶）**不显示「晚了 N 天」**，这是故意的，别当 bug 修回来。
- **复习排程锚点＝上一次实际作答那天**，不是学完那天（`REVIEW_GAPS=[1,2,4,8,15]`，`anchorOf`）。
  **答错记 `fail` ⇒ 级数清零 ⇒ 明天还出现。**
  ⚠️ 同一个事实有多个展示口（逾期天数/下次到期/曲线/预告）时，**只能改共同上游 `anchorOf`，别在出口贴补丁**。
- `meta.words` 的 **`en` 只能放纯英文**，音标注释一律进 `cn`（混进去会让整本单词判全错）。

### 各模块一句话 + 它最容易踩的那个坑

- **总览 · 回来模式**（2026-12-22，`components/dashboard/comeback.ts`）：今天之前最后一次留痕距今 **≥4 天**（周五→周一是 3，不算）⇒ 总览只给三件事（一道代码题／今天的复习／一件待办），其余收在 `#/dashboard/full`。
  **纯只读推导，不存任何「模式」状态**（localStorage 的 `pwt-comeback-day` 只是骨架提示，丢了不影响对错）。
  ⚠️ 「留痕」看 `ACTIVITY_TABLES` 的 `updated_at` + 待办 `done_at`/手动 `created_at` + 日日学 `meta.doneOn`/`revs`。**别把有播种或我会直接改的表加进去**（plan_items/habits/study_entries 的 updated_at）——否则我注入一次内容就把她的回来模式关了。
  ⚠️ 反过来：**我直接 PATCH 云端 plan_checks/meal_log/plan_notes 等表时，会被算成她的痕迹**。
- **总览 · 收起休眠模块**（2026-12-22，`dormant.ts`）：时间轴／打卡／卡路里／体重四块，各自 **≥30 天**没留痕 ⇒ 从总览收起（顶排的数、本周柱、体重曲线），留一行「展开」；**用一次自动回来**。
  同样是只读推导，和回来模式**共用 `tableTouches` 一次查询**。⚠️ **日日学、待办永远不收**（`key: null`）；从没用过（无痕迹）不算休眠，否则新装机一打开全是收起的。
  ⚠️ 总览三档：默认 ／ `#/dashboard/full`（回来模式下的「看完整总览」＝**平常的总览，休眠的照样收着**）／ `#/dashboard/all`（「展开」＝什么都不收）。**别让 full 顺手把休眠的摊开**——第一版这么写过，回来第一天点开又是一排 0。
  ⚠️ 给总览加新的一块时想清楚它归不归 `DormantKey`；新表要进 `ACTIVITY_TABLES` 才读得到痕迹。
- **总览 · 四条线的目标她自己能改**（2026-12-23，`components/dashboard/goals.ts`）：验收日、体重目标、三条线的目标标签存在 `app_settings` 的 `goal:*`。
  ⚠️ `seed.ts` 的 `ACCEPTANCE_DATE`／`LINE_TARGETS[].target` 和原来总览里的 58 **现在只是默认值**——要读当前目标走 `getGoals()`，别再直接 import 常量；**改 seed 不会改她看到的**（她存过一次之后）。
  ⚠️ 过了验收日：卡片头不倒数成负数，给「定下一个目标／先收起来」。`goal:folded` 存的是**被收起的那个日期**，所以定了新日期自动展开，别改成存布尔。
- **备份 `backup`**（2026-12-30）：15 张表存成一个 JSON 文件；恢复＝先同步成功、再逐条比对、她自己勾。
  ⚠️⚠️ **恢复绝不能改成「整库换回备份」**，那就是「一键同步」复活。默认只勾「现在彻底没有的」；删过的、改过的要她手动勾；永远不删东西。
  ⚠️ 新加的表进了 `sync.ts` 的 `TABLES` 就自动进备份；有唯一约束的还要进 `backup/data.ts` 的 `NATURAL`。备份文件别进仓库（已 gitignore）。
- **项目台账 `projects`**（2026-12-30）：存 `study_entries` 的 board=`project`，`entry_date` 刻意为 null。
  ⚠️ 改 meta 一律走 `editProject`（排队 + 每次重读再合并），几个输入框各自自动保存会互相盖。
  ⚠️ 云端谁都能读：**我别往里填公司的客户名、数字**，内容由她自己写。
- **时间轴 `study-plan`**：当前一日简览。`DOMAINS` 按**时间窗口**把一个 track 切成多个域；
  ⚠️ `weekdaysOnly`/`weekendOnly` **是一对，少一个就串域**；工作域时段**从日程的 frame 块读**，不写死。
- **日程 `schedule`**：竖排周历，周历上方「本周／下一周」两档（2026-12-24，`#/schedule/next`）——**只有这两档，没有任意翻周**。
  周中改了「只影响以后」的东西，本周已过的那几列不会变 ⇒ **让她点「下一周」看**，别再为了让她当周看见而破例原地改。
  ⚠️ 编辑区的「仅这一天」＝**她看着的那一周**里的那天（`weekStart` 一路传到 `ItemRow`），别退回 `mondayOf(today)`。
  ⚠️ 双击空白加「工作→待办」＝落在**双击的那一列的日期**（将来某天才算，过去的天和 ＋ 按钮仍是今天）；别退回一律 `todayStr()`。
  ⚠️ 没有「工作」块的那天（周末）：只有**明确排在那天的、或那天做完的**待办挂在列底下（`looseTodos`）；逾期顺延的不挂（工作域 weekdaysOnly）。
  ⚠️ 周历里高亮今天按 `d.date === today`，别按周几（否则下一周同一个周几也亮）。
  版块模型＝「一段时间属于一个区块，内容是填充物」。
- **待办 `todo`**：四象限 + 今天。已完成按 `done_at` 分流；**「今天要做」的谓词三处口径必须一致**。
  **放久了的分流**（2026-12-23，`isStaleTodo`，`todo/data.ts`）：没做完且 **30 天**没动过（`updated_at` 和 `due_date` 取更晚的）⇒ 从「正在进行」挪出去，收在待办页顶上一行，逐条「还要做／改到某天／不做了」。
  ⚠️ **它是「今天要做」口径的一部分，现在是五处**：待办页、总览顶排、时间轴工作域、日程周视图、回来模式——都挂在 `!isStaleStudyTodo(...)` 旁边，新增读待办的地方必须带上。
  ⚠️ **我直接 PATCH 云端 `todos` 会刷新 `updated_at` ⇒ 等于替她点了「还要做」**；要改陈年待办的内容先想清楚这一点。
- **饮食 `supplement`**：三餐**显式确认提交**（不自动存）；热量由我在对话里算，App 不内嵌模型。
- **日日学 `study-log`**：内容全部由我注入云端。
  **主板块＝代码／英语／AI**（2026-12-30，`boards.ts` 的 `CORE_BOARDS`），其余收进首页折叠；她恢复哪个存在 `app_settings` 的 `board:<key>`。
  ⚠️ **收起来的板块不催也不排复习**：凡是「今天该看几条／复习几条」一律先过 `inUse(entries, active)`，新增读日日学的地方别漏。
  **代码练习** `#/study-log/code[/<id>|/scratch]`（`code/`）：Python 在浏览器 worker 里跑（Pyodide 随站发布，不走 CDN）。
  ⚠️ 题目 `entry_date` 是 null、按 `sort_order` 走，**过了那天才填日期**——别给没做的题挂日期，否则又变成欠账。
  **新概念** `#/study-log/english[/<id>[/do]]`（`nce/`，kind `新概念课`）规矩和代码题一样。⚠️ 判题只在 `judge.ts`，宁可放过别误判；改它或加课之后，把全部 `a`／`no` 跑一遍。
  ⚠️ 判过还没改的题不重复计错（错两次才给看答案），别把这道闸拆了。
  ⚠️ **课文原文不进库**（版权），只放讲解、单词和自己编的题。进单词复习的只有她答错过的词（`reviewWordsOf`）。
  **答案集** `#/study-log/answers[/<板块>]`（2026-12-22）＝所有 `meta.homework` 的**只读汇总**，解析在 `answers.ts`。
  ⚠️ 它只认两样：`【批改 · X】` 的字母档、`【一句话心法】` 整节——**写批改时这两节的名字一个字别改**，否则卡片上分数/心法是空的。
  **遮住重做** `#/study-log/redo/<条目id>[/done]`（2026-12-23）：只留题目重写一遍，写完和当时的批改对照。每一版存进**那道题自己的** `meta.redo`（`[{on, text, fb?}]`，留最近 5 版）。
  ⚠️ 它**不参与 `entryDone`、不进复习队列**——是她想练才练的，别做成又一笔欠账。草稿只存这台设备的 localStorage（`pwt-redo-draft:<id>`），不进云端。
  ⚠️ 她说「批一下我重做的」＝去读 `meta.redo` 里最新那条没有 `fb` 的，点评写进**那一条的 `fb`**（**先 GET 整份 meta 再合并**；朴素文本 + 行内标记，别套五节格式——那是首次批改用的）。**别动 `meta.homework`**，那是对照的基准。
  ⚠️ **没有 Node 的机器上改 UI 的验收路径**（这次走通了）：推送 → 读 CI check-runs → 等线上 bundle 文件名变 → 内置浏览器打开线上页实看（桌面 + 375px）。
  窄屏那档**以量出来的为准**（`scrollWidth` 对 `clientWidth`、卡片宽度）：内置浏览器的手机截图有时是放大裁切的，看着像横向溢出其实不是。
  同理**颜色／高亮以 `getComputedStyle` 为准**：带 `transition-colors` 的按钮，点完立刻截图会拍到过渡的第一帧，看着像高亮反了（12/24 日程「本周／下一周」验收时连着被骗两次）。
- **打卡 `habit-checkin`**（嵌在待办页右栏）：周表下面有**月历热力图**（2026-12-24，`Heatmap.tsx`）。
  ⚠️ 深浅＝那天打了几项（按历史上最多的一天分四档），**不是完成率**——习惯表没有生效区间，过去某天「该打几项」算不出来，别补一个分母上去。
  ⚠️ **`seedIfEmpty`／`seedHabitsIfEmpty` 的返回值不能当清单用**：会话级缓存的单例，同步进行中调用会把 `[]` 缓存一整个会话（打卡栏因此整段显示「还没有打卡项」，12/24 修）。播种归它，数据现查。
  ⚠️ 只读、不标断了几天；补卡仍在周表里点。`monthDatesOf`／`shiftMonth` 在 `lib/dates.ts`，别在模块里再写。
- **小表格 `mini-table`**：周复盘中枢，部分行从别的模块**实时算**（`sources.ts`），不复制数据。
  周视图回看哪一周也在地址里：`#/mini-table/<表id>/week/<周一>`（12/24 补；本周不带段）。
  **月视图**（2026-12-24，`#/mini-table/<表id>/month[/<YYYY-MM>]`）：两张自动周表上的「周｜月」切换，列＝这个月的每一周 + 整月，一格一句小结。
  ⚠️ 「日均热量」**只平均三餐都算了热量的天**（`DayStat.full`），没记全的单独说有几天——别改回「有数就算一天」（10 月因此出现过日均 595）。
  ⚠️ 时间轴周表数完成记录时**已删的条目也算**（`ctx.gone`，同名活条目当天没打才补，防删了重建的数两遍）。
  ⚠️ 月视图**不落库、没有达成率**：没记录的格子是「—」，`summarizeDays` 不许返回「0 天」「0%」这类字样。
  ⚠️ 给周表加一行自动行＝三处一起加：`autoItems`、`compute`、`daily`+`monthKinds`（漏了后者这行在月视图里不出现）。
  时间轴周表「某天哪条线做了什么」只有 `planDayTitles` 一处，周和月都从它来，**别再抄一份**。
- **备忘录 `notes`**：iPad 备忘录式，**刻意无 title 列**（标题取第一行）、自动存、不进任何统计。

## 日日学内容喂养（我每天做的事；**每个板块的完整配方和内容规则在 `docs/喂养详情.md`，写之前去读那一段**）

目标（**2026-12-29 她改的，原来的「2027 年 3–4 月去面试」作废**）：**2027 年留在现公司，把公司的 AI 计划从 0 到 1 落地**，
同时把代码和英语从头补起来；之后的方向是 **AI FDE**（PM 备选）、想去外企。
⚠️ 两个她亲口说的起点，别再高估：**不会写代码**（要从 Python 基础学起，不是「补一个 agent 循环」）；
**英语是小学水平**（新概念一册刚到 L7–8，「用英语讲项目」现在做不了）。
⚠️ 这个计划最大的坑＝一年后简历很漂亮但代码仍然全是 AI 写的 ⇒ 代码一律**她亲手写**，AI 只解释报错和概念。
目标分几步走在 `study-plan/roadmap.ts`（五阶段 + 6 月 30 日检查点）。
内容全部由我生成后 curl 写进她的 `study_entries` 云表，她打开 app 同步下来。

### 怎么写（固定动作，别跳）

1. **先读后写**：`curl ".../study_entries?board=eq.<板块>&deleted_at=is.null&select=kind,title,entry_date&order=entry_date.desc"`
   ——续着往下写，**别重复讲过的成语/古诗/概念**。⚠️ 古诗必须**查全库 `kind=eq.古诗`**，只查近几天会撞（撞过）。
2. URL `https://mqzvjrhfvjjuanjkwfsw.supabase.co/rest/v1/study_entries`，Header `apikey:` + `Authorization: Bearer`
   （key 在 `src/lib/supabase.ts`，是公开值）。写＝POST 数组 + `Prefer: resolution=merge-duplicates,return=minimal`。
3. **id 约定** `<board>-<YYYYMMDD>-<slug>`；**`entry_date` ＝她查看那天**（板块默认展开今天那组）。
4. ⚠️ **时间戳用真实当前时间**（见铁律 1）。
5. ⚠️⚠️ **`meta` 覆盖铁律**：upsert 是**列级整体替换**。改已发布条目的文案时 **POST 里绝对别带 `meta`**
   （她的 `myNote`/`artAtt`/`revs`/`done`/`homework` 全在里面）；非改 meta 不可就**先 GET 再合并**。
6. ⚠️⚠️ **交付的最后一句必须是「刷新页面」**——后台同步刻意不 bump 视图，数据到了本地但 React 还拿着旧的。
7. ⚠️⚠️ **perl 处理云端 JSON 必加 `-Mutf8`**（否则中文比较永远为假、**静默**走 else 分支，栽过四次）；
   输出 JSON 给 curl 一律 `JSON::PP->new->ascii(1)->encode`；**含中文的 payload 写临时文件 `-d @file`**。
8. ⚠️ **批量 POST 里每条的 key 集合必须完全一致**，否则整批 400 `PGRST102 All object keys must match`——
   有的条目带 `meta` 有的不带就会炸。**没有 meta 的给 `"meta": null`**（2026-12-11 栽过）。
9. **注入前自检**（跑脚本，别凭眼看）：recall 卡题面抽得出 / 答案被遮成 `____` / 不泄题；
   古诗有 `meta.recite` 且 body 是 `【原诗】`；`[[词]]` 都有 glossary；行内标记成对。

### 份量（2026-12-30 起，她说「都做」定的；旧的「主线每天更三条」作废）

| 板块 | 频率 | 配方 |
|---|---|---|
| **代码** | 工作日一道 | 题库按顺序推进、不挂日期（`content/code-lessons-*.txt`，现有 001–060）。她自己写，页面自动判 |
| **英语** | 新概念第一册按课推进，她自己做、页面当场判 | `content/nce-1*.txt`，现有 L5–48 共 22 组；没做的不挂日期。**别再等她报课号** |
| **AI** | 一周最多两张术语卡 | 只有术语卡；速览/长文停了 |
| **项目日志** | 周五，她自己写在项目台账里 | 我不替她写 |
| 其余板块（PM/FDE/语文/历史/商金…） | **点名才更** | 都收在首页折叠里，内容没删 |

- ⚠️ **动手前先看题库余量**：代码没过的题 **< 10 道**、新概念没做的 **< 5 组**就备下一批，别等她写完了没得写。
- ⚠️ **注入前先数未读**：术语卡有两张以上没看就不加。
- **出作业的条目要写 `meta.exercise: true`**（否则能直接标已读）；没出题就别写。代码题不用这个 key。
- 新概念：`meta.work.mine` 里是「她觉得自己写的也对」的答案。对的就补进那题的 `a`（**先 GET 整份 meta 再合并**，同时改 `content/`），不对就告诉她为什么。
- 批代码：她说「看看我写的」⇒ 读 `meta.code.src`／`say`，点评写进 `meta.fb`（**先 GET 整份 meta 再合并**）。**别直接贴更好的整段代码**，指出哪一行、为什么。

**加一批代码题**：在 `content/` 新建 `code-lessons-3.txt`（格式见 `content/build-code.pl` 开头）→ `perl content/build-code.pl` 出 JSON →
**在线上页面的 Pyodide 里把每道的 solution 和讲解例子都跑一遍**（solution 全过、starter 一道都不能过）→ POST（`resolution=ignore-duplicates`，别覆盖她写过的）。

### 内容规则（三条最容易漏的；其余看详情文件）

- **PM/FDE 卡只有四块，不许嵌第三层**：【先别往下看，想 30 秒】→ 正文（含【一句话定义】）→【接到你项目上】→【合上页面自测】。
  **一张卡一个概念、一次只引入 1 个新术语**；同一天的几条**不许互相引用**。
- **批改写进那道题自己的 `meta.homework`**，不单开条目。固定五节：
  **【原文】→【批改 · X】→【修改建议】→【示范改写】→【一句话心法】**，
  ⚠️ **分数那节别漏**（A / A- / B+ / B / B-）。行内标记：`**粗体**` `!!红字!!` `!!!红粗!!!` `[[术语]]`，**每个标记必须在同一行内**。
  嵌套只支持一种：`!!红字里 **粗体** !!`（2026-12-22 起）；别的嵌法（粗体里套红字、套 `[[]]`）仍会把标记原样露出来。
- **生僻字必须注音**，并且**也要收「不生僻但意思容易滑过去」的字**（渠＝它不是水渠、缘＝因为不是缘分）。
- `[[术语]]` 的 `meta.glossary` 是**展开版**（280–390 字，分段写），不是正文那句话的副本；
  ⚠️ **释义弹层是朴素文本，里面不许有 `**` `!!` `[[]]`**。

### 进度指针（**每次写内容前对一眼，别重复**）

- **代码**：001–060 已注入（说话 10／判断 8／循环 10／列表 8／字典 6／函数 6／出错和文件 6／和模型说话 6）。
  模型那段用的是题目自带的**假模型** `model.py`，不联网不花钱；**下一批**＝在她自己电脑上装 Python、调一次真接口（key 只放她本机），再到工具调用。
- **AI 术语卡**（按 JD 高频词推进）：✅推理成本/开源权重/MoE/Agent/MCP/Token计价/提示注入/延迟TTFT/双重用途/
  RAG/Embedding/向量库/Chunking/PII脱敏/**ReRank（11/16）**/**evals（12/11）**/**幻觉（12/15，和 evals 配套：那张讲怎么量，这张讲量的是什么）**。
  待讲：微调vsRAG、上下文窗口、Tool Calling、Multi-Agent、
  Guardrails、可观测性、A/B与灰度、Human-in-the-loop、数据飞轮、SLO/SLA、幂等。
  ⚠️ **她项目里做过的（evals/幂等/脱敏/缓存降本）讲的时候必须接上她的实例**——那是「补名字」不是「学新东西」。
- **PM**：第 8 课 单位经济学（11/04）、**第 9 课 四大风险（12/11，带周五作业 pm-20261211-q 待批改）**；项目翻译 Day 2。**题目优先用「这个决策你当初为什么这么定」**。
- **FDE**：幂等（10/29）、Abuse 架构图（10/30，已批 B+）、脱敏（11/04）、**缓存降本（12/11）**。
  **选题优先挑她已经做过的事**，而不是教科书顺序。
- **语文**：成语 14 / 谚语 14 / 古诗 **Day 14（春夜喜雨，杜甫，补上一直缺席的诗圣）** / 名句赏析 Day 4 / 练笔 7。古诗**流派轮着来，别连着同一派**。
- **历史**：诸子百家 ⑪ 吕不韦；战国故事到**长平之战（12/11）**，接下来 **廉颇蔺相如 / 信陵君窃符救赵**。
- **英语**：新概念课组备到 **L47–48**，下一批从 **L49–50** 开始。生活场景对话（kind `背诵`）停了，她点名才写。
- **复习队列**（`REVIEW_KINDS`）：古诗/英语精读/英语谚语/成语/PM概念/FDE技术点/AI术语卡 + 单词级 SRS。
  ⚠️ **加新类型必填 `mode` 和 `since`**（否则老条目一开通就顶着「晚了 96 天」的假数字）。

### 三条关于她的判断（反复被验证，别在下一轮推翻）

1. **她最大的短板是表达**，不是 AI 理论——她已做完「问题发现→方案设计→落地→评测→ROI」完整闭环。
   所以术语卡是**补名字**（便宜必须补），而决定面试结果的是**能不能把 Abuse 讲成一个 PM 的故事**。
2. **纯读物留不下**。她真正记住的内容共同点都是**要她产出**。所以每条都带前置问题 + 读后自测。
3. **她说「我只是个 yes 点击器」** ⇒ 解法是逐条问「这个决策你当初为什么这么定」，
   **讲得出的就是她的能力**。安慰没用。
⚠️ **她对自己学过什么、做过的系统记得很清楚**：她说「我记得……」时，**先去验证我的脚本，别先怀疑她的记忆**（栽过三次）。

## 云端同步方案（当前优先，2026-07-20 定方向）

目标：跨设备共享同一份数据（家/公司网页/桌面），**不因清浏览器而丢**，撑到 12 月复盘。选型 **Supabase**（Postgres + 免费额度 + 客户端 SDK，静态站点也能用）。

- **需要 Rosie 做的一步**：注册 supabase.com（免费）→ 新建 project → 复制 **Project URL** 和 **anon public key** 给 Claude。anon key **本就是设计成放在前端的公开值**，进仓库/网页都安全——真正的门是数据库的 **RLS（行级安全）策略**，不是藏 key。
- **已落地并建表（2026-07-20）**：Rosie 已在 Supabase 跑 `supabase/schema.sql` 建好 13 张表、验证读写通、云端已清空为干净空库。**首次上线铁律：清空后第一个打开的设备必须是有真实数据的那台**（它当源头推上云），否则空设备的种子会先占位。`src/lib/supabase.ts`（客户端，URL+publishable key，已填 Rosie 的项目 `mqzvjrhfvjjuanjkwfsw`）；`src/lib/sync.ts`（`runSync()`：本地 SQLite/sql.js 仍是工作库，逐表把本地↔云做**全量双向合并**，按 `updated_at` 最后写入胜出、`deleted_at` 当普通字段同步；各表独立 try/catch，未建表/离线只告警不崩）；`App.tsx` 首次进入先同步再渲染（4s 超时兜底，防空库重复播种）、之后聚焦+每 30s 增量同步，拉到新数据用 `key={syncTick}` 强制刷新视图。**Rosie 要做的一次性动作：把 `supabase/schema.sql` 整段粘到 Supabase → SQL Editor 运行**（建 13 张表 + 开 RLS + anon 全权限）。建表后各设备首开会自动把本地数据推上云、别的设备拉下来。⚠️ 改本地表结构时 `supabase/schema.sql` 也要同步加列（第 4 处同步点）。
- 数据源本身**没有**替换（没改各模块的 data.ts / db.ts 读写路径）——sync 是叠加在现有 SQL 数据层之上的旁路，模块代码零改动。
- ⚠️ **开发模式默认不联云**（2026-07-20）：`runSync` 开头 `if (import.meta.env.DEV && localStorage 'pwt-sync-on'!=='1') return false;`——防止本地 `npm run dev` 测试数据污染 Rosie 的生产云（之前踩过：测试浏览器把种子重复推上云）。dev 里要联云手动 `localStorage.setItem('pwt-sync-on','1')`；**生产（网页版/桌面版）永远同步**。
- **Claude 可直接读写云**：用 publishable key `curl`/fetch 到 `…supabase.co/rest/v1/<表>`（档位 A anon 全权限）。已用于给学习记录写每日内容、修数据。⚠️ 批量 DELETE/navigate 会被安全分类器拦（改用 Supabase SQL Editor 让 Rosie 跑）；用非 app 页（如 supabase REST 源）跑只读查询避免触发某个开着 app 的标签页同步。
- ✅ **已修（2026-07-20，原待办 #25）：种子条目重复**。根因：seedIfEmpty / seedHabitsIfEmpty 曾用随机 UUID，两台设备各自播种同一模板→同名不同 id→云端与本地都翻倍。**根治已落地＝种子改确定性 id**：`db.ts` 新增 `seedUuid(key)`（4 轮 FNV-1a 拼 128 位→合法 UUID 格式，同 key 任意设备同 id），`seedIfEmpty` 用 `plan_item:track|title|time_slot`、`seedHabitsIfEmpty` 用 `habit:name` 作 key（均已验证 25+12 条唯一不撞）→ 云同步 upsert 去重。用户手动录入（打卡/笔记/待办）仍用随机 `uuid()`、只创建一次，不受影响。**新增/改动种子条目时保证 key（track+title+time_slot / name）唯一即可**。⚠️ 本修复只防**将来**重复；**已存在的旧重复数据需一次性清理**（数据很年轻，推荐直接 nuke 重播）：Supabase SQL Editor `truncate` 相关表 → 各设备清本地（浏览器清 `pwt-sqljs-db` localStorage / 桌面删 `portwritingtool.db`）→ 只让一台设备先打开重新播种（确定性 id）→ 其余设备再打开自动拉取。
- **隐私档位：已定 A（无登录+公开，2026-07-20 Rosie 拍板）**——anon key + 宽松 RLS，打开网页即见数据、零摩擦。她不介意数据公开；个人小工具、网址无人知，公开写的风险可接受。（备选 B 邮箱登录+每用户 RLS 完全私有，暂不用。）
- **API Key（她最在意）——铁律：个人 API Key 绝不进 GitHub，也不建议「加密后提交」**（公开仓库里的密文可被暴力破解，是坏实践）。正确做法：需要 AI Agent 时，key 在**运行时由她在应用里填入**，只存**她自己浏览器的 localStorage**（每设备填一次、不进仓库/不同步给别人）；或进 Supabase 里**受登录保护的私有行**（选档位 B 时）。更稳可加一个 **serverless 代理**（Supabase Edge Function / Cloudflare Worker）在服务端持 key、前端只调代理——这是要 App 自动调用 AI 时的正解，属二期。

## 部署

- **GitHub**：github.com/BingBing908/life-dashboard（master 分支，公开仓库）
- **网页版**：推送 master 后 GitHub Actions 自动部署到 https://bingbing908.github.io/life-dashboard/（配置 `.github/workflows/deploy-pages.yml`，构建带 `GHPAGES=1` 让 vite base 走 `/life-dashboard/`）
- ⚠️ **CI 报错要能不带 token 看到**（2026-07-28 加）：Actions 的原始日志下载要 token（匿名 403），`check-runs` 的 output 也是空的——没本机 Node 时（换电脑、或 Claude 在没装 Node 的机器上改代码）只能看到 success/failure，等于瞎子。所以 build 步骤改成把报错行 `echo "::error::…"` 转成 **annotation**（`/repos/…/commits/<sha>/check-runs` → `annotations_url` **公开可读**）+ 写进 `$GITHUB_STEP_SUMMARY`。查法：`curl <annotations_url> | grep message`。别把这段删了。
- 网页版数据存各浏览器本地，与桌面端、与其他设备**不互通**（待云同步打通）

## 常用命令

```bash
npm run dev          # 纯浏览器预览（网页开发/无 Rust 环境时用这个，端口 1420）
npm run tauri dev    # 桌面应用开发模式（需要 Rust + VS Build Tools）
npm run build        # 类型检查 + 前端构建（提交前跑一遍）
```

## 当前进展（只记「还没完的」；历史流水账在 `docs/历史-路线图.md`）

⚠️ **Supabase 免费版闲置约 7 天会自动暂停**，暂停时 API 子域从 DNS 摘掉 ⇒ **15 张表全挂、报 `Failed to fetch`**。
**判据：挂 1 张＝那张表的事（建表/缺列）；全挂＝连接层的事，跑 SQL 没用。** 查法：三个公共 DNS 各解析一次，
都 NXDOMAIN 而 `supabase.co` 母域正常 ⇒ 就是暂停。她去 dashboard 点 **Resume project**（别点 Upgrade to Pro）。
数据不会丢，可恢复到 2027-12-31。**防复发＝照常每天打开 app 就有请求。**
✅ **2026-12-22 起横幅自己会判**（`lib/syncDiagnosis.ts`）：断网／网络被挡／项目暂停／实例没醒／缺字段／缺表／权限／网络抖动，各自直接说「该做什么」并给控制台按钮。所以她再发同步横幅的截图时，**先读横幅上的结论和「原始报错」那行**，别从头 curl。⚠️ 新增一种失败模式就在 `classifyMessage`／`diagnose` 里加一类，**别退回成只显示原始报错**。
⚠️ **云端整个连不上时，一轮同步要跑七八分钟才结束**（请求直接失败 ⇒ supabase-js 自带退避重试，一张表约 30 秒，共 15 张）。所以任何「等这一轮跑完／等大多数表都挂了再判断」的逻辑在真故障里都太慢——连接层的结论**看探测结果**（项目地址到不到得了），不看挂了几张。
⚠️ **要点「会写她数据」的按钮时用写入沙箱**（12/23 验遮住重做、待办分流都靠它）：同样是 `srcdoc` iframe + bundle 之前注入，但这次是①把发往 supabase 的**非 GET** 请求拒掉、②把 `Storage.prototype.setItem` 对 `pwt-sqljs-db` 的写入吞掉——读照常，改动只活在那个 iframe 的内存里。验完删 iframe，再 curl 云端确认没有行被改。iframe 宽度别超过浏览器面板的实际宽度（约 1040px），否则右边被裁、看着像布局坏了。
⚠️ **要看「过几天之后」的样子（目标到期、待办满 30 天）＝同一个沙箱里再把 `Date` 往后拨**（构造函数无参时和 `Date.now` 加偏移）。**拨时间的沙箱必须拦写入**（包括 localStorage），否则写出去的行带未来时间戳——铁律 1 那种事故。
⚠️ **模拟同步故障的办法**（验这条横幅只能靠它）：内置浏览器里用 `srcdoc` iframe 另起一个 app 实例，**在 bundle 之前**注入脚本把 `window.fetch` 换掉。页面加载后再换没用——supabase-js 在 `createClient` 时就把 fetch 抓走了。请求发不出去也就写不了云端，对她的数据是安全的。（2026-11-30 真实发生过一次，经过见 `docs/历史-适配与事故.md`）

- ⚠️ **11 月起全站基本停用**（12/22 查云端）：时间轴打卡 10 月 110 行（其中 81 行是「今天做不了」，真做完 27 项）→ 11 月 3 次 → 12 月 0；饮食 11 月起 0；
  日日学 12 月 15 条 0 痕迹（她确认「还没看」，不是上传坏了）。那 15 条没看的留在原处，大多在收起来的板块里，不用她补。
  她问过「网站怎么进化」，我的判断＝**缺的不是功能，是停了之后怎么回来**；提了「回来模式／收起休眠模块／答案集」，**答案集、回来模式、收起休眠模块、同步横幅自诊断都已做（12/22）**，只剩「定时注入」（要她明确开口），细节见 `docs/历史-路线图.md` 末尾。
  12/23 她又问了一轮功能建议，点了**遮住重做**（已做）；接着又点了**待办陈年条目分流**、**四条线卡目标到期处理**（都已做）。第二轮三条全部做完；**下一个目标定成什么是她的事，别替她填**。
- **2027 路线**：`roadmap.ts`（2026-12-30 换掉旧的面试冲刺版），渲染在日程页「路线」tab。改阶段 `id` 前先查云端有没有 `roadmap:*`。
- ⚠️ **晚间学习时段的处置**（她 10/27 自己定的检查点，11/08 到期）：她 11/09 答复
  **「放在晚上」**——这周没再打游戏、太极后在康复期、打算逐步加回运动和学习。
  **这是她的决定，已经劝过两次，别再劝第三遍。** 当前晚间学习槽只有**周二、周四** 18:30–19:45。
- **待办**：（之前记着的三个小项——看下一周／月度复盘／打卡热力图——12/24 都做完了，清单空了。**别为了有事做再列新的**，等她用了之后说哪里别扭。）
- ⚠️ **公司这台没有 Node**：改完跑不了 `npm run build`／`npm run dev`。
  纯逻辑改动可以做，但**必须手工自检「导入 + 局部变量」都无孤儿**（`noUnusedLocals` 两样都管），
  **涉及布局的改动别在这台改**。推送后去读 CI 的 `annotations_url` 确认（公开可读，不用 token）。

## 工作习惯

- **文档随代码同步更新，但要分清写哪一份**（2026-11-30 拆分后的规矩）：
  - **硬规矩 / 会让人做错事的** → 本文件（每次会话都付钱，所以要克制）
  - **某次改动的经过、踩坑细节、已退役的方案** → `docs/` 下对应那份（按需读，不用克制）
  - **推翻或新增了一条产品决策** → 还要改 [PRODUCT.md](PRODUCT.md)（换对话时唯一会被通读的那份，留着旧结论＝误导下一轮）
  - 和代码一起提交。`.claude/settings.json` 的 Stop hook 会在代码提交比 CLAUDE.md 新时提醒补文档。
- 完成一块有意义的改动就提交并推送（Rosie 多台电脑切换，靠 GitHub 同步代码）
- 改动后习惯用浏览器预览（`npm run dev` + 打开 localhost:1420）验证真实交互再提交
- Rosie 的本机工具链都在 `D:\Software\DevTools`（Node/Rust/VS Build Tools/gh），新开终端可能要刷新 PATH：
  `$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")`
- **本地目录名各台机器不一样**（2026-07-30 更正）：公司这台是 `C:\Users\RosieLi\OneDrive - zenlayer Inc\文档\Claude\life-dashboard`，另一台是 `PortWritingTool`（早期名，SQLite 文件名 `portwritingtool.db` 也是这么来的）。GitHub 仓库名统一是 `life-dashboard`。**别照着文档猜路径，用 `git rev-parse --show-toplevel` 问**
- ⚠️ **公司这台没有 Node**（`D:\Software\DevTools` 只在家里那台）：改完跑不了 `npm run build`／`npm run dev`，纯逻辑改动可以做但必须手工自检导入+局部变量，涉及布局的改动**别在这台改**（见饮食页那条）
