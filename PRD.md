*「已归档，请以 README.md 为准」*
**个人极简周期记账 PWA 网站 — PRD 与技术方案*

**1. 产品定位与核心目标**

面向个人日常高频使用的移动端优先（Mobile-First）极简记账 PWA 网站，部署在 GitHub Pages 后通过 iPhone Safari「添加到主屏幕」原生化离线使用。

- **核心体验**：3 秒完成一笔记录（仅记金额、分类、备注、支出/收入），不做复杂的账户余额与转账体系。
- **自定义周期**：支持自由设定任意「开始日期 ~ 结束日期 + 本期预算」，适配不固定日期的生活费/工资发放节奏；周期内的「收入」自动计入本期可花总预算。
- **正向省钱反馈**：自动计算剩余天数日均可用额度，并在次日直观展示「昨天为自己省了 ¥XX」，配合本周 7 天达标打卡，提供持续的正向激励。
- **存储策略**：纯本地存储（零登录、离线秒开）+ 一键 JSON 全量导出/导入备份，代码架构隔离存储层以便未来平滑接入云同步。

**2. 技术栈与目录结构**

**2.1 技术栈**

- **前端框架**：React 18 + TypeScript + Vite
- **样式方案**：Tailwind CSS（**固定浅色低饱和雾蓝灰主题，不跟随系统切换深浅色**）
- **图标库**：lucide-react
- **PWA 离线支持**：vite-plugin-pwa（预缓存应用外壳，断网秒开）
- **部署目标**：GitHub Pages（兼容子路径部署 + GitHub Actions 自动构建）

**2.2 约定目录结构**

Plaintext

  

project-root/

├── public/

│   └── icons/                   # PWA 图标 (192x192, 512x512, apple-touch-icon)

├── src/

│   ├── types/ledger.ts          # 账单、周期、分类、备份数据结构定义

│   ├── core/budget.ts           # 周期日均预算、总剩余、昨日省钱、周打卡纯函数计算

│   ├── core/budget.test.ts      # 核心财务与跨日计算的单元测试

│   ├── services/

│   │   └── storage.ts           # 存储适配层（localStorage + 异步接口抽象 + JSON 校验）

│   ├── components/

│   │   ├── FloatingNav.tsx      # 悬浮深色毛玻璃药丸底部导航栏（3 入口）

│   │   ├── QuickAddModal.tsx    # 极速记一笔弹窗（内置轻量数字键盘）

│   │   ├── BudgetHeroCard.tsx   # 首页核心大卡（日均可花、昨日省钱、总剩余、7日迷你柱图）

│   │   └── WeekStreakStrip.tsx  # 本周 7 天预算达标打卡带

│   ├── pages/

│   │   ├── HomePage.tsx         # 首页（核心卡片 + 今日明细 + 本周打卡 + 右上角圆形 + 按钮）

│   │   ├── StatsPage.tsx        # 统计页（分类占比 + 本周期全部账单筛选）

│   │   └── SettingsPage.tsx     # 设置页（周期与预算管理 + 分类管理 + JSON 备份恢复）

│   └── App.tsx

└── PRD.md

**3. 数据结构设计 (****src/types/ledger.ts****)**

所有金额统一以**元**存储（计算时使用 Math.round(val * 100) / 100 消除浮点精度误差）；所有日期统一使用本地 YYYY-MM-DD 字符串，杜绝 UTC 时区跨天漂移。

TypeScript

  

export type TransactionType = 'expense' | 'income';

  

export interface Category {

  id: string;

  name: string;

  type: TransactionType;

  icon: string;      // lucide-react 图标名，如 'Utensils', 'Coffee', 'Bus'

  isDefault?: boolean;

}

  

export interface Transaction {

  id: string;        // 如 "tx_1732800000_abc"

  type: TransactionType;

  amount: number;    // 正数，最多两位小数

  categoryId: string;

  note: string;      // 备注，可为空

