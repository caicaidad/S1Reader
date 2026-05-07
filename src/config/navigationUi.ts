export type VerticalAlign = 'top' | 'center';
export type HorizontalAlign = 'left' | 'center';

export interface NavigationButtonUiConfig {
  // 按钮最小左右宽度，例如 min-w-[5rem]
  minWidthClass: string;
  // 按钮上下高度，例如 h-14
  heightClass: string;
  // 按钮左右内边距，例如 px-2.5
  paddingXClass: string;
  // 按钮顶部内边距；想让文字更靠上时可调
  paddingTopClass?: string;
  // 按钮文字字号，例如 text-sm
  textSizeClass: string;
  // 按钮文字行高，例如 leading-tight
  textLeadingClass: string;
  // 按钮本身在整条栏位里是贴顶部还是垂直居中
  selfAlign: VerticalAlign;
  // 按钮内部文字/内容在垂直方向是贴顶部还是居中
  textVerticalAlign: VerticalAlign;
  // 按钮内部文字/内容在水平方向是左对齐还是居中
  textHorizontalAlign: HorizontalAlign;
}

export interface NavigationBarUiConfig {
  // 整条栏位的上下高度，例如 h-28
  heightClass: string;
  // 整条栏位的左右内边距，例如 px-2
  paddingXClass: string;
  // 整条栏位的顶部内边距；想让按钮整体更贴顶部可调
  paddingTopClass?: string;
  // 栏位内部各按钮/元素之间的水平间距，例如 gap-1.5
  gapClass: string;
  // 栏位内子元素整体是贴顶部还是垂直居中
  contentAlign: VerticalAlign;
}

export interface SectionTabBarUiConfig {
  bar: NavigationBarUiConfig;
  loadingPaddingXClass: string;
  loadingPaddingTopClass?: string;
  button: NavigationButtonUiConfig;
}

export interface PaginationUiConfig {
  bar: NavigationBarUiConfig;
  button: NavigationButtonUiConfig;
  pageInfoMinWidthClass: string;
  pageInfoHeightClass: string;
  pageInfoPaddingXClass: string;
  pageInfoTextSizeClass: string;
  pageInfoTextLeadingClass: string;
  pageInfoSelfAlign: VerticalAlign;
  pageInfoTextVerticalAlign: VerticalAlign;
  pageInfoTextHorizontalAlign: HorizontalAlign;
}

export interface ThreadBottomBarUiConfig {
  bar: NavigationBarUiConfig;
  // 翻页按钮配置
  paginationButton: NavigationButtonUiConfig;
  // 朗读按钮配置
  speechButton: NavigationButtonUiConfig;
  // 翻页按钮左侧间距
  paginationButtonLeftMargin: string;
  // 页码信息样式
  pageInfoTextSizeClass: string;
  pageInfoTextColorClass: string;
}

// 底部板块标签栏的统一配置。
// 以后想调“板块栏高度、按钮大小、文字位置”，只改这里。
export const sectionTabBarUi: SectionTabBarUiConfig = {
  bar: {
    // 整条板块栏的上下高度
    heightClass: 'h-[4rem]',
    // 整条板块栏的左右留白
    paddingXClass: 'px-0',
    // 整条板块栏的顶部留白；越大按钮越往下
    paddingTopClass: 'pt-0',
    // 板块按钮之间的间距
    gapClass: 'gap-0',
    // 板块按钮整体在栏内贴顶部还是居中
    contentAlign: 'top',
  },
  // Loading 文案左右留白
  loadingPaddingXClass: 'px-2',
  // Loading 文案顶部留白
  loadingPaddingTopClass: 'pt-1.5',
  button: {
    // 板块按钮最小左右宽度
    minWidthClass: 'min-w-[5rem]',
    // 板块按钮上下高度
    heightClass: 'h-10',
    // 板块按钮左右内边距
    paddingXClass: 'px-2.5',
    // 板块按钮顶部内边距；想让按钮文字更靠上可调
    paddingTopClass: 'pt-1.5',
    // 板块按钮文字字号
    textSizeClass: 'text-sm',
    // 板块按钮文字行高
    textLeadingClass: 'leading-tight',
    // 板块按钮本身在栏内贴顶部还是居中
    selfAlign: 'top',
    // 板块按钮内部文字垂直位置
    textVerticalAlign: 'center',
    // 板块按钮内部文字水平位置
    textHorizontalAlign: 'center',
  },
};

