import { memo, useEffect, useMemo, useRef, useCallback, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { ThreadData, Thread, Post } from '../types';
import { User, ArrowLeft, Volume2, Pause, Square, Star, MessageSquare, Send, X, Smile } from 'lucide-react';
import { rewriteImageUrl, getFullImageUrl, getProxiedImageUrl, fetchNativeImageDataUrl, loadForumSmilies, submitThreadReply } from '../services/api';
import type { ForumSmilieCategory } from '../services/api';
import { threadBottomBarUi } from '../config/navigationUi';
import { reportSpeechDebug, useSpeech } from '../hooks/useSpeech';
import { useReadProgress } from '../hooks/useReadProgress';
import type { ThreadListDisplayConfig } from '../hooks/useThreadListDisplay';
import { setScreenAwakeEnabled } from '../services/screenAwake';
import { extractReadableTextFromPostHtml, stripClientSignatureHtml } from '../utils/postContent';

const NEXT_PAGE_PULL_THRESHOLD = 72;
const NEXT_PAGE_PULL_MAX = 108;
const NEXT_PAGE_PULL_RELEASE_BUFFER = 12;
const NEXT_PAGE_BOTTOM_TOLERANCE = 24;

interface ThreadViewProps {
  thread: ThreadData;
  threadId: string;
  displayConfig: ThreadListDisplayConfig;
  onPageChange: (page: number) => void;
  onThreadClick: (thread: Thread) => void;
  onBack?: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onReplySubmitted?: () => void;
}

type ReplyTarget =
  | { type: 'thread' }
  | { type: 'post'; post: Post };

export function ThreadView({ thread, threadId, displayConfig, onPageChange, onThreadClick, onBack, isFavorite = false, onToggleFavorite, onReplySubmitted }: ThreadViewProps) {
  const isAndroidApp = Capacitor.getPlatform() === 'android';
  const { getProgress, setProgress } = useReadProgress();
  const postsRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const hasScrolledToReadPos = useRef(false);
  const hasAttemptedInitialRestore = useRef(false);
  const canSyncProgressRef = useRef(false);
  const isRestoringReadPos = useRef(false);
  const prevLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevLongPressTriggered = useRef(false);
  const nextLongPressTriggered = useRef(false);
  const nextPagePullStartYRef = useRef(0);
  const nextPageGestureLockedRef = useRef(false);
  const nextPagePullActiveRef = useRef(false);
  const [nextPagePullDistance, setNextPagePullDistance] = useState(0);
  const [nextPagePullReady, setNextPagePullReady] = useState(false);

  const savedProgress = getProgress(threadId);

  useEffect(() => {
    hasScrolledToReadPos.current = false;
    hasAttemptedInitialRestore.current = false;
    canSyncProgressRef.current = false;
    isRestoringReadPos.current = false;
  }, [threadId]);

  useEffect(() => {
    if (postsRef.current) {
      postsRef.current.scrollTop = 0;
    }
    hasScrolledToReadPos.current = false;
    isRestoringReadPos.current = false;
    if (hasAttemptedInitialRestore.current) {
      canSyncProgressRef.current = true;
    }
    nextPageGestureLockedRef.current = false;
    nextPagePullActiveRef.current = false;
    setNextPagePullDistance(0);
    setNextPagePullReady(false);
  }, [thread.currentPage, threadId]);

  useEffect(() => {
    if (hasAttemptedInitialRestore.current) return;
    if (hasScrolledToReadPos.current) return;
    if (!postsRef.current) return;

    if (!savedProgress || savedProgress.page !== thread.currentPage) {
      hasAttemptedInitialRestore.current = true;
      canSyncProgressRef.current = true;
      return;
    }

    const targetFloor = savedProgress.floor;
    const targetEl = postsRef.current.querySelector(`[data-floor="${targetFloor}"]`);
    if (!targetEl) return;

    isRestoringReadPos.current = true;
    const timeoutId = window.setTimeout(() => {
      targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
      hasScrolledToReadPos.current = true;
      hasAttemptedInitialRestore.current = true;
      window.requestAnimationFrame(() => {
        isRestoringReadPos.current = false;
        canSyncProgressRef.current = true;
        setProgress(threadId, thread.currentPage, targetFloor);
      });
    }, 100);

    return () => window.clearTimeout(timeoutId);
  }, [thread.posts, thread.currentPage, savedProgress, setProgress, threadId]);

  useEffect(() => {
    const postsEl = postsRef.current;
    if (!postsEl) return;

    const getTopVisibleFloor = () => {
      const containerRect = postsEl.getBoundingClientRect();
      const items = postsEl.querySelectorAll<HTMLElement>('[data-floor]');
      let bestFloor = 0;
      let bestTop = Number.POSITIVE_INFINITY;

      items.forEach((item, index) => {
        const rect = item.getBoundingClientRect();
        const visible = rect.bottom > containerRect.top && rect.top < containerRect.bottom;
        if (!visible) return;

        const itemTopWithinContainer = Math.max(rect.top, containerRect.top) - containerRect.top;
        const floor = Number(item.getAttribute('data-floor'));
        const effectiveFloor = Number.isFinite(floor) && floor > 0 ? floor : index + 1;

        if (itemTopWithinContainer < bestTop) {
          bestTop = itemTopWithinContainer;
          bestFloor = effectiveFloor;
        }
      });

      return bestFloor;
    };

    const observer = new IntersectionObserver(
      () => {
        if (isRestoringReadPos.current || !canSyncProgressRef.current) return;
        const topVisibleFloor = getTopVisibleFloor();
        if (topVisibleFloor > 0) {
          setProgress(threadId, thread.currentPage, topVisibleFloor);
        }
      },
      {
        root: postsEl,
        rootMargin: '0px',
        threshold: 0.1,
      }
    );

    const items = postsEl.querySelectorAll('[data-floor]');
    items.forEach((el) => observer.observe(el));

    const syncProgressFromScroll = () => {
      if (isRestoringReadPos.current || !canSyncProgressRef.current) return;
      const topVisibleFloor = getTopVisibleFloor();
      if (topVisibleFloor > 0) {
        setProgress(threadId, thread.currentPage, topVisibleFloor);
      }
    };

    postsEl.addEventListener('scroll', syncProgressFromScroll, { passive: true });
    window.requestAnimationFrame(syncProgressFromScroll);

    return () => {
      postsEl.removeEventListener('scroll', syncProgressFromScroll);
      observer.disconnect();
    };
  }, [thread.posts, thread.currentPage, threadId, setProgress]);

  const handleContentClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    if (target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      const originalUrl = img.getAttribute('data-original') || img.getAttribute('data-zoom') || img.src;
      if (originalUrl) {
        e.preventDefault();
        e.stopPropagation();
        const proxiedUrl = originalUrl.includes('localhost:9001') ? originalUrl : getProxiedImageUrl(originalUrl);
        const escapedUrl = proxiedUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const html = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{margin:0;padding:0}body{display:flex;justify-content:center;align-items:center;min-height:100vh;background:#111}img{max-width:100%;max-height:100vh;object-fit:contain}</style></head><body><img src="${escapedUrl}" alt="Image"></body></html>`;
        const blob = new Blob([html], { type: 'text/html' });
        const blobUrl = URL.createObjectURL(blob);
        window.open(blobUrl, '_blank');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return;
      }
    }

    const link = target.closest('a[data-internal-link]');
    if (link) {
      e.preventDefault();
      e.stopPropagation();
      const url = link.getAttribute('data-internal-link');
      if (url) {
        const tidMatch = url.match(/tid=(\d+)/);
        if (tidMatch) {
          const threadTitle = link.textContent || 'Thread';
          onThreadClick({
            id: tidMatch[1],
            title: threadTitle,
            url: url,
          } as Thread);
        }
      }
    }
  }, [onThreadClick]);

  const handleLoadNextPage = useCallback(() => {
    if (thread.currentPage < thread.totalPages) {
      onPageChange(thread.currentPage + 1);
    }
  }, [thread.currentPage, thread.totalPages, onPageChange]);

  const speech = useSpeech(
    thread.posts,
    thread.currentPage,
    thread.totalPages,
    handleLoadNextPage,
    displayConfig.showClientSignature
  );

  useEffect(() => {
    if (!isAndroidApp) return;

    reportSpeechDebug('D', 'ThreadView.tsx:speech-state', 'Thread speech state changed', {
      threadId,
      currentPage: thread.currentPage,
      speechState: speech.state,
      currentPostIndex: speech.currentPostIndex,
      waitingNextPage: speech.waitingNextPage,
    });
  }, [isAndroidApp, threadId, thread.currentPage, speech.state, speech.currentPostIndex, speech.waitingNextPage]);

  useEffect(() => {
    if (!isAndroidApp) return;

    const shouldKeepAwake = speech.state === 'playing';
    void setScreenAwakeEnabled(shouldKeepAwake)
      .then((applied) => {
        if (!applied) return;
        reportSpeechDebug('D', 'ThreadView.tsx:screen-awake', 'Screen awake state updated for speech', {
          threadId,
          currentPage: thread.currentPage,
          speechState: speech.state,
          keepAwake: shouldKeepAwake,
        });
      })
      .catch((error) => {
        reportSpeechDebug('E', 'ThreadView.tsx:screen-awake', 'Failed to update screen awake state', {
          threadId,
          currentPage: thread.currentPage,
          speechState: speech.state,
          keepAwake: shouldKeepAwake,
          error: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      void setScreenAwakeEnabled(false).catch(() => {});
    };
  }, [isAndroidApp, threadId, thread.currentPage, speech.state]);

  useEffect(() => {
    if (!isAndroidApp) return;

    let active = true;
    let handlePromise: Promise<{ remove: () => Promise<void> }> | null = null;

    handlePromise = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      reportSpeechDebug('D', 'ThreadView.tsx:appStateChange', 'App state changed during thread view', {
        threadId,
        currentPage: thread.currentPage,
        isActive,
        speechState: speech.state,
        currentPostIndex: speech.currentPostIndex,
        waitingNextPage: speech.waitingNextPage,
      });
    });

    return () => {
      active = false;
      void handlePromise?.then((handle) => {
        if (!active) {
          return handle.remove();
        }
        return undefined;
      });
    };
  }, [isAndroidApp, threadId, thread.currentPage, speech.state, speech.currentPostIndex, speech.waitingNextPage]);

  const [contextMenu, setContextMenu] = useState<{
    postId: string;
    postIndex: number;
    x: number;
    y: number;
  } | null>(null);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [showReplySmilies, setShowReplySmilies] = useState(false);
  const [replySmilieCategories, setReplySmilieCategories] = useState<ForumSmilieCategory[]>([]);
  const [replySmilieCategoryId, setReplySmilieCategoryId] = useState('');
  const [replySmilieLoading, setReplySmilieLoading] = useState(false);

  const openThreadReply = useCallback(() => {
    setReplyTarget({ type: 'thread' });
    setReplyText('');
    setReplyError('');
    setShowReplySmilies(false);
  }, []);

  const openPostReply = useCallback((postIndex: number) => {
    const post = thread.posts[postIndex];
    if (!post) return;
    setReplyTarget({ type: 'post', post });
    setReplyText('');
    setReplyError('');
    setShowReplySmilies(false);
    setContextMenu(null);
  }, [thread.posts]);

  const closeReplyDialog = useCallback(() => {
    if (replySubmitting) return;
    setReplyTarget(null);
    setReplyText('');
    setReplyError('');
    setShowReplySmilies(false);
  }, [replySubmitting]);

  const insertReplySmilie = useCallback((code: string) => {
    const textarea = replyTextareaRef.current;
    const start = textarea?.selectionStart ?? replyText.length;
    const end = textarea?.selectionEnd ?? replyText.length;
    const nextText = `${replyText.slice(0, start)}${code}${replyText.slice(end)}`;
    const nextCaret = start + code.length;

    setReplyText(nextText);
    window.requestAnimationFrame(() => {
      replyTextareaRef.current?.focus();
      replyTextareaRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }, [replyText]);

  useEffect(() => {
    if (!showReplySmilies || replySmilieCategories.length > 0 || replySmilieLoading) return;

    let cancelled = false;
    setReplySmilieLoading(true);
    void loadForumSmilies()
      .then((categories) => {
        if (cancelled) return;
        setReplySmilieCategories(categories);
        setReplySmilieCategoryId(categories[0]?.id || '');
      })
      .catch((error) => {
        if (cancelled) return;
        setReplyError(error instanceof Error ? error.message : '加载论坛表情失败');
      })
      .finally(() => {
        if (!cancelled) {
          setReplySmilieLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [replySmilieCategories.length, replySmilieLoading, showReplySmilies]);

  const activeReplySmilieCategory = useMemo(() => {
    return replySmilieCategories.find((category) => category.id === replySmilieCategoryId) || replySmilieCategories[0];
  }, [replySmilieCategories, replySmilieCategoryId]);

  const handleSubmitReply = useCallback(async () => {
    const trimmed = replyText.trim();
    if (!trimmed || replySubmitting) return;

    setReplySubmitting(true);
    setReplyError('');
    try {
      const result = await submitThreadReply({
        threadId,
        message: trimmed,
        quote: replyTarget?.type === 'post'
          ? {
              postId: replyTarget.post.id,
              author: replyTarget.post.author.username,
              postTime: replyTarget.post.postTime,
              text: extractReadableTextFromPostHtml(replyTarget.post.content, displayConfig.showClientSignature),
            }
          : undefined,
      });

      if (!result.success) {
        setReplyError(result.message || '回复失败，请稍后重试');
        return;
      }

      setReplyTarget(null);
      setReplyText('');
      onReplySubmitted?.();
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : '回复失败，请稍后重试');
    } finally {
      setReplySubmitting(false);
    }
  }, [displayConfig.showClientSignature, onReplySubmitted, replySubmitting, replyTarget, replyText, threadId]);

  const handleStartReadingFromPost = useCallback((postIndex: number) => {
    console.log('Start reading from post:', postIndex);
    console.log('Speech object:', speech);
    // 确保 speech 对象和 playFromIndex 方法存在
    if (speech && speech.playFromIndex) {
      console.log('Calling playFromIndex:', postIndex);
      try {
        speech.playFromIndex(postIndex);
        console.log('playFromIndex called successfully');
      } catch (error) {
        console.error('Error calling playFromIndex:', error);
      }
    } else {
      console.error('Speech object or playFromIndex method not found:', speech);
    }
    setContextMenu(null);
  }, [speech]);

  const handleActionClick = useCallback((e: React.MouseEvent, postId: string, postIndex: number) => {
    console.log('Action button clicked:', { postId, postIndex });
    
    // 计算菜单位置
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 200;
    const menuHeight = 96;
    const windowHeight = window.innerHeight;
    
    let x = rect.right - menuWidth;
    let y = rect.bottom + 5;
    
    // 确保菜单不超出屏幕右侧
    if (x < 10) {
      x = 10;
    }
    
    // 确保菜单不超出屏幕底部
    if (y + menuHeight > windowHeight) {
      y = rect.top - menuHeight - 5;
    }
    
    // 确保菜单不超出屏幕顶部
    y = Math.max(10, y);
    
    console.log('Menu position:', { x, y });
    
    // 显示上下文菜单
    setContextMenu({
      postId: postId,
      postIndex: postIndex,
      x: x,
      y: y
    });
  }, []);

  const handlePrevPressStart = useCallback(() => {
    if (thread.currentPage === 1) return;
    prevLongPressTriggered.current = false;
    prevLongPressTimer.current = setTimeout(() => {
      prevLongPressTriggered.current = true;
      onPageChange(1);
      prevLongPressTimer.current = null;
    }, 600);
  }, [thread.currentPage, onPageChange]);

  const handlePrevPressEnd = useCallback(() => {
    if (prevLongPressTimer.current) {
      clearTimeout(prevLongPressTimer.current);
      prevLongPressTimer.current = null;
    }
  }, []);

  const handleNextPressStart = useCallback(() => {
    if (thread.currentPage === thread.totalPages) return;
    nextLongPressTriggered.current = false;
    nextLongPressTimer.current = setTimeout(() => {
      nextLongPressTriggered.current = true;
      onPageChange(thread.totalPages);
      nextLongPressTimer.current = null;
    }, 600);
  }, [thread.currentPage, thread.totalPages, onPageChange]);

  const handleNextPressEnd = useCallback(() => {
    if (nextLongPressTimer.current) {
      clearTimeout(nextLongPressTimer.current);
      nextLongPressTimer.current = null;
    }
  }, []);

  const handlePrevClick = useCallback(() => {
    if (prevLongPressTriggered.current) {
      prevLongPressTriggered.current = false;
      return;
    }
    if (thread.currentPage > 1) {
      onPageChange(thread.currentPage - 1);
    }
  }, [thread.currentPage, onPageChange]);

  const handleNextClick = useCallback(() => {
    if (nextLongPressTriggered.current) {
      nextLongPressTriggered.current = false;
      return;
    }
    if (thread.currentPage < thread.totalPages) {
      onPageChange(thread.currentPage + 1);
    }
  }, [thread.currentPage, thread.totalPages, onPageChange]);

  const suppressNativeLongPressMenu = useCallback((e: React.SyntheticEvent) => {
    e.preventDefault();
  }, []);

  const canPullToNextPage = thread.currentPage < thread.totalPages;
  const nextPagePullOpacity = Math.min(nextPagePullDistance / NEXT_PAGE_PULL_THRESHOLD, 1);

  const isNearBottom = useCallback((el: HTMLDivElement) => {
    return el.scrollTop + el.clientHeight >= el.scrollHeight - NEXT_PAGE_BOTTOM_TOLERANCE;
  }, []);

  const resetNextPagePull = useCallback(() => {
    nextPagePullActiveRef.current = false;
    setNextPagePullDistance(0);
    setNextPagePullReady(false);
  }, []);

  const handlePostsTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    nextPagePullStartYRef.current = e.touches[0]?.clientY ?? 0;
    nextPagePullActiveRef.current = false;
    setNextPagePullDistance(0);
    setNextPagePullReady(false);
  }, []);

  const handlePostsTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (!canPullToNextPage || nextPageGestureLockedRef.current) return;

    const el = postsRef.current;
    if (!el) return;

    const currentY = e.touches[0]?.clientY ?? 0;
    const deltaY = currentY - nextPagePullStartYRef.current;
    const pullingUp = deltaY < -2;

    if (!nextPagePullActiveRef.current) {
      if (!pullingUp || !isNearBottom(el)) {
        if (nextPagePullDistance > 0 || nextPagePullReady) {
          resetNextPagePull();
        }
        return;
      }

      nextPagePullActiveRef.current = true;
      nextPagePullStartYRef.current = currentY;
      setNextPagePullDistance(0);
      setNextPagePullReady(false);
      return;
    }

    if (deltaY > 8) {
      resetNextPagePull();
      return;
    }

    const distance = Math.min(Math.max(-deltaY * 0.9, 0), NEXT_PAGE_PULL_MAX);
    const shouldBeReady = nextPagePullReady
      ? distance >= NEXT_PAGE_PULL_THRESHOLD - NEXT_PAGE_PULL_RELEASE_BUFFER
      : distance >= NEXT_PAGE_PULL_THRESHOLD;

    setNextPagePullDistance(distance);
    if (shouldBeReady !== nextPagePullReady) {
      setNextPagePullReady(shouldBeReady);
    }
    e.preventDefault();
  }, [canPullToNextPage, isNearBottom, nextPagePullDistance, nextPagePullReady, resetNextPagePull]);

  const handlePostsTouchEnd = useCallback(() => {
    if (nextPagePullReady && canPullToNextPage && !nextPageGestureLockedRef.current) {
      nextPageGestureLockedRef.current = true;
      resetNextPagePull();
      onPageChange(thread.currentPage + 1);
      return;
    }
    resetNextPagePull();
  }, [canPullToNextPage, nextPagePullReady, onPageChange, resetNextPagePull, thread.currentPage]);

  // 朗读时自动滚动跟随
  useEffect(() => {
    if (speech.state === 'playing' && speech.currentPostIndex >= 0) {
      const targetEl = postsRef.current?.querySelector(`[data-floor="${thread.posts[speech.currentPostIndex]?.floor}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [speech.state, speech.currentPostIndex, thread.posts]);

  // 点击空白处关闭菜单
  const handleClickOutside = useCallback((e: MouseEvent | TouchEvent) => {
    // 忽略右键点击事件，避免关闭长按菜单
    if ('button' in e && e.button !== 0) return;
    if (!contextMenu) return;

    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (contextMenuRef.current?.contains(target)) return;
    if (target.closest('[data-post-action-button="true"]')) return;

    setContextMenu(null);
  }, [contextMenu]);

  useEffect(() => {
    return () => {
      if (prevLongPressTimer.current) {
        clearTimeout(prevLongPressTimer.current);
      }
      if (nextLongPressTimer.current) {
        clearTimeout(nextLongPressTimer.current);
      }
    };
  }, []);

  // 添加全局点击事件监听器
  useEffect(() => {
    document.addEventListener('click', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    
    return () => {
      document.removeEventListener('click', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [handleClickOutside]);

  return (
    <div className="relative flex flex-col h-full overflow-hidden">
      {/* 顶部标题栏 */}
      <div className="p-3 border-b border-ide-border app-chrome-bar flex-shrink-0">
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              onClick={onBack}
              className="p-2 -ml-1 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
              title="返回列表"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <h2 className="text-lg font-bold text-ide-text-primary flex-1">{thread.title}</h2>
          {onToggleFavorite && (
            <button
              onClick={onToggleFavorite}
              className={`p-2 hover:bg-ide-border rounded transition-colors active:bg-ide-border ${isFavorite ? 'text-ide-accent' : 'text-ide-text'}`}
              title={isFavorite ? '取消收藏' : '收藏'}
            >
              <Star size={20} style={{ fill: isFavorite ? 'currentColor' : 'none' }} />
            </button>
          )}
        </div>
      </div>

      <div
        ref={postsRef}
        className="flex-1 overflow-y-auto"
        onTouchStart={handlePostsTouchStart}
        onTouchMove={handlePostsTouchMove}
        onTouchEnd={handlePostsTouchEnd}
        onTouchCancel={handlePostsTouchEnd}
        style={{ overscrollBehaviorY: 'contain' }}
      >
        {thread.posts.map((post, idx) => (
          <PostItem
            key={post.id}
            post={post}
            showClientSignature={displayConfig.showClientSignature}
            onContentClick={handleContentClick}
            onActionClick={handleActionClick}
            onReplyClick={() => openPostReply(idx)}
            postIndex={idx}
            isSpeaking={speech.state === 'playing' && speech.currentPostIndex === idx}
          />
        ))}
        
        {/* 长按菜单 */}
        {contextMenu && (
          <div 
            className="fixed z-50 bg-ide-bg border border-ide-border rounded shadow-lg p-2"
            ref={contextMenuRef}
            style={{ 
              left: `${contextMenu.x}px`,
              top: `${contextMenu.y}px`,
              // 确保菜单不会超出屏幕范围
              maxWidth: '200px',
              // 确保菜单显示在最上层
              zIndex: 99999,
              // 确保菜单背景不透明
              backgroundColor: '#1e1e1e',
              // 确保菜单项可见
              color: '#ffffff',
              // 添加边框，确保菜单可见
              border: '1px solid #3e3e3e',
              // 添加阴影，增强视觉效果
              boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
              // 防止文本选择
              userSelect: 'none',
              WebkitUserSelect: 'none',
              MozUserSelect: 'none',
              msUserSelect: 'none',
              // 确保菜单可以接收点击事件
              pointerEvents: 'auto',
              // 确保菜单不会被其他元素遮挡
              position: 'fixed',
              // 确保菜单不透明
              opacity: 1,
              // 确保菜单有足够的尺寸
              minWidth: '150px',
              padding: '8px 0'
            }}
          >
            <div
              className="px-4 py-2 hover:bg-ide-border rounded transition-colors text-ide-text w-full text-left cursor-pointer"
              style={{
                color: '#ffffff',
                backgroundColor: 'transparent',
                border: 'none',
                textAlign: 'left',
                cursor: 'pointer',
                padding: '8px 16px',
                borderRadius: '4px',
                margin: '0 8px',
                transition: 'background-color 0.2s ease'
              }}
              onClick={(e) => {
                e.stopPropagation();
                openPostReply(contextMenu.postIndex);
              }}
            >
              回复此楼
            </div>
            <div 
              className="px-4 py-2 hover:bg-ide-border rounded transition-colors text-ide-text w-full text-left cursor-pointer"
              style={{ 
                color: '#ffffff',
                backgroundColor: 'transparent',
                border: 'none',
                textAlign: 'left',
                cursor: 'pointer',
                padding: '8px 16px',
                borderRadius: '4px',
                margin: '0 8px',
                transition: 'background-color 0.2s ease'
              }}
              onClick={(e) => {
                e.stopPropagation();
                console.log('Menu item clicked, postIndex:', contextMenu.postIndex);
                handleStartReadingFromPost(contextMenu.postIndex);
              }}
            >
              从此楼开始阅读
            </div>
          </div>
        )}
        {canPullToNextPage && (
          <div
            className="sticky bottom-0 z-10 flex items-center justify-center overflow-hidden border-t border-ide-border app-chrome-bar text-xs text-gray-500"
            style={{
              height: nextPagePullDistance > 0 ? Math.min(nextPagePullDistance, 36) : 0,
              opacity: nextPagePullOpacity,
              transition: 'height 180ms ease, opacity 180ms ease',
            }}
          >
            <span>{nextPagePullReady ? '释放进入下一页' : '继续上滑进入下一页'}</span>
          </div>
        )}
      </div>

      <div className={`thread-bottom-bar flex-shrink-0 border-t border-ide-border ${threadBottomBarUi.bar.heightClass} ${threadBottomBarUi.bar.paddingXClass} ${threadBottomBarUi.bar.paddingTopClass || ''}`}>
        <div className="flex items-center relative">
          {/* 左侧：翻页控件 */}
          <div className={`flex items-center gap-2 ${threadBottomBarUi.paginationButtonLeftMargin} z-10`}>
            <button
              onClick={handlePrevClick}
              disabled={thread.currentPage === 1}
              onTouchStart={handlePrevPressStart}
              onTouchEnd={handlePrevPressEnd}
              onTouchCancel={handlePrevPressEnd}
              onMouseDown={handlePrevPressStart}
              onMouseUp={handlePrevPressEnd}
              onMouseLeave={handlePrevPressEnd}
              onContextMenu={suppressNativeLongPressMenu}
              className={`${threadBottomBarUi.paginationButton.minWidthClass} ${threadBottomBarUi.paginationButton.heightClass} ${threadBottomBarUi.paginationButton.paddingXClass} ${threadBottomBarUi.paginationButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text disabled:opacity-50 disabled:cursor-not-allowed select-none touch-none focus:outline-none focus:bg-transparent active:bg-transparent`}
              title={thread.currentPage > 1 ? '上一页（长按跳到首页）' : '已是首页'}
              style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none', backgroundColor: 'transparent', WebkitAppearance: 'none', appearance: 'none' }}
            >
              &lt;
            </button>
            <button
              onClick={handleNextClick}
              disabled={thread.currentPage === thread.totalPages}
              onTouchStart={handleNextPressStart}
              onTouchEnd={handleNextPressEnd}
              onTouchCancel={handleNextPressEnd}
              onMouseDown={handleNextPressStart}
              onMouseUp={handleNextPressEnd}
              onMouseLeave={handleNextPressEnd}
              onContextMenu={suppressNativeLongPressMenu}
              className={`${threadBottomBarUi.paginationButton.minWidthClass} ${threadBottomBarUi.paginationButton.heightClass} ${threadBottomBarUi.paginationButton.paddingXClass} ${threadBottomBarUi.paginationButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text disabled:opacity-50 disabled:cursor-not-allowed select-none touch-none focus:outline-none focus:bg-transparent active:bg-transparent`}
              title={thread.currentPage < thread.totalPages ? '下一页（长按跳到最后一页）' : '已是最后一页'}
              style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none', backgroundColor: 'transparent', WebkitAppearance: 'none', appearance: 'none' }}
            >
              &gt;
            </button>
          </div>
          
          {/* 中间：页码信息 */}
          <div className={`absolute inset-0 flex items-center justify-center ${threadBottomBarUi.pageInfoTextSizeClass} ${threadBottomBarUi.pageInfoTextColorClass}`}>
            {thread.currentPage}/{thread.totalPages}
          </div>
          
          {/* 右侧：朗读控件 */}
          <div className="ml-auto flex items-center gap-1 z-10">
            <button
              onClick={openThreadReply}
              className={`${threadBottomBarUi.speechButton.minWidthClass} ${threadBottomBarUi.speechButton.heightClass} ${threadBottomBarUi.speechButton.paddingXClass} ${threadBottomBarUi.speechButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border`}
              title="回复楼主"
            >
              <MessageSquare size={18} />
            </button>
            {speech.state === 'idle' && (
              <button
                onClick={speech.play}
                className={`${threadBottomBarUi.speechButton.minWidthClass} ${threadBottomBarUi.speechButton.heightClass} ${threadBottomBarUi.speechButton.paddingXClass} ${threadBottomBarUi.speechButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border`}
                title="朗读帖子"
              >
                <Volume2 size={18} />
              </button>
            )}
            {speech.state === 'playing' && (
              <>
                <button
                  onClick={speech.pause}
                  className={`${threadBottomBarUi.speechButton.minWidthClass} ${threadBottomBarUi.speechButton.heightClass} ${threadBottomBarUi.speechButton.paddingXClass} ${threadBottomBarUi.speechButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border`}
                  title="暂停"
                >
                  <Pause size={18} />
                </button>
                <button
                  onClick={speech.stop}
                  className={`${threadBottomBarUi.speechButton.minWidthClass} ${threadBottomBarUi.speechButton.heightClass} ${threadBottomBarUi.speechButton.paddingXClass} ${threadBottomBarUi.speechButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border`}
                  title="停止"
                >
                  <Square size={18} />
                </button>
              </>
            )}
            {speech.state === 'paused' && (
              <>
                <button
                  onClick={speech.resume}
                  className={`${threadBottomBarUi.speechButton.minWidthClass} ${threadBottomBarUi.speechButton.heightClass} ${threadBottomBarUi.speechButton.paddingXClass} ${threadBottomBarUi.speechButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-accent active:bg-ide-border`}
                  title="继续"
                >
                  <Volume2 size={18} />
                </button>
                <button
                  onClick={speech.stop}
                  className={`${threadBottomBarUi.speechButton.minWidthClass} ${threadBottomBarUi.speechButton.heightClass} ${threadBottomBarUi.speechButton.paddingXClass} ${threadBottomBarUi.speechButton.paddingTopClass || ''} hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border`}
                  title="停止"
                >
                  <Square size={18} />
                </button>
              </>
            )}
          </div>
        </div>
        {speech.ttsHelpMessage && (
          <div className="mt-2 flex items-center gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <span className="flex-1">{speech.ttsHelpMessage}</span>
            <button
              onClick={speech.openTtsInstall}
              className="rounded bg-amber-500/20 px-2 py-1 text-amber-100 hover:bg-amber-500/30"
            >
              去启用
            </button>
            <button
              onClick={speech.dismissTtsHelp}
              className="rounded px-2 py-1 text-amber-100/80 hover:bg-white/10"
            >
              关闭
            </button>
          </div>
        )}
      </div>
      {replyTarget && (
        <div className="reply-overlay absolute inset-0 z-[100000] flex items-end justify-center bg-black/45">
          <div className="reply-dialog bg-ide-bg border border-ide-border rounded-lg p-5 relative shadow-xl">
            <button
              onClick={closeReplyDialog}
              disabled={replySubmitting}
              className="absolute right-3 top-3 p-2 rounded hover:bg-ide-border text-ide-text disabled:opacity-50"
              title="关闭"
            >
              <X size={18} />
            </button>
            <div className="pr-10">
              <h3 className="text-xl font-bold text-ide-text-primary">
                {replyTarget.type === 'post' ? '回复此楼' : '回复楼主'}
              </h3>
              <p className="mt-1 text-sm text-gray-500 truncate">
                {replyTarget.type === 'post'
                  ? `#${replyTarget.post.floor} ${replyTarget.post.author.username}`
                  : thread.title}
              </p>
            </div>
            <textarea
              ref={replyTextareaRef}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              className="login-dialog-input mt-4 w-full min-h-[132px] resize-none rounded border border-ide-border px-3 py-2 text-ide-text-primary focus:outline-none focus:border-ide-accent"
              placeholder="写点什么..."
              disabled={replySubmitting}
              autoFocus
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowReplySmilies((show) => !show)}
                disabled={replySubmitting}
                className={`reply-tool-button ${showReplySmilies ? 'reply-tool-button--active' : ''}`}
                title="插入表情"
              >
                <Smile size={18} />
                <span>表情</span>
              </button>
              <span className="text-xs text-gray-500">{replyText.length}</span>
            </div>
            {showReplySmilies && (
              <div className="reply-smilie-panel">
                {replySmilieLoading && (
                  <div className="reply-smilie-empty">加载论坛表情中...</div>
                )}
                {!replySmilieLoading && activeReplySmilieCategory && (
                  <>
                    <div className="reply-smilie-tabs">
                      {replySmilieCategories.map((category) => (
                        <button
                          key={category.id}
                          type="button"
                          onClick={() => setReplySmilieCategoryId(category.id)}
                          className={`reply-smilie-tab ${activeReplySmilieCategory.id === category.id ? 'reply-smilie-tab--active' : ''}`}
                        >
                          {category.name}
                        </button>
                      ))}
                    </div>
                    <div className="reply-smilie-grid">
                      {activeReplySmilieCategory.smilies.map((smilie) => (
                        <button
                          key={smilie.id}
                          type="button"
                          onClick={() => insertReplySmilie(smilie.code)}
                          className="reply-smilie-button"
                          title={smilie.code}
                        >
                          <img src={smilie.src} alt={smilie.code} width={smilie.width} height={smilie.height} />
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {!replySmilieLoading && !activeReplySmilieCategory && (
                  <div className="reply-smilie-empty">没有加载到论坛表情</div>
                )}
              </div>
            )}
            {replyError && (
              <div className="mt-3 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                {replyError}
              </div>
            )}
            <button
              onClick={handleSubmitReply}
              disabled={replySubmitting || !replyText.trim()}
              className="mt-4 w-full btn-primary disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Send size={18} />
              {replySubmitting ? '发送中...' : '发送回复'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface PostItemProps {
  post: Post;
  showClientSignature: boolean;
  onContentClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  onActionClick: (e: React.MouseEvent, postId: string, postIndex: number) => void;
  onReplyClick: () => void;
  postIndex: number;
  isSpeaking?: boolean;
}

const PostContent = memo(function PostContent({
  html,
  onContentClick,
}: {
  html: string;
  onContentClick: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className="post-content text-ide-text leading-relaxed"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={onContentClick}
      onLoadCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'IMG') return;
      }}
      onErrorCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'IMG') return;
        const img = target as HTMLImageElement;
        const originalUrl = img.getAttribute('data-original') || img.src;

        if (!originalUrl.includes('img.stage1st.com') && !originalUrl.includes('avatar.stage1st.com')) return;
        if (img.dataset.nativeRetry === '1') return;

        img.dataset.nativeRetry = '1';
        void (async () => {
          try {
            const dataUrl = await fetchNativeImageDataUrl(originalUrl);
            img.src = dataUrl;
          } catch {
            // Keep the broken image hidden if native fallback loading also fails.
          }
        })();
      }}
    />
  );
});

const PostItem = memo(function PostItem({ post, showClientSignature, onContentClick, onActionClick, onReplyClick, postIndex, isSpeaking }: PostItemProps) {
  const processContent = useCallback((content: string): string => {
    let processed = stripClientSignatureHtml(content, showClientSignature);

    processed = processed.replace(
      /<img([^>]*?)>/gi,
      (_match, attrs) => {
        const fileMatch = attrs.match(/file\s*=\s*["']([^"']+)["']/i);
        const srcMatch = attrs.match(/src\s*=\s*["']([^"']+)["']/i);
        const zoomMatch = attrs.match(/zoomfile\s*=\s*["']([^"']+)["']/i);

        const fileUrl = fileMatch ? fileMatch[1] : '';
        const srcUrl = srcMatch ? srcMatch[1] : '';
        const zoomUrl = zoomMatch ? zoomMatch[1] : '';

        let imageUrl = fileUrl || srcUrl;

        if (!imageUrl || imageUrl.includes('static.stage1st.com/image/common/none.gif')) {
          imageUrl = zoomUrl || fileUrl;
        }

        if (!imageUrl || imageUrl.includes('static.stage1st.com/image/common/none.gif')) {
          return `<img${attrs}>`;
        }

        const fullUrl = getFullImageUrl(imageUrl);
        const proxiedSrc = getProxiedImageUrl(fullUrl);
        const fullZoomUrl = zoomUrl ? getFullImageUrl(zoomUrl) : '';
        const isInlineEmoji =
          /smilieid\s*=/.test(attrs) ||
          /class\s*=\s*["'][^"']*\bvm\b/i.test(attrs) ||
          fullUrl.includes('/image/smiley/') ||
          fullUrl.includes('/smiley/');

        const cleanAttrs = attrs
          .replace(/file\s*=\s*["'][^"']*["']/gi, '')
          .replace(/zoomfile\s*=\s*["'][^"']*["']/gi, '')
          .replace(/src\s*=\s*["'][^"']*["']/gi, '');

        const zoomAttr = fullZoomUrl ? ` data-zoom="${fullZoomUrl}"` : '';
        const imageClass = isInlineEmoji ? 'post-emoji' : 'post-image';
        const imageStyle = isInlineEmoji
          ? 'cursor:default;max-width:none;'
          : 'cursor:pointer;max-width:100%;';

        return `<img${cleanAttrs} class="${imageClass}" src="${proxiedSrc}" data-original="${fullUrl}"${zoomAttr} style="${imageStyle}">`;
      }
    );

    processed = processed.replace(
      /url\(([^)]+)\)/g,
      (_match, url) => {
        const cleanUrl = url.trim().replace(/["']/g, '');
        const fullUrl = getFullImageUrl(cleanUrl);
        return `url(${rewriteImageUrl(fullUrl)})`;
      }
    );

    processed = processed.replace(
      /href\s*=\s*["']([^"']*tid=\d+[^"']*)["']/g,
      (match, url) => {
        return `data-internal-link="${url}" ${match}`;
      }
    );

    return processed;
  }, [showClientSignature]);

  const processedContent = useMemo(() => {
    const result = processContent(post.content);
    if (post.content && post.content.trim().length > 0 && (!result || result.trim().length === 0)) {
      console.warn(`[PostItem] Content stripped for post ${post.id} floor=${post.floor}:`, JSON.stringify(post.content.substring(0, 100)));
    }
    return result;
  }, [processContent, post.content, post.id, post.floor]);

  return (
    <div
      className={`post ${isSpeaking ? 'bg-ide-tab-active ring-1 ring-ide-accent/30' : ''}`}
      id={`post-${post.id}`}
      data-floor={Number.isFinite(post.floor) && post.floor > 0 ? post.floor : postIndex + 1}
    >
      <div className="flex items-center gap-2 mb-2">
        {post.author.avatar ? (
          <img
            src={getProxiedImageUrl(post.author.avatar)}
            alt={post.author.username}
            className="w-7 h-7 rounded flex-shrink-0"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <div className="w-7 h-7 rounded bg-ide-tab flex items-center justify-center flex-shrink-0">
            <User size={14} className="text-gray-500" />
          </div>
        )}
        <span className="font-medium text-sm text-ide-text-primary truncate">
          {post.author.username}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {Number.isFinite(post.floor) ? (
            <span className="text-xs text-gray-500 flex-shrink-0">
              #{post.floor}
            </span>
          ) : (
            <span className="text-xs text-ide-accent flex-shrink-0">
              楼主
            </span>
          )}
          <span className="text-xs text-gray-500 flex-shrink-0">{post.postTime}</span>
          <button
            className="hidden"
            onClick={(e) => {
              e.stopPropagation();
              onReplyClick();
            }}
            title="回复此楼"
          >
            <MessageSquare size={15} />
          </button>
          {/* 操作入口按钮 */}
          <button 
            className="flex items-center justify-center w-6 h-6 rounded hover:bg-ide-border transition-colors text-gray-500 text-xs"
            onClick={(e) => {
              e.stopPropagation();
              onActionClick(e, post.id, postIndex);
            }}
            data-post-action-button="true"
            style={{
              color: 'inherit',
              backgroundColor: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <span style={{ fontSize: '10px', lineHeight: '1' }}>•••</span>
          </button>
        </div>
      </div>
      <PostContent html={processedContent} onContentClick={onContentClick} />
    </div>
  );
});
