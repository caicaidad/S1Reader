# S1Reader AI 接手文档

本文档用于帮助后续新任务中的 AI 或开发者快速理解 `S1Reader` 当前现状、关键架构、运行依赖、最近几轮已落地改动、约束条件和常见坑位。

建议新任务开始前，优先阅读本文档，再按需阅读相关源码文件。

## 1. 项目定位

`S1Reader` 是一个基于 `React + TypeScript + Vite + Capacitor(Android)` 的 Stage1st 论坛阅读器。

当前项目同时支持两种主要运行方式：

- Web/桌面浏览器开发模式
- Android APK 真机/模拟器运行

核心能力包括：

- 浏览论坛首页、板块、主题、帖子内容
- 主题页翻页与长按快速跳页
- 帖子自动语音朗读
- 论坛登录与验证码处理
- 隐藏客户端“小尾巴”
- 下一页内容与图片预加载
- Android 打包与 APK 交付

## 2. 当前技术栈

- 前端框架：`React 19`
- 构建工具：`Vite 8`
- 语言：`TypeScript`
- 样式：`Tailwind CSS` + 少量 `App.css` / `index.css`
- Android 容器：`Capacitor`
- 网络：
  - Web 端通过本地代理 `proxy.mjs` 转发论坛请求
  - Native 端通过 `CapacitorHttp` 直连
- HTML 解析：`cheerio`
- 语音：
  - Android 优先使用 `@capgo/capacitor-speech-synthesis`
  - 辅助用 `@capacitor-community/text-to-speech`
  - Web 端可走浏览器语音/Edge TTS 路径

## 3. 当前目录与关键文件

### 3.1 关键入口

- `src/main.tsx`
  - React 挂载入口
- `src/App.tsx`
  - 应用根结构
  - Provider 组装
  - 浏览器专用手机圆角外壳

### 3.2 页面与组件

- `src/components/Panel.tsx`
  - 主内容区调度
  - 板块列表 / 主题页 / 搜索 / 设置等视图切换
  - 线程页翻页时，为保住朗读状态，不会在已有内容时整页卸载 `ThreadView`
- `src/components/ThreadView.tsx`
  - 单个主题的帖子内容视图
  - 帖子渲染、线程页底部翻页栏、朗读控制入口
  - 翻页后滚动归顶
  - 首次进入主题才恢复阅读进度
  - 顶部标题过长时允许换行，不再省略
  - 每层右上角提供三点操作入口
  - 菜单支持点击外部关闭
  - 支持“从此楼开始阅读”
  - 线程页底部 `<` / `页码` / `>` 逻辑当前直接实现于本文件
- `src/components/ThreadList.tsx`
  - 板块下主题列表
  - 当前已做过留白压缩、行距收紧
  - 已恢复日间模式论坛原生底色
  - 已支持返回板块后恢复滚动位置，并尽量让上次点开的主题回到视口中部附近
  - 顶部“分区名 + 搜索 + 设置”区域在主题列表滚动时固定吸附在顶部
- `src/components/TabBar.tsx`
  - 底部板块页签栏
  - 样式已配置化
- `src/components/Pagination.tsx`
  - 保留的通用翻页组件
  - 当前线程页底部翻页逻辑并未直接复用它
  - 若后续要统一翻页行为，可参考其长按跳首页/末页实现
- `src/components/Settings.tsx`
  - 设置项 UI
  - 已包含“显示客户端小尾巴”开关

### 3.3 Hook 层

- `src/hooks/useForumScraper.ts`
  - 论坛首页、板块、主题数据抓取 Hook
  - 当前实现了：
    - 当前页数据加载
    - 线程页按 `url + page` 缓存
    - 同页请求去重
    - 下一页 HTML 预抓取
    - 下一页图片资源预热
- `src/hooks/useSpeech.ts`
  - 语音朗读核心逻辑
  - 当前行为：
    - 仅朗读“楼层号 + 正文”
    - 不读作者名
    - 不读隐藏掉的小尾巴
    - 翻页时关闭旧朗读会话
    - 跨页续读
- `src/hooks/useReadProgress.ts`
  - 阅读进度记录
- `src/hooks/useThreadListDisplay.ts`
  - 主题列表/线程显示配置
  - 当前包括 `showClientSignature`
- `src/hooks/useTabBarConfig.ts`
  - 底部版块页签顺序与显示配置

### 3.4 服务层

- `src/services/api.ts`
  - 网络请求主入口
  - Web 端依赖 `http://localhost:9001`
  - Native 端使用 `CapacitorHttp`
  - 图片代理能力也在这里
