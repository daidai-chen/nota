# Nota — 极简纯本地记账 PWA

> **给 AI Agent 的阅读说明**：Nota 是一款移动端优先（Mobile-First）、纯本地存储（Local-First）的个人极简记账 PWA，**不是**笔记或知识库应用，也**没有**账号系统与云端账本数据库。在提出功能、架构或第三方库接入建议前，请先遵守下文的技术栈现状与架构红线。

- **线上地址**：https://daidai-chen.github.io/nota/
- **代码仓库**：https://github.com/daidai-chen/nota
- **主要形态**：iPhone Safari「添加到主屏幕」独立 PWA 模式（离线可用）
- **当前线上版本**：V5.9（V6.0 本地迭代中）

---

## 1. 技术栈与部署

- **前端框架**：React + TypeScript + Vite + Tailwind CSS
- **PWA 与离线缓存**：`vite-plugin-pwa`（manifest 与 Service Worker 配置在根目录 `vite.config.ts`）
- **部署托管**：GitHub Pages（`base: '/nota/'`，通过 GitHub Actions 自动构建部署）
- **本地持久化**：通过 `StorageAdapter`（`src/services/storage.ts`）封装浏览器 `localStorage`，支持手动导出/导入 JSON 与 CSV 备份
- **字体与图标**：原生 Apple 系统字体栈（`SF Pro Display` / `SF Pro Text` / `PingFang SC`）+ 全局等宽数字 `tabular-nums`；线性图标使用 `lucide-react`，分类图标使用原生 Apple Color Emoji
- **AI 识图能力（无登录中转）**：前端 `src/services/aiReceipt.ts` 通过无状态 Supabase Edge Function（`nota-receipt-ai`，关闭 JWT 校验、CORS 限源）转发调用智谱免费视觉模型（`glm-4.6v-flash`），仅做单次票据识别解析，不在云端落库

---

## 2. 核心功能结构

- **分离式底部导航（`FloatingNav.tsx`）**：左侧 4 格液态玻璃底栏（首页 / 统计 / 规划中心 / 设置）+ 右侧独立圆形 `+` 按钮（全局固定为「极速记一笔」）
- **首页（`HomePage.tsx`）**：无框居中大金额 Hero（支持 `日 | 周 | 月` 切换与 `.numericText()` 原地模糊数字动效）+ 按日分组 G2 超椭圆卡片列表（支持左滑快捷操作）
- **极速记一笔（`QuickAddModal.tsx`）**：原地模糊数字动效、常驻 3D 圆柱分类滚轮（`CategoryWheelPicker.tsx`）、无框 72px 光斑键盘、可折叠计算器条、定制连续月历抽屉（`DatePickerSheet.tsx`）、高频备注胶囊及 AI 识图入口
- **统计页（`StatsPage.tsx`）**：液态玻璃顶栏、横向 3D 周期滚轮（`PeriodWheelPill.tsx`）、单色圆角环形图、胶囊趋势柱图与逐日细柱图、明细下钻抽屉及全局历史搜索
- **规划中心（`BudgetPage.tsx`）**：顶部居中下拉胶囊切换 **预算 / 储蓄 / 债务** 三大模块，右上角使用 `新建` 玻璃胶囊与右下角全局 `+` 消歧；三大新建表单统一采用 iOS Modal Sheet 与按需呼出数字键盘
- **设置页（`SettingsPage.tsx`）**：浅色/深色外观切换、分类管理、JSON/CSV 数据备份与恢复

---

## 3. 架构与设计红线（不可违背）

1. **视觉体系（L1 / D1 黑白极简反色）**
   - **浅色 L1**：画布 `#F2F2F7`、卡片 `#FFFFFF`、内嵌底托 `#EFEFF4`、主文字 `#111315`
   - **深色 D1（OLED 纯黑）**：画布 `#000000`、卡片 `#1C1C1E`、内嵌底托 `#2C2C2E`、主文字 `#FFFFFF`
   - **克制用色**：全站不引入红绿收支语义色，仅危险删除与预算超支允许克制正红（`#DC2626` / `#E0434B`），让原生 Apple Color Emoji 成为唯一色彩焦点
2. **Local-First 与零负担原则**
   - 不引入用户注册/登录、云端账本数据库、复杂多账户转账体系
   - 任何改动必须 100% 向下兼容历史 `localStorage` 数据与 JSON/CSV 备份格式
3. **全局数据格式规范**
   - 统一 `formatMoney` + `tabular-nums`：全站启用千分位逗号；整数不补 `.00`（如 `¥1,500`），存在非零小数强制保留两位（如 `¥111.90`）
   - 百分比统一取整（如 `59%`，极小值 `<1%`）
   - 全站 UI 仅展示日期、不展示 `HH:mm`（底层保留 `createdAt` 用于排序与备份）
4. **已废弃的历史方案（不要走回头路）**
   - 已取消「预算模式 / 纯记账模式」双模式切换
   - 已放弃动态 24 小时天光渐变背景与暗调烟熏玻璃体系
   - 已移除 Google Fonts（Inter）外链，回归原生系统字体栈
   - 预算/储蓄/债务表单取消常驻数字键盘，改为点击金额按需呼出
5. **iOS Safari / PWA 真机约束**
   - 输入框字号必须 `>= 16px`，防止 iOS Safari 聚焦自动放大视口
   - 交互热区满足 Apple HIG `44×44pt`，适配灵动岛与底部安全区（`safe-area-inset-*`），支持 `prefers-reduced-motion`
   - 注意 iOS 沙盒限制：Safari 浏览器与主屏幕 PWA 的 `localStorage` 相互隔离

---

## 4. 核心目录索引（供 Agent 按需查阅源码）

```text
├── vite.config.ts                # Vite 构建配置与 vite-plugin-pwa（manifest / SW）
├── index.html                    # PWA meta、安全区与视口配置
└── src/
    ├── index.css                 # L1/D1 语义 Token、Liquid Glass、超椭圆与动效样式
    ├── types/ledger.ts           # 核心数据模型（账单、分类、预算、储蓄、债务、备份结构）
    ├── services/
    │   ├── storage.ts            # StorageAdapter 本地存储封装与 JSON/CSV 导入导出
    │   └── aiReceipt.ts          # AI 账单识图请求封装（对接 Supabase Edge Function）
    ├── core/                     # 纯财务/统计/预算计算引擎与 Vitest 单元测试
    ├── pages/                    # 四大一级页面（Home / Stats / Budget / Settings）
    └── components/               # FloatingNav、QuickAddModal、RollingAmount、图表与抽屉组件
```

---

## 5. 本地开发与验证

```bash
npm install
npm run dev      # 本地开发预览
npm test         # 运行 Vitest 单元测试
npm run build    # TypeScript 类型检查与 Vite 生产构建
```
