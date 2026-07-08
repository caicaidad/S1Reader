import { getFullImageUrl, getProxiedImageUrl } from '../services/api';

function normalizeText(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasMediaContent(el: HTMLElement): boolean {
  if (['IMG', 'VIDEO', 'AUDIO', 'SVG', 'IFRAME', 'OBJECT', 'EMBED', 'PICTURE'].includes(el.tagName)) {
    return true;
  }
  return !!el.querySelector('img, video, audio, svg, iframe, object, embed, picture');
}

function hasClientLink(el: HTMLElement): boolean {
  if (
    el.matches?.(
      'a[href*="pgyer.com"], a[href*="coolapk.com"], a[href*="github.com"], a[href*="ruking.com"], a[href*="koalcat.com"], a[href*="s1fun"]'
    )
  ) {
    return true;
  }
  return !!el.querySelector(
    'a[href*="pgyer.com"], a[href*="coolapk.com"], a[href*="github.com"], a[href*="ruking.com"], a[href*="koalcat.com"], a[href*="s1fun"]'
  );
}

function hasQuoteContent(el: HTMLElement): boolean {
  return el.matches?.('.quote, blockquote') || !!el.querySelector('.quote, blockquote');
}

function isIgnorableNode(node: ChildNode): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    return normalizeText(node.textContent || '') === '';
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as HTMLElement;
    if (['BR', 'WBR'].includes(el.tagName)) return true;
    if (hasMediaContent(el)) return false;
    return normalizeText(el.textContent || '') === '';
  }
  return true;
}

function isSeparatorNode(node: ChildNode): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    return /^[-_—一\s]{2,}$/.test(normalizeText(node.textContent || ''));
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as HTMLElement;
    if (el.tagName === 'HR' || el.tagName === 'BR') return true;
    return /^[-_—一\s]{2,}$/.test(normalizeText(el.textContent || ''));
  }
  return false;
}

function isClientSignatureText(text: string, hasClientLink: boolean): boolean {
  const normalized = normalizeText(text);
  if (!normalized || normalized.length > 200) return false;

  const lower = normalized.toLowerCase();
  const hasFrom = normalized.includes('来自');
  const platformHints = ['android', 'iphone', 'ipad', 'ios', 'harmony', '鸿蒙'];
  // Keep the signature detector conservative. Generic words like "app" or "助手"
  // appear frequently in normal discussion text and caused false positives.
  const strongClientHints = ['掌上s1', '掌坛', '客户端', '论坛助手', '鹅球', 's1fun', 'slfun'];
  const hasPlatform = platformHints.some((hint) => lower.includes(hint));
  const hasStrongClientWord = strongClientHints.some((hint) => lower.includes(hint));
  const hasVersion = /\bv?\d+(?:\.\d+){1,4}\b/i.test(normalized);
  const hasDivider = /^[-_—一]{2,}/.test(normalized);
  const isShortClientSignature =
    normalized.length <= 40 &&
    hasStrongClientWord &&
    (hasPlatform || /[,，]/.test(normalized) || hasClientLink);

  return hasFrom && (
    (hasPlatform && (hasVersion || hasStrongClientWord || hasClientLink)) ||
    (hasStrongClientWord && (hasVersion || hasClientLink)) ||
    (hasDivider && hasPlatform && hasVersion)
  ) || isShortClientSignature;
}

function isDirectTailSignatureText(text: string): boolean {
  const normalized = normalizeText(text);
  if (!normalized || normalized.length > 180) return false;

  return /^[-_—一]{2,}\s*(来自|发送自)/i.test(normalized);
}

function findDirectTailSignatureStart(nodes: ChildNode[]): number {
  for (let start = nodes.length - 1; start >= 0; start--) {
    const node = nodes[start];
    const text = normalizeText(node.textContent || '');
    if (!isDirectTailSignatureText(text)) continue;

    const slice = nodes.slice(start);
    const containsQuote = slice.some((candidate) => {
      if (candidate.nodeType !== Node.ELEMENT_NODE) return false;
      return hasQuoteContent(candidate as HTMLElement);
    });
    if (containsQuote) continue;

    return start;
  }

  return -1;
}