- `src/services/parser.ts`
  - 论坛 HTML 解析逻辑

### 3.5 工具与配置

- `src/utils/postContent.ts`
  - 帖子内容后处理核心工具
  - 当前负责：
    - 小尾巴识别与移除
    - 提取朗读纯文本
    - 提取帖子图片 URL 供预热
- `src/config/navigationUi.ts`
  - 底部板块栏、主题页翻页栏的样式配置中心
  - 当前所有高度、宽度、按钮对齐、文字对齐都已集中到这里
  - 文件里有完整中文注释
- `src/config/manualSections.ts`
  - 首页未暴露但可直接访问的版块手动补充配置
  - 当前可在这里追加 `fid`、名称、URL，让隐藏子版块进入客户端列表
- `proxy.mjs`
  - Web 端论坛代理
  - 若它没启动，浏览器端几乎一定无法访问论坛

## 4. 当前已落地的重要能力

### 4.1 翻页与定位

- 主题页支持正常翻页
- 支持长按上一页跳首页
- 支持长按下一页跳末页
- 长按翻页按钮不会选中文字
- 点击翻页按钮后不会残留选中底图
- 翻页后页面滚动会回到新页顶部
- 首次进入主题时，如果命中阅读进度，会恢复到保存楼层
- 后续手动翻页不会再被旧阅读进度覆盖

### 4.2 语音朗读

- 仅朗读：
  - `第X楼`
  - 清洗后的正文
- 不朗读：
  - 作者名
  - 被隐藏的小尾巴
- 自动朗读支持跨页续读
- 翻页时会终止旧页朗读，防止多个朗读同时播放
- 当前每层通过三点操作菜单可触发“从此楼开始阅读”
- 已取消“长按楼层打开菜单”的旧交互，避免与新入口重复
- `MIMO` 预缓存当前会并发准备后续 5 楼；开启随机音色时，同一楼一旦预选音色后会在实际播放时复用，避免因随机音色变化导致缓存失配
- `MIMO` 播放阶段已加入 watchdog；若某楼层长时间无进展，会先自动重试 1 次，仍失败则跳过当前楼继续下一楼，避免整段连续朗读永久卡死
- Android 真机运行时，`MIMO` 调试日志会同步落盘到应用私有目录 `Documents/speech-debug/mimo-playback-hang.ndjson`
- 设置页新增“导出 MiMo 调试日志”和“清空 MiMo 调试日志”入口，可直接通过系统分享把真机日志发出

### 4.3 楼层操作入口

- 每层右上角有三点按钮作为统一操作入口
- 当前已落地菜单项：
  - `从此楼开始阅读`
- 当前交互规则：
  - 点击三点按钮打开菜单
  - 点击菜单外部关闭菜单
  - 楼层本体长按不再触发任何菜单

### 4.4 小尾巴隐藏

设置项位置：

- 设置页 -> `显示客户端小尾巴`

默认行为：

- 默认关闭显示，即默认隐藏

当前已覆盖的小尾巴模式包括但不限于：

- `--- 来自 Xiaomi ... Android ... 掌上S1 v...`
- `论坛助手,iPhone`
- `论坛助手,Android`
- `--- 来自 S1Fun`
- 指向 `koalcat.com` / `s1fun` 等短链署名

注意：

- 小尾巴识别是按“帖子正文尾部结构 + 关键词 + 链接特征”做的
- 识别规则必须保持保守，不能因为正文中出现 `app`、`appleID`、`app store` 等普通词汇就误删整段正文
- 若帖子里包含引用块，不能因为引用内容中带有“来自 xxx / 鹅球 v...”就把引用后的真实回复一并裁掉
- 逻辑集中在 `src/utils/postContent.ts`

### 4.5 图片与表情

- 帖子正文大图仍然支持正常点击和代理加载
- 表情图已与正文混排
- 表情不会再单独占一行
- 表情使用 `text-bottom` 对齐
- 表情保持原始尺寸，不按文字大小缩放

### 4.6 预加载

当前页加载完成后会自动：

- 预抓取下一页帖子 HTML
- 预热下一页图片资源

这样翻到下一页时更顺，图片也更容易秒开。

### 4.7 浏览器手机外壳预览

- 浏览器环境下会启用手机圆角外壳
- 模拟内容包括：
  - 圆角屏幕
  - 设备外框
  - 阴影
  - 灵动岛
  - 听筒 / 前摄
  - 侧边按钮
  - Home Indicator
- 真机 APK / Capacitor Native 环境不会启用这个外壳

## 5. 当前最重要的行为约束