  date: string;      // 账单本地日期 "YYYY-MM-DD"

  createdAt: number; // 创建时间戳 (ms)，用于同日排序与时间显示

}

  

export interface BudgetCycle {

  id: string;

  name: string;           // 可选名称，默认自动生成如 "11.28 - 12.27"

  startDate: string;      // "YYYY-MM-DD"

  endDate: string;        // "YYYY-MM-DD"（需 >= startDate）

  initialBudget: number;  // 本期初始生活费预算

  createdAt: number;

}

  

export interface LedgerBackupData {

  schemaVersion: 1;

  exportedAt: string;

  lastBackupAt?: string;

  activeCycleId: string | null;

  cycles: BudgetCycle[];

  categories: Category[];

  transactions: Transaction[];

}

**默认预置分类**

- **支出分类**：餐饮、零食饮料、交通、购物、日用、娱乐、学习、其他。
- **收入分类**：生活费补充、兼职、红包、退款、其他收入。

**4. 核心财务算法规格 (****src/core/budget.ts****)**

所有计算均限定在当前激活的 BudgetCycle 区间 [startDate, endDate] 内（仅统计日期落在该闭区间内的 transactions），并封装为无副作用纯函数，配单元测试覆盖边界情况。

1. **本期动态总预算 (effectiveTotalBudget)**

- initialBudget + 本周期内所有 income 交易总额（收入直接拉高本期可花预算）。

3. **本期总预算剩余 (totalRemainingBudget)**

- effectiveTotalBudget - 本周期内所有 expense 交易总额（可为负数，表示已超支）。

5. **指定日期 D 的当日日均可用基准 (getDailyAllowance(cycle, txs, D))**

- 计算从 D 到 endDate 的剩余天数 remainingDays = diffDays(D, endDate) + 1（若小于 1 则返回 0）。
- 截至 D 当天开始前的累计支出：prevExpense = sum(expense where startDate <= tx.date < D)。
- 截至 D 当天（含当天）的累计收入：incomeUpToD = sum(income where startDate <= tx.date <= D)。
- 当日日均可用额度：dailyAllowance(D) = (initialBudget + incomeUpToD - prevExpense) / remainingDays。
- 优势：当天消费不会改变当天的日均基准线，便于准确核算今日剩余与昨日省钱；若今天有新收入入账，今日日均与总剩余立刻上涨，且不篡改昨天的省钱战绩。

7. **今日实时指标**

- **剩余天数日均可花（主数字）**：dailyAllowance(today)。
- **今日已花**：todayExpense = sum(expense where tx.date === today)。
- **今日还可花**：dailyAllowance(today) - todayExpense。

9. **昨日省钱战绩 (yesterdaySaving)**

- 令 yesterday = today - 1 天。
- 若 yesterday 落在 [startDate, endDate] 内：

- yesterdayAllowance = getDailyAllowance(cycle, txs, yesterday)
- yesterdayExpense = sum(expense where tx.date === yesterday)
- saved = yesterdayAllowance - yesterdayExpense
- 若 saved > 0：展示绿色正向提示 ▲ 昨天为自己省了 ¥{saved}
- 若 saved === 0：展示中性提示 昨天刚好卡点花完预算
- 若 saved < 0：展示柔和暖色提示 ▼ 昨天多花了 ¥{Math.abs(saved)}

- 若 today === startDate（周期第一天）：展示 新周期第 1 天 · 开启省钱节奏。
- 若 today > endDate（周期已结束）：卡片顶部提示「本周期已结束」，引导开启新周期。

**5. 视觉风格与页面交互设计**

**5.1 固定视觉设计系统（融合雾蓝灰卡片风 + 悬浮深色药丸底栏）**

- **禁止跟随系统深浅色切换**，固定使用以下柔和浅色视觉体系：