// 主题页翻页栏的统一配置。
// 以后想调“翻页栏高度、按钮大小、中间页码块大小、文字位置”，只改这里。
export const paginationUi: PaginationUiConfig = {
  bar: {
    // 整条翻页栏的上下高度
    heightClass: 'h-[4rem]',
    // 整条翻页栏的左右留白
    paddingXClass: 'px-2',
    // 整条翻页栏的顶部留白；越大按钮越往下
    paddingTopClass: 'pt-0',
    // 翻页按钮和中间页码块之间的水平间距
    gapClass: 'gap-1.5',
    // 翻页栏内子元素整体贴顶部还是居中
    contentAlign: 'top',
  },
  button: {
    // 上一页/下一页按钮最小左右宽度
    minWidthClass: 'min-w-[5rem]',
    // 上一页/下一页按钮上下高度
    heightClass: 'h-10',
    // 上一页/下一页按钮左右内边距
    paddingXClass: 'px-2.5',
    // 上一页/下一页按钮文字字号
    textSizeClass: 'text-sm',
    // 上一页/下一页按钮文字行高
    textLeadingClass: 'leading-tight',
    // 按钮本身在翻页栏内贴顶部还是居中
    selfAlign: 'top',
    // 按钮内部文字垂直位置
    textVerticalAlign: 'center',
    // 按钮内部文字水平位置
    textHorizontalAlign: 'center',
  },
  // 中间“当前页/总页数”区块最小左右宽度
  pageInfoMinWidthClass: 'min-w-[5rem]',
  // 中间“当前页/总页数”区块上下高度
  pageInfoHeightClass: 'h-10',
  // 中间“当前页/总页数”区块左右内边距
  pageInfoPaddingXClass: 'px-3',
  // 中间页码文字字号
  pageInfoTextSizeClass: 'text-sm',
  // 中间页码文字行高
  pageInfoTextLeadingClass: 'leading-tight',
  // 中间页码区块本身在翻页栏内贴顶部还是居中
  pageInfoSelfAlign: 'top',
  // 中间页码文字垂直位置
  pageInfoTextVerticalAlign: 'center',
  // 中间页码文字水平位置
  pageInfoTextHorizontalAlign: 'center',
};

// 线程页面底部栏的统一配置。
// 以后想调“底部栏高度、翻页按钮位置、朗读按钮位置、页码信息样式”，只改这里。
export const threadBottomBarUi: ThreadBottomBarUiConfig = {
  bar: {
    // 整条底部栏的上下高度
    heightClass: 'h-[4rem]',
    // 整条底部栏的左右留白
    paddingXClass: 'px-2',
    // 整条底部栏的顶部留白
    paddingTopClass: 'pt-2',
    // 底部栏内子元素之间的水平间距
    gapClass: 'gap-2',
    // 底部栏内子元素整体贴顶部还是居中
    contentAlign: 'center',
  },
  // 翻页按钮配置
  paginationButton: {
    // 翻页按钮最小左右宽度
    minWidthClass: 'min-w-[3rem]',
    // 翻页按钮上下高度
    heightClass: 'h-8',
    // 翻页按钮左右内边距
    paddingXClass: 'px-2',
    // 翻页按钮文字字号
    textSizeClass: 'text-sm',
    // 翻页按钮文字行高
    textLeadingClass: 'leading-tight',
    // 按钮本身在底部栏内贴顶部还是居中
    selfAlign: 'center',
    // 按钮内部文字垂直位置
    textVerticalAlign: 'center',
    // 按钮内部文字水平位置
    textHorizontalAlign: 'center',
  },
  // 朗读按钮配置
  speechButton: {
    // 朗读按钮最小左右宽度
    minWidthClass: 'min-w-[3rem]',
    // 朗读按钮上下高度
    heightClass: 'h-8',
    // 朗读按钮左右内边距
    paddingXClass: 'px-2',
    // 朗读按钮文字字号
    textSizeClass: 'text-sm',
    // 朗读按钮文字行高
    textLeadingClass: 'leading-tight',
    // 按钮本身在底部栏内贴顶部还是居中
    selfAlign: 'center',
    // 按钮内部文字垂直位置
    textVerticalAlign: 'center',
    // 按钮内部文字水平位置
    textHorizontalAlign: 'center',
  },
  // 翻页按钮左侧间距
  paginationButtonLeftMargin: 'ml-4',
  // 页码信息样式
  pageInfoTextSizeClass: 'text-sm',
  pageInfoTextColorClass: 'text-gray-500',
};

export function alignItemsClass(align: VerticalAlign): string {
  return align === 'top' ? 'items-start' : 'items-center';
}

export function selfAlignClass(align: VerticalAlign): string {
  return align === 'top' ? 'self-start' : 'self-center';
}

export function justifyContentClass(align: HorizontalAlign): string {
  return align === 'left' ? 'justify-start' : 'justify-center';
}

export function textAlignClass(align: HorizontalAlign): string {
  return align === 'left' ? 'text-left' : 'text-center';
}