这些约束已经在多轮任务里确认过，后续修改时尽量不要破坏。

### 5.1 朗读约束

- 只读“楼层号 + 正文”
- 不读作者
- 不读隐藏小尾巴
- 翻页不能出现多路朗读并发
- “从此楼开始阅读”必须可以直接启动朗读
- 楼层菜单只能通过三点操作入口触发，不再依赖楼层长按

### 5.2 翻页约束

- 翻页后必须从新页顶部开始显示
- 首次进入主题才允许按阅读进度恢复
- 长按翻页和普通翻页都必须满足上述规则
- 长按翻页按钮不能触发文字选中
- 翻页按钮点击后不能残留底图式选中态

### 5.3 UI 一致性约束

- `Pagination` 与 `TabBar` 的高度和视觉逻辑应保持一致
- 相关参数必须优先通过 `src/config/navigationUi.ts` 调整
- 不要再把这些尺寸散落回组件类名里

### 5.4 环境约束

- 浏览器/Web 开发模式依赖：
  - Vite: `5173`
  - 代理: `9001`
- APK 真机运行不依赖本地代理
- 手机圆角外壳只允许在非原生环境启用

## 6. 运行方式

### 6.1 浏览器开发模式

需要同时启动两个进程：

```bash
npm run dev
node proxy.mjs
```

默认地址：

- 前端：`http://localhost:5173/`
- 代理：`http://localhost:9001/`

如果前端打开后无法加载论坛内容，第一件事先检查：

- `proxy.mjs` 是否还活着
- 报错里是否出现：
  - `ERR_CONNECTION_REFUSED`
  - `Failed to fetch content. The CORS proxy may be unavailable.`

### 6.2 Android 构建

同步 Capacitor：

```bash
npx cap sync android
```

Debug 包：

```bash
cd android
.\gradlew.bat assembleDebug
```

Release 包：

```bash
cd android
.\gradlew.bat assembleRelease
```

如果通过命令行直接构建而不是通过 Android Studio，当前机器上至少需要补齐：

```powershell
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME="C:\Users\Admin\AppData\Local\Android\Sdk"
$env:ANDROID_SDK_ROOT="C:\Users\Admin\AppData\Local\Android\Sdk"
```

当前项目已验证可输出：

- `android/app/build/outputs/apk/debug/app-debug.apk`
- `android/app/build/outputs/apk/release/app-release-unsigned.apk`
- `android/app/build/outputs/apk/release/app-release-signed.apk`

说明：

- `app-release-signed.apk` 是测试签名版
- 当前使用本机 `debug keystore` 做签名
- 已在命令行实际验证 `app-release-signed.apk` 通过 `apksigner verify`
- 可安装测试，但不等于正式发布签名
- Android 命令行构建前，本地 `android/local.properties` 需要指向 SDK；当前机器已使用 `sdk.dir=C:\\Users\\Admin\\AppData\\Local\\Android\\Sdk`

## 7. 当前配置化入口

### 7.1 导航与翻页栏配置

文件：

- `src/config/navigationUi.ts`

当前已可配置：

- 板块栏高度
- 板块栏左右留白
- 板块栏顶部留白
- 板块按钮最小宽度
- 板块按钮高度
- 板块按钮文字水平/垂直对齐
- 翻页栏高度
- 翻页按钮高度
- 翻页按钮宽度
- 页码块尺寸

注意：

- 高度微调应优先使用 Tailwind 任意值写法
- 比如：
  - `h-[4rem]`
  - `h-[4.25rem]`
  - `h-[4.5rem]`

不要写：

- `h-18`
- `h-19`

原因：

- 这些不是 Tailwind 默认内置类
- 往往不会生效
- 会导致高度退回“自动高度”

### 7.2 主题列表显示配置

文件：

- `src/hooks/useThreadListDisplay.ts`

当前包括：

- 是否显示帖子详情

### 7.3 手动补充版块

文件：

- `src/config/manualSections.ts`

适用场景：

- 某些子版块可通过 `forum-xx-1.html` 直接访问
- 但论坛首页 `forum.php` 没有暴露入口
- 因此默认抓取结果不会把它们带进客户端

当前处理方式：

- 在 `manualSections.ts` 里手动补充 `ForumSection`
- `src/App.tsx` 会将手动补充版块与首页抓取结果按 `id` 去重合并
- 合并后它们会出现在设置页板块列表中，可拖拽到可见区

示例：

```ts
{
  id: '74',
  name: '马叉虫',
  url: 'forum-74-1.html',
}
```
- 标题字号
- 是否显示客户端小尾巴

