import { useState, useRef, useCallback } from 'react';
import type { Thread } from '../types';
import { searchThreads } from '../services/api';
import { Loader2, Search, X, ArrowLeft } from 'lucide-react';
import { formatNumber } from '../utils/format';
import type { ThreadListDisplayConfig } from '../hooks/useThreadListDisplay';
import { addThreadHistory } from '../services/threadLibrary';

interface SearchViewProps {
  onClose: () => void;
  onThreadClick: (thread: Thread) => void;
  displayConfig: ThreadListDisplayConfig;
}

export function SearchView({ onClose, onThreadClick, displayConfig }: SearchViewProps) {
  const [keyword, setKeyword] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const doSearch = useCallback(async (kw: string, page: number = 1) => {
    if (!kw.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const result = await searchThreads(kw.trim(), page);
      setThreads(result.threads);
      setTotalPages(result.totalPages);
      setCurrentPage(page);
      setSearchKeyword(kw.trim());
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '搜索失败');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSearch(keyword, 1);
  };

  const handlePageChange = (page: number) => {
    doSearch(searchKeyword, page);
  };

  const handleThreadClick = (thread: Thread) => {
    addThreadHistory(thread);
    onThreadClick(thread);
  };

  const { showMeta, titleSize } = displayConfig;
  const titleClassName = titleSize === 'small'
    ? 'text-sm'
    : titleSize === 'large'
      ? 'text-lg'
      : 'text-base';

  const renderHighlightedTitle = (title: string) => {
    const trimmedKeyword = searchKeyword.trim();
    if (!trimmedKeyword) return title;

    const escapedKeyword = trimmedKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = title.split(new RegExp(`(${escapedKeyword})`, 'gi'));

    return parts.map((part, index) => (
      part.toLowerCase() === trimmedKeyword.toLowerCase() ? (
        <mark key={`${part}-${index}`} className="bg-ide-accent/20 text-ide-accent px-0.5 rounded">
          {part}
        </mark>
      ) : (
        <span key={`${part}-${index}`}>{part}</span>
      )
    ));
  };

  return (
    <div className="flex flex-col h-full bg-ide-bg">
      <div className="p-3 border-b border-ide-border app-chrome-bar flex items-center gap-2">
        <button
          onClick={onClose}
          className="p-2 -ml-1 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
          title="返回"
        >
          <ArrowLeft size={20} />
        </button>
        <form onSubmit={handleSubmit} className="flex-1 flex items-center gap-2">
          <div className="flex-1 relative">
            <input
              ref={inputRef}
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索主题..."
              className="w-full px-3 py-1.5 pl-8 bg-ide-bg border border-ide-border rounded text-sm text-ide-text-primary focus:outline-none focus:border-ide-accent"
            />
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
            {keyword && (
              <button
                type="button"
                onClick={() => { setKeyword(''); inputRef.current?.focus(); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-ide-text"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !keyword.trim()}
            className="px-3 py-1.5 text-sm bg-ide-accent text-white rounded hover:bg-ide-accent/90 disabled:opacity-50 transition-colors"
          >
            搜索
          </button>
        </form>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="animate-spin mr-2" />
            <span>搜索中...</span>
          </div>
        )}

        {error && (
          <div className="p-4 text-red-500 text-center">
            <p>{error}</p>
          </div>
        )}

        {!loading && !error && searched && threads.length === 0 && (
          <div className="p-4 text-center text-gray-500">
            未找到相关主题
          </div>
        )}

        {!loading && !error && threads.length > 0 && (
          <div>
            <div className="divide-y divide-ide-border">
              {threads.map((thread) => (
                <div
                  key={thread.id}
                  className="thread-item py-4"
                  onClick={() => handleThreadClick(thread)}
                >
                  <div>
                    <div className={`font-medium text-ide-text-primary ${titleClassName}`}>
                      {thread.isSticky && (
                        <span className="inline-block px-1.5 py-0.5 mr-1 text-xs bg-ide-accent/20 text-ide-accent rounded">
                          置顶
                        </span>
                      )}
                      {thread.isClosed && (
                        <span className="inline-block px-1.5 py-0.5 mr-1 text-xs bg-gray-500/20 rounded">
                          关闭
                        </span>
                      )}
                      {renderHighlightedTitle(thread.title)}
                    </div>
                    {showMeta ? (
                      <div className="flex items-center justify-between text-xs text-gray-500 mt-1.5">
                        <span>{thread.author}</span>
                        <span className="ml-2 whitespace-nowrap">
                          <span className="font-medium">{formatNumber(thread.replies)}</span> 回复
                          {thread.lastPostAuthor && <span className="ml-1.5">{thread.lastPostAuthor}</span>}
                          {thread.lastPostTime && <span className="ml-1.5">{thread.lastPostTime}</span>}
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-gray-500 mt-1">
                        <span className="font-medium">{formatNumber(thread.replies)}</span> 回复
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 py-3 border-t border-ide-border">
                <button
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage <= 1 || loading}
                  className="px-3 py-1.5 text-sm bg-ide-tab border border-ide-border rounded hover:bg-ide-border disabled:opacity-50 transition-colors text-ide-text"
                >
                  上一页
                </button>
                <span className="text-sm text-gray-500">
                  {currentPage} / {totalPages}
                </span>
                <button
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage >= totalPages || loading}
                  className="px-3 py-1.5 text-sm bg-ide-tab border border-ide-border rounded hover:bg-ide-border disabled:opacity-50 transition-colors text-ide-text"
                >
                  下一页
                </button>
              </div>
            )}
          </div>
        )}

        {!searched && !loading && (
          <div className="flex items-center justify-center h-32 text-gray-500 text-sm">
            输入关键词搜索论坛主题
          </div>
        )}
      </div>
    </div>
  );
}
