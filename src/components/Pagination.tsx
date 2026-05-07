import { useRef, useCallback } from 'react';
import {
  alignItemsClass,
  justifyContentClass,
  paginationUi,
  selfAlignClass,
  textAlignClass,
} from '../config/navigationUi';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function Pagination({ currentPage, totalPages, onPageChange }: PaginationProps) {
  const { bar, button } = paginationUi;
  const prevLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevLongPressTriggered = useRef(false);
  const nextLongPressTriggered = useRef(false);

  const handlePrevPressStart = useCallback(() => {
    prevLongPressTriggered.current = false;
    prevLongPressTimer.current = setTimeout(() => {
      prevLongPressTriggered.current = true;
      onPageChange(1);
      prevLongPressTimer.current = null;
    }, 600);
  }, [onPageChange]);

  const handlePrevPressEnd = useCallback(() => {
    if (prevLongPressTimer.current) {
      clearTimeout(prevLongPressTimer.current);
      prevLongPressTimer.current = null;
    }
  }, []);

  const handleNextPressStart = useCallback(() => {
    nextLongPressTriggered.current = false;
    nextLongPressTimer.current = setTimeout(() => {
      nextLongPressTriggered.current = true;
      onPageChange(totalPages);
      nextLongPressTimer.current = null;
    }, 600);
  }, [totalPages, onPageChange]);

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
    onPageChange(currentPage - 1);
  }, [currentPage, onPageChange]);

  const handleNextClick = useCallback(() => {
    if (nextLongPressTriggered.current) {
      nextLongPressTriggered.current = false;
      return;
    }
    if (currentPage < totalPages) {
      onPageChange(currentPage + 1);
    }
  }, [currentPage, totalPages, onPageChange]);

  const suppressNativeLongPressMenu = useCallback((e: React.SyntheticEvent) => {
    e.preventDefault();
  }, []);

  return (
    <div className={`flex justify-center border-t border-ide-border bg-ide-tab ${bar.heightClass} ${bar.paddingXClass} ${bar.paddingTopClass || ''} ${bar.gapClass} ${alignItemsClass(bar.contentAlign)}`}>
      <button
        className={`${button.minWidthClass} ${button.heightClass} ${button.paddingXClass} ${button.paddingTopClass || ''} rounded border border-ide-border ${button.textSizeClass} ${button.textLeadingClass} select-none touch-none flex ${alignItemsClass(button.textVerticalAlign)} ${justifyContentClass(button.textHorizontalAlign)} ${textAlignClass(button.textHorizontalAlign)} ${selfAlignClass(button.selfAlign)} ${
          currentPage === 1 ? 'opacity-50 cursor-not-allowed' : 'hover:bg-ide-border active:bg-ide-border'
        }`}
        disabled={currentPage === 1}
        onClick={handlePrevClick}
        onTouchStart={handlePrevPressStart}
        onTouchEnd={handlePrevPressEnd}
        onTouchCancel={handlePrevPressEnd}
        onMouseDown={handlePrevPressStart}
        onMouseUp={handlePrevPressEnd}
        onMouseLeave={handlePrevPressEnd}
        onContextMenu={suppressNativeLongPressMenu}
        title={currentPage > 1 ? '上一页（长按跳到首页）' : '已是首页'}
        style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
      >
        {'<'}
      </button>

      <div className={`${paginationUi.pageInfoMinWidthClass} ${paginationUi.pageInfoHeightClass} ${paginationUi.pageInfoPaddingXClass} rounded border border-ide-border ${paginationUi.pageInfoTextSizeClass} ${paginationUi.pageInfoTextLeadingClass} text-ide-text-primary flex ${alignItemsClass(paginationUi.pageInfoTextVerticalAlign)} ${justifyContentClass(paginationUi.pageInfoTextHorizontalAlign)} ${textAlignClass(paginationUi.pageInfoTextHorizontalAlign)} ${selfAlignClass(paginationUi.pageInfoSelfAlign)} select-none`}>
        {currentPage}/{totalPages}
      </div>

      <button
        className={`${button.minWidthClass} ${button.heightClass} ${button.paddingXClass} ${button.paddingTopClass || ''} rounded border border-ide-border ${button.textSizeClass} ${button.textLeadingClass} select-none touch-none flex ${alignItemsClass(button.textVerticalAlign)} ${justifyContentClass(button.textHorizontalAlign)} ${textAlignClass(button.textHorizontalAlign)} ${selfAlignClass(button.selfAlign)} ${
          currentPage === totalPages
            ? 'opacity-50 cursor-not-allowed'
            : 'hover:bg-ide-border active:bg-ide-border'
        }`}
        disabled={currentPage === totalPages}
        onClick={handleNextClick}
        onTouchStart={handleNextPressStart}
        onTouchEnd={handleNextPressEnd}
        onTouchCancel={handleNextPressEnd}
        onMouseDown={handleNextPressStart}
        onMouseUp={handleNextPressEnd}
        onMouseLeave={handleNextPressEnd}
        onContextMenu={suppressNativeLongPressMenu}
        title={currentPage < totalPages ? '下一页（长按跳到最后一页）' : '已是最后一页'}
        style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
      >
        {'>'}
      </button>
    </div>
  );
}