## 8. 真机与浏览器差异

### 8.1 浏览器

- 依赖 `proxy.mjs`
- 有手机圆角外壳
- 主要用于快速调 UI / 调逻辑

### 8.2 真机 APK

- 不使用浏览器圆角外壳
- 真实全屏
- TTS、原生网络、图片、滚动表现更接近最终效果

如果要确认以下问题，优先真机验证：

- 朗读体验
- 滚动感受
- 图片加载
- 翻页流畅性
- 真实视觉边距

## 9. 最近几轮已经解决过的问题

以下问题已经处理过，后续回归时要重点留意不要被新改动打回去：

- 翻页后不再朗读
- 翻页后仍停在上一页滚动位置
- 长按跳末页后不在页首
- 翻页时多个朗读同时播放
- “从此楼开始阅读”点击后未实际启动朗读
- 线程页楼层菜单点击外部无法稳定关闭 / 触屏下被抢先关闭
- 楼层长按与三点菜单入口冲突
- 小尾巴隐藏不完整
- 小尾巴隐藏了但朗读还会读出来
- 朗读还会读作者名
- 表情图片单独占一行
- 表情被缩得和文字一样大
- 表情与文字顶部对齐不自然
- 翻页栏与底部板块栏尺寸/对齐不统一
- 线程页前后翻页按钮未接入长按直达首页/末页
- 线程页前后翻页按钮长按会选中文字
- 线程页前后翻页按钮点击后残留底图式选中态
- 线程页标题过长被省略，现已改为自动换行
- 浏览器端代理掉线导致页面空白
- 主题列表曾残留调试用白底、红边、蓝边，现已清理并恢复论坛原生日间底色
- 手机上下栏尺寸使用 `h-18` / `h-19` 不生效

## 10. 常见坑位

### 10.1 代理挂了不等于前端坏了

如果页面打不开论坛内容，但前端壳子还在，先查：

- `http://localhost:9001`

不是先改前端代码。

### 10.2 Tailwind 高度类别乱写会失效

错误示例：

- `h-18`
- `h-19`

推荐写法：

- `h-[4rem]`
- `h-[4.5rem]`
- `h-[4.75rem]`

### 10.3 跨页朗读和组件卸载强相关

如果为了 loading 态在翻页时把 `ThreadView` 整个卸载，很可能会导致：

- 语音停止
- 状态丢失
- 自动续读失败

### 10.4 阅读进度恢复逻辑不能乱放

如果恢复逻辑在每次翻页都参与，容易导致：

- 手动翻页后不在页首
- 长按跳页后被旧进度拖回中间

### 10.5 小尾巴规则不要只靠固定字符串

论坛尾巴形式很多，必须综合：

- 尾部位置
- 分隔线
- 客户端关键词
- 链接特征
- 版本号

## 11. 建议的新任务排查顺序

如果以后接到新任务，推荐顺序如下：

1. 先读本文件
2. 再看相关核心文件：
   - 网络问题：`src/services/api.ts`、`proxy.mjs`
   - 线程加载：`src/hooks/useForumScraper.ts`
   - 主题页渲染：`src/components/ThreadView.tsx`
   - 朗读：`src/hooks/useSpeech.ts`
   - 小尾巴/正文处理：`src/utils/postContent.ts`
   - 翻页/底部栏样式：`src/config/navigationUi.ts`
3. 浏览器问题先确认 `5173` 和 `9001`
4. 改完后至少跑：

```bash
npm run build
```

5. 如果涉及 Android，再跑：

```bash
npx cap sync android
cd android
.\gradlew.bat assembleDebug
```

## 12. 当前文档之外仍可能继续演进的点

这些还不是“冻结约定”，后续任务可能继续变化：

- 手机圆角外壳拟真程度
- 导航栏与翻页栏具体尺寸
- 主题列表视觉密度
- 朗读引擎优先级与降级策略
- 小尾巴识别规则范围
- 图片预热策略是否继续增强

## 13. 文档使用建议

后续 AI 新任务建议直接按下面方式理解项目：

- 产品目标：一个可读、可翻页、可朗读、可打 APK 的 S1 论坛阅读器
- 核心风险点：代理、翻页、朗读、小尾巴、图片、样式配置
- 首选配置入口：`src/config/navigationUi.ts`
- 首选内容清洗入口：`src/utils/postContent.ts`
- 首选线程加载入口：`src/hooks/useForumScraper.ts`
- 首选线程交互入口：`src/components/ThreadView.tsx`

如果后续文档需要继续维护，建议优先更新本文件，而不是继续把关键信息散落在聊天记录里。