- **全局背景**：低饱和雾蓝灰微渐变（顶部 #C6D4D9 过渡到底部 #D7E2E6）。
- **主内容卡片**：半透明浅白磨砂玻璃（bg-white/65 backdrop-blur-md border border-white/50 rounded-[28px] shadow-sm）。
- **文字层级**：主标题与大数字用深炭黑 #111315；次要说明文字用冷灰 #5C6B73；正向省钱提示用沉稳绿 #1E7E4E；超支提示用柔和陶土红 #C85A4A。
- **强调元素**：状态胶囊、勾选对勾、主确认按钮统一采用纯黑药丸（bg-[#111315] text-white rounded-full）。
- **悬浮底部导航栏 (FloatingNav.tsx)**：

- 固定悬浮于底部安全区上方（bottom: calc(env(safe-area-inset-bottom) + 14px)），居中横向胶囊，宽度约 240px ~ 270px、高度 60px。
- 深色毛玻璃背景（bg-[#1A1C1E]/90 backdrop-blur-xl border border-white/12 shadow-[0_12px_32px_rgba(0,0,0,0.22)] rounded-full p-1.5）。
- 内含 **3 个入口**：**首页**（Wallet 或 Home 图标）、**统计**（PieChart 或 BarChart3 图标）、**设置**（SlidersHorizontal 或 Settings 图标）。
- 选中态呈现更深邃的圆角药丸高亮底块（bg-[#0B0C0D] text-white），未选中态为低透明白色图标（text-white/65），纯图标无文字标签。

**5.2 页面功能规格**

**1. 首页 (****HomePage.tsx****)**

- **顶部栏**：左侧显示当前周期日期范围与标题（如「日常记账」+ 小字 11.28 - 12.27）；**右上角放置唯一的极速记账按钮**——一个纯圆形半透明白底按钮（w-10 h-10 rounded-full bg-white/75 flex items-center justify-center shadow-sm），内部仅放黑色 + 图标（不显示「记一笔」文字），点击直接弹出 QuickAddModal。
- **核心数据大卡 (BudgetHeroCard.tsx)**：

- 左上角小图标 + 标题「日均可花」，右上角黑色圆角胶囊显示 剩 X 天。
- 左侧大号等宽/清晰数字展示**剩余天数日均可花金额**（如 ¥53.3）。
- 大数字正下方一行展示**昨日省钱战绩**（如绿色 ▲ 昨天为自己省了 ¥30.00）。
- 右侧嵌入极简 7 日消费竖条柱状图（深黑与浅白灰竖条交替，直观呈现近 7 天花费高低起伏）。
- 卡片底部用一条极细分割线隔开，清晰展示两项关键指标：**本期总预算剩余**（如 总剩余 ¥720.50）与**今日还可花**（如 今日剩 ¥33.30）。

- **今日明细区 (Today)**：

- 标题「今日明细」+ 副标题「今日已花 ¥XX · 共 X 笔」（若今日无账单，展示轻量引导文案）。
- 每笔账单为独立的浅白圆角长条卡片：左侧浅白圆角方框放分类图标，中间为分类名 + 备注与时间，右侧为圆角胶囊金额（支出显示 -¥18.5，收入用绿色显示 +¥100）。点击单条记录可直接打开弹窗编辑或删除。

- **本周打卡带 (WeekStreakStrip.tsx)**：

- 标题「本周节奏」，横向排列 一 二 三 四 五 六 日 7 个浅白圆形徽章。
- 周期内已过日期（含今天）：未超当日日均额度则在圆点右下角点亮黑色白色对勾徽章；超支则显示柔和橙红圆点；未来日期直接显示几号数字。

- 首次打开引导：若尚未设置任何周期，首页顶部展示极简引导卡片，点击直接输入「开始日期、结束日期、本期预算」即可立即开记。

**2. 极速记账弹窗 (****QuickAddModal.tsx****)**

- 底部抽屉式弹窗（Bottom Sheet），打开时默认选中「支出」，顶部胶囊可一键切换「支出 / 收入」。
- 金额显示区大字呈现，下方 4 列网格展示对应分类图标（一键点选），再下方为单行「备注输入框」+「日期选择胶囊（默认今天，可改补记前几天）」。
- 底部内置简洁数字键盘（含小数点、退格、及黑色圆角「完成」按钮），避免在 iPhone PWA 中频繁拉起系统软键盘导致页面跳动；点击「备注」时才呼出系统键盘。

**3. 统计页 (****StatsPage.tsx****)**

- 顶部支持切换查看当前周期或历史周期。
- **收支总览卡**：展示本周期初始预算、累计收入、累计支出、最终结余。
- **分类占比排行**：按支出分类汇总金额与百分比进度条，点击某一分类可筛选查看该分类下的明细。
- **周期全部账单流**：按日期倒序分组展示本周期所有记录，支持点击修改或删除。

**4. 设置页 (****SettingsPage.tsx****)**

- **当前周期与预算管理**：修改当前周期的起止日期与预算金额，或点击「开启新周期」（自动归档旧周期，历史账单完整保留）。
- **自定义分类管理**：支持新增、重命名、删除支出/收入分类。
- **数据备份与恢复**：

- 一键导出 ledger-backup-YYYY-MM-DD.json。
- 导入 JSON 备份（解析校验合法性，先预览周期数与账单数，二次确认后覆盖恢复）。
- 若距离上次备份超过 7 天，在设置页顶部显示温和提醒条。

**6. 关键工程规范与 iPhone PWA 避坑（必读）**

1. **iOS 顶部安全区防模糊遮挡（前置修复）**：

- index.html 必须配置 viewport-fit=cover、apple-mobile-web-app-capable="yes"、apple-mobile-web-app-status-bar-style="default"（浅色主题配合深色状态栏文字），且 <meta name="theme-color" content="#C6D4D9" /> 与页面顶部雾蓝灰背景色严格一致，避免状态栏色差断层。
- 所有主页面顶部容器统一使用 pt-[calc(env(safe-area-inset-top)+28px)]，确保标题与右上角 + 按钮完全位于灵动岛下方清晰区域；底部内容区预留 pb-[calc(env(safe-area-inset-bottom)+100px)]，防止最后一条明细被悬浮底栏遮挡。

3. **移动端触控手感**：

- 全局按钮与交互区域设置 touch-action: manipulation 与 select-none，禁止双击缩放与误选文本。

5. **GitHub Pages 子路径兼容**：

- vite.config.ts 默认 base: './'，GitHub Actions 构建时读取 VITE_BASE_PATH 环境变量；PWA manifest 的 start_url、scope 与图标路径均使用相对路径。
- 页面切换使用 React 状态或 Hash 路由（#/home、#/stats、#/settings），刷新永不 404。

7. **存储层解耦 (src/services/storage.ts)**：

- 所有读写通过异步 StorageAdapter 接口封装（当前基于 localStorage，命名空间前缀 minimal_ledger_v1_），并做好 try/catch 容错与 JSON 备份格式校验。

**7. 验收清单（MVP 完成标准）**

1. 创建任意跨月周期（如 11-28 至 12-27，预算 1500）后，首页准确显示剩余天数、日均可花与总预算剩余。
2. 补记一笔昨天的支出后，首页核心卡片准确显示「▲ 昨天为自己省了 ¥XX」或「▼ 昨天多花了 ¥XX」，且今日日均可花自动随之重新均摊。
3. 记入一笔今天的「收入」后，本期总预算剩余与今日日均可花立即上涨，且不改变昨天的省钱数字。
4. budget.test.ts 核心财务计算单元测试全部通过。
5. 导出 JSON 备份后清空本地缓存，重新导入可 100% 还原所有周期、分类与账单。
6. iPhone Safari 添加到主屏幕后：顶部标题与右上角圆形 + 按钮不被遮挡，底部深色药丸导航栏悬浮居中且不遮挡页面最下方内容。
