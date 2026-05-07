# CLAUDE.md

本文件为 Claude Code 在本仓库中工作时提供指导。

## 项目概述

S1Reader 是一个 Stage1st（S1）论坛阅读器，技术栈：React 19 + TypeScript + Vite 8 + Capacitor 8（Android）。支持浏览器开发模式和 Android APK 构建。

## 命令

```bash
# 开发（浏览器）—— 需要同时运行两个进程：
npm run dev              # Vite 开发服务器，端口 5173
node proxy.mjs           # CORS/认证代理，端口 9001（必须运行）

# 构建与检查
npm run build            # tsc -b && vite build（修改后必须运行）
npm run lint             # eslint .

# Android
npm run android:debug    # 构建 + cap sync
npm run cap:sync         # 仅 npx cap sync android
cd android && .\gradlew.bat assembleDebug    # debug APK
cd android && .\gradlew.bat assembleRelease  # release APK

# 签名 release APK
# 密钥库：android/app/s1reader.keystore（密码：s1reader123，别名：s1reader）
```

未配置测试框架——项目中没有测试。

## 架构

**数据流**：组件 → Hooks → 服务层（`api.ts`）→ 解析器（`parser.ts`）→ 类型

**状态管理**：React Context + `useReducer`（`AppContext.tsx`），设置和阅读进度通过 localStorage 持久化。

**网络策略**：
- **Web 浏览器**：前端（5173）→ CORS 代理（9001）→ 论坛服务器。内容加载失败时先检查代理。
- **原生（Android）**：`CapacitorHttp` 直连目标服务器，无需代理。

**缓存**：内存 `Map` 缓存帖子列表和帖子页面（key 为 `url + page`）。localStorage 存储阅读进度、设置、滚动位置。

**预加载**：当前页面加载完成后，自动预取下一页的 HTML 和图片。

### 按职责分类的关键文件

| 职责 | 文件 |
|------|------|
| 网络请求、图片代理 | [api.ts](src/services/api.ts) |
| HTML 解析（论坛首页、帖子列表、帖子内容） | [parser.ts](src/services/parser.ts) |
| 帖子加载、缓存、预加载 | [useForumScraper.ts](src/hooks/useForumScraper.ts) |
| 帖子视图、分页、朗读控制 | [ThreadView.tsx](src/components/ThreadView.tsx) |
| TTS 逻辑（原生、浏览器、Edge TTS、MiMo TTS） | [useSpeech.ts](src/hooks/useSpeech.ts) |
| 语音设置（引擎选择、音色、自动切换） | [SpeechSettingsContext.tsx](src/contexts/SpeechSettingsContext.tsx) |
| 客户端签名（小尾巴）剥离 | [postContent.ts](src/utils/postContent.ts) |
| 导航栏尺寸 | [navigationUi.ts](src/config/navigationUi.ts) |
| 全局应用状态（标签页、认证、历史） | [AppContext.tsx](src/contexts/AppContext.tsx) |
| CORS 代理服务器 | [proxy.mjs](proxy.mjs) |

## 关键约束

### 翻页时 ThreadView 不能卸载
翻页时卸载 `ThreadView` 会丢失朗读状态，破坏跨页自动朗读。该组件保持挂载，通过 props 接收新数据。Panel.tsx 通过在已有内容时不替换 ThreadView 来处理。

### 朗读规则
- 只朗读：楼层号 + 清洗后的帖子正文
- 不朗读：作者名、隐藏的客户端签名
- 翻页前必须终止旧朗读再开始新朗读
- "从本楼朗读"必须直接开始朗读（不能只设置状态）

### 分页规则
- 任何翻页后，滚动必须回到顶部
- 阅读进度恢复仅在首次进入帖子时触发，后续手动翻页不触发
- 长按上一页/下一页按钮分别跳转到第一页/最后一页
- 长按不能触发文本选择；点击不能残留选择高亮

### UI 一致性
- `Pagination` 和 `TabBar` 高度必须视觉一致
- 所有导航尺寸集中在 [navigationUi.ts](src/config/navigationUi.ts)——不要把尺寸分散到组件类中

### Tailwind 注意事项
非标准尺寸使用任意值：`h-[4rem]`、`h-[4.5rem]`。**永远不要**使用 `h-18`、`h-19` 等——这些不是 Tailwind 内置类，会静默回退为 auto 高度。

## 环境变量

定义在 `.env`（已 gitignore）。模板见 `.env.example`：

- `VITE_FORUM_BASE_URL` — 论坛基础 URL（默认：`https://stage1st.com/2b`）
- `VITE_CORS_PROXY_URL` — CORS 代理 URL（默认：`http://localhost:9001/`）
- `VITE_MIMO_API_KEY` — MiMo TTS API 密钥

## 样式

- Tailwind CSS 3，暗色模式使用 `class` 策略
- 主题 CSS 自定义属性在 [theme-dark.css](src/theme-dark.css) / [theme-light.css](src/theme-light.css)
- 图标来自 `lucide-react`
