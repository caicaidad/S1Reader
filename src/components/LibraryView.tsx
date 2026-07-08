import { useMemo, useState } from 'react';
import { ArrowLeft, Clock3, Search, Star, X } from 'lucide-react';
import type { Thread } from '../types';
import type { ThreadListDisplayConfig } from '../hooks/useThreadListDisplay';
import {
  threadRecordToThread,
  type StoredThreadRecord,
} from '../services/threadLibrary';
import { formatNumber } from '../utils/format';

interface LibraryViewProps {
  onClose: () => void;
  onThreadClick: (thread: Thread) => void;
  displayConfig: ThreadListDisplayConfig;
  historyRecords: StoredThreadRecord[];
  favoriteRecords: StoredThreadRecord[];
}

type LibraryMode = 'history' | 'favorites';

function formatRecordDate(timestamp?: number): string {
  if (!timestamp) return '未记录日期';

  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function getRecordTime(record: StoredThreadRecord, mode: LibraryMode): number {
  return mode === 'history' ? record.viewedAt ?? 0 : record.favoritedAt ?? 0;
}

function groupRecords(records: StoredThreadRecord[], mode: LibraryMode) {
  const groups: Array<{ date: string; records: StoredThreadRecord[] }> = [];

  for (const record of records) {
    const date = formatRecordDate(getRecordTime(record, mode));
    const current = groups[groups.length - 1];
    if (current?.date === date) {
      current.records.push(record);
    } else {
      groups.push({ date, records: [record] });
    }
  }

  return groups;
}

export function LibraryView({ onClose, onThreadClick, displayConfig, historyRecords, favoriteRecords }: LibraryViewProps) {
  const [mode, setMode] = useState<LibraryMode>('history');
  const [keyword, setKeyword] = useState('');

  const records = useMemo(() => {
    const source = mode === 'history' ? historyRecords : favoriteRecords;
    const trimmedKeyword = keyword.trim().toLowerCase();

    const filtered = trimmedKeyword
      ? source.filter((record) => (
        record.title.toLowerCase().includes(trimmedKeyword) ||
        record.author?.toLowerCase().includes(trimmedKeyword) ||
        record.lastPostAuthor?.toLowerCase().includes(trimmedKeyword)
      ))
      : source;

    return filtered.sort((a, b) => getRecordTime(b, mode) - getRecordTime(a, mode));
  }, [favoriteRecords, historyRecords, keyword, mode]);

  const groupedRecords = useMemo(() => groupRecords(records, mode), [records, mode]);
  const { showMeta, titleSize } = displayConfig;
  const titleClassName = titleSize === 'small'
    ? 'text-sm leading-snug'
    : titleSize === 'large'
      ? 'text-lg leading-snug'
      : 'text-base leading-snug';

  const handleRecordClick = (record: StoredThreadRecord) => {
    onThreadClick(threadRecordToThread(record));
  };

  const emptyText = mode === 'history' ? '还没有浏览记录' : '还没有收藏帖子';

  return (
    <div className="flex flex-col h-full bg-ide-bg">
      <div className="library-view__header border-b border-ide-border bg-ide-tab">
        <div className="library-view__top-row relative flex items-center justify-center px-3">
          <button
            onClick={onClose}
            className="absolute left-2 p-2 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
            title="返回"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="inline-flex rounded-xl bg-ide-border/70 p-0.5">
            <button
              className={`px-8 py-1.5 rounded-lg text-base transition-colors focus:outline-none ${mode === 'history' ? 'bg-ide-bg text-ide-text-primary shadow-sm' : 'text-ide-text'}`}
              onClick={() => setMode('history')}
            >
              历史
            </button>
            <button
              className={`px-8 py-1.5 rounded-lg text-base transition-colors focus:outline-none ${mode === 'favorites' ? 'bg-ide-bg text-ide-text-primary shadow-sm' : 'text-ide-text'}`}
              onClick={() => setMode('favorites')}
            >
              收藏
            </button>
          </div>
        </div>

        <div className="px-3 pb-3">
          <div className="relative">
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索本地记录"
              className="w-full h-11 rounded-xl bg-ide-bg border border-ide-border pl-10 pr-9 text-base text-ide-text-primary focus:outline-none focus:border-ide-accent"
            />
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-ide-text"
                title="清空"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {groupedRecords.length === 0 ? (
          <div className="flex h-36 items-center justify-center text-sm text-gray-500">
            {emptyText}
          </div>
        ) : (
          groupedRecords.map((group) => (
            <div key={group.date}>
              <div className="px-3 py-2 text-sm text-gray-500 bg-ide-tab/60 border-b border-ide-border">
                {group.date}
              </div>
              <div className="divide-y divide-ide-border">
                {group.records.map((record) => (
                  <button
                    key={record.id}
                    onClick={() => handleRecordClick(record)}
                    className="thread-item w-full px-2.5 py-3 text-left border-b border-ide-border"
                  >
                    <div className="flex gap-3">
                      <div className="mt-0.5 flex h-7 min-w-14 items-center justify-center rounded border border-ide-accent/60 text-sm text-ide-accent">
                        {formatNumber(record.replies ?? 0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className={`font-medium text-ide-text-primary ${titleClassName}`}>
                          {record.title}
                        </div>
                        {showMeta && (
                          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-gray-500">
                            <span className="truncate">{record.author || '未知作者'}</span>
                            <span className="flex items-center gap-1 whitespace-nowrap">
                              {mode === 'history' ? <Clock3 size={12} /> : <Star size={12} />}
                              {record.lastPostTime || record.lastPostAuthor || ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