function stripTrailingSignatureFromHtmlFragment(content: string): string {
  if (typeof document === 'undefined') return content;
  const container = document.createElement('div');
  container.innerHTML = content;

  const nodes = Array.from(container.childNodes);
  if (nodes.length === 0) return content;

  let matchedStart = findDirectTailSignatureStart(nodes);
  if (matchedStart < 0) {
    for (let start = nodes.length - 1; start >= 0; start--) {
      const slice = nodes.slice(start);
      const containsQuote = slice.some((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return false;
        return hasQuoteContent(node as HTMLElement);
      });
      if (containsQuote) continue;

      const text = normalizeText(slice.map((node) => node.textContent || '').join(' '));
      const containsClientLink = slice.some((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return false;
        return hasClientLink(node as HTMLElement);
      });

      if (isClientSignatureText(text, containsClientLink)) {
        matchedStart = start;
        break;
      }

      if (!isIgnorableNode(nodes[start]) && text.length > 220) {
        break;
      }
    }
  }

  if (matchedStart >= 0) {
    while (matchedStart > 0 && (isIgnorableNode(nodes[matchedStart - 1]) || isSeparatorNode(nodes[matchedStart - 1]))) {
      matchedStart -= 1;
    }
    nodes.slice(matchedStart).forEach((node) => node.remove());
    return container.innerHTML;
  }

  return content;
}

export function stripClientSignatureHtml(content: string, showClientSignature: boolean): string {
  if (showClientSignature) return content;
  return stripTrailingSignatureFromHtmlFragment(content);
}

function processBlockquotesForSpeech(html: string): string {
  // 匹配 <blockquote> 内的引用头部：<font color="#999999">作者名 发表于 时间</font>
  // 结构：<font size="2"><a ...><font color="#999999">作者名 发表于 ...</font></a></font><br />
  return html.replace(
    /<blockquote>([\s\S]*?)<\/blockquote>/gi,
    (match, inner: string) => {
      // 提取作者名：匹配 "作者名 发表于"
      const authorMatch = inner.match(/([一-龥\w]+)\s*发表于/);
      if (!authorMatch) return match;

      const authorName = authorMatch[1];

      // 移除整个引用头部（从 <font size="2"> 到 </font></a></font><br />）
      let cleaned = inner.replace(
        /<font size="2"><a[^>]*><font[^>]*>[^<]*发表于[^<]*<\/font><\/a><\/font>\s*<br\s*\/?>/i,
        ''
      );

      // 也处理没有 font size="2" 包裹的情况
      cleaned = cleaned.replace(
        /<a[^>]*><font[^>]*>[^<]*发表于[^<]*<\/font><\/a>\s*<br\s*\/?>/i,
        ''
      );

      // 处理纯文本形式 "原帖由 XXX 发表于 ..."
      cleaned = cleaned.replace(/原帖由\s*[\s\S]*?发表于[\s\S]*?(?=<|\n|$)/, '');
      cleaned = stripTrailingSignatureFromHtmlFragment(cleaned);

      return `<blockquote>引用${authorName}发表的内容：${cleaned}</blockquote>`;
    }
  );
}

export function extractReadableTextFromPostHtml(content: string, showClientSignature: boolean): string {
  const cleaned = stripClientSignatureHtml(content, showClientSignature);
  const withQuotes = processBlockquotesForSpeech(cleaned);

  const parser = new DOMParser();
  const doc = parser.parseFromString(withQuotes, 'text/html');

  doc.querySelectorAll('img, .pstatus, .tip, script, style').forEach((el) => el.remove());

  return normalizeText(doc.body.textContent || '');
}

export function extractPostImageUrlsFromHtml(content: string): string[] {
  if (typeof DOMParser === 'undefined') return [];

  const parser = new DOMParser();
  const doc = parser.parseFromString(content, 'text/html');
  const urls = new Set<string>();

  doc.querySelectorAll('img').forEach((img) => {
    const fileUrl = img.getAttribute('file') || '';
    const srcUrl = img.getAttribute('src') || '';
    const zoomUrl = img.getAttribute('zoomfile') || '';

    let imageUrl = fileUrl || srcUrl;
    if (!imageUrl || imageUrl.includes('static.stage1st.com/image/common/none.gif')) {
      imageUrl = zoomUrl || fileUrl;
    }

    if (imageUrl && !imageUrl.includes('static.stage1st.com/image/common/none.gif')) {
      urls.add(getProxiedImageUrl(getFullImageUrl(imageUrl)));
    }

    if (zoomUrl && !zoomUrl.includes('static.stage1st.com/image/common/none.gif')) {
      urls.add(getProxiedImageUrl(getFullImageUrl(zoomUrl)));
    }
  });

  return Array.from(urls);
}
