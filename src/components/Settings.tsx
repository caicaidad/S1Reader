import { useState, useRef, useEffect } from 'react';
import { X, RefreshCw, Moon, Sun, Volume2, LogOut, User, ChevronRight, GripVertical, RotateCcw, Share2, Trash2 } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useSpeechSettings, MIMO_VOICES } from '../contexts/SpeechSettingsContext';
import { useApp } from '../contexts/AppContext';
import { login, fetchSeccodeImage, reportLoginDebug } from '../services/api';
import { clearMimoPlaybackDebugLog, exportMimoPlaybackDebugLog, MIMO_LOCAL_LOG_DISPLAY_PATH } from '../services/debugLog';
import type { LoginResult } from '../services/api';
import type { ForumSection } from '../types';
import { clearThreadListCache } from '../hooks/useForumScraper';
import type { TabBarConfig } from '../hooks/useTabBarConfig';
import type { ThreadListDisplayConfig } from '../hooks/useThreadListDisplay';
import { Capacitor } from '@capacitor/core';

interface SettingsProps {
  onClose: () => void;
  allSections: ForumSection[];
  tabBarConfig: TabBarConfig;
  onToggleSection: (id: string) => void;
  onReorderSections: (ids: string[]) => void;
  onResetTabBar: () => void;
  displayConfig: ThreadListDisplayConfig;
  onUpdateDisplayConfig: (patch: Partial<ThreadListDisplayConfig>) => void;
}

export function Settings({ onClose, allSections, tabBarConfig, onReorderSections, onResetTabBar, displayConfig, onUpdateDisplayConfig }: SettingsProps) {
  const { isDark, toggleTheme } = useTheme();
  const {
    engine,
    setEngine,
    androidVoiceId,
    setAndroidVoiceId,
    androidVoices,
    androidVoicesLoading,
    refreshAndroidVoices,
    mimoVoice,
    setMimoVoice,
    autoSwitchVoice,
    setAutoSwitchVoice,
    mimoRandomVoiceIds,
    setMimoRandomVoiceIds,
    androidRandomVoiceIds,
    setAndroidRandomVoiceIds,
  } = useSpeechSettings();
  const { state, dispatch } = useApp();
  const isNativeApp = ['android', 'ios'].includes(Capacitor.getPlatform());
  const isAndroidApp = Capacitor.getPlatform() === 'android';

  const [showLogin, setShowLogin] = useState(false);
  const [debugActionLoading, setDebugActionLoading] = useState<'export' | 'clear' | null>(null);
  const [debugActionMessage, setDebugActionMessage] = useState<string | null>(null);

  const handleExportMimoLog = async () => {
    setDebugActionLoading('export');
    setDebugActionMessage(null);
    try {
      const result = await exportMimoPlaybackDebugLog();
      setDebugActionMessage(`已打开系统分享面板。原始日志保存在 ${result.sourcePath}，本次导出副本位于 ${result.exportedCachePath}。`);
    } catch (error) {
      setDebugActionMessage(error instanceof Error ? error.message : '导出 MiMo 调试日志失败。');
    } finally {
      setDebugActionLoading(null);
    }
  };

  const handleClearMimoLog = async () => {
    setDebugActionLoading('clear');
    setDebugActionMessage(null);
    try {
      await clearMimoPlaybackDebugLog();
      setDebugActionMessage('已清空手机本地 MiMo 调试日志。');
    } catch (error) {
      setDebugActionMessage(error instanceof Error ? error.message : '清空 MiMo 调试日志失败。');
    } finally {
      setDebugActionLoading(null);
    }
  };

  const toggleMimoRandomVoice = (voiceId: string) => {
    setMimoRandomVoiceIds(
      mimoRandomVoiceIds.includes(voiceId)
        ? mimoRandomVoiceIds.filter((id) => id !== voiceId)
        : [...mimoRandomVoiceIds, voiceId]
    );
  };

  const toggleAndroidRandomVoice = (voiceId: string) => {
    setAndroidRandomVoiceIds(
      androidRandomVoiceIds.includes(voiceId)
        ? androidRandomVoiceIds.filter((id) => id !== voiceId)
        : [...androidRandomVoiceIds, voiceId]
    );
  };

  return (
    <div className="flex flex-col h-full bg-ide-bg">
      <div className="p-3 border-b border-ide-border app-chrome-bar flex items-center gap-2">
        <button
          onClick={onClose}
          className="p-2 -ml-1 hover:bg-ide-border rounded transition-colors text-ide-text active:bg-ide-border"
          title="返回"
        >
          <X size={20} />
        </button>
        <h2 className="text-lg font-bold text-ide-text-primary">设置</h2>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="divide-y divide-ide-border">
          <SettingsGroup title="外观">
            <SettingsRow
              label="阅读模式"
              description={isDark ? '当前：深色模式' : '当前：浅色模式'}
              onClick={toggleTheme}
            >
              <button
                onClick={toggleTheme}
                className={`relative w-12 h-6 rounded-full transition-colors ${
                  isDark ? 'bg-ide-accent' : 'bg-ide-border'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform flex items-center justify-center ${
                    isDark ? 'translate-x-6' : 'translate-x-0'
                  }`}
                >
                  {isDark ? <Moon size={10} /> : <Sun size={10} />}
                </span>
              </button>
            </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title="帖子列表">
            <SettingsToggleRow
              label="显示帖子详情"
              description="作者 / 最后回帖者 / 最后回复时间"
              checked={displayConfig.showMeta}
              onChange={(v) => onUpdateDisplayConfig({ showMeta: v })}
            />
            <SettingsToggleRow
              label="显示客户端小尾巴"
              description="帖子尾部的机型、系统、客户端版本等自动附加信息"
              checked={displayConfig.showClientSignature}
              onChange={(v) => onUpdateDisplayConfig({ showClientSignature: v })}
            />
            <div className="px-4 py-3 border-t border-ide-border/50">
              <div className="text-sm font-medium text-ide-text-primary">主题列表字号</div>
              <div className="text-xs text-gray-500 mt-1">只影响主题列表和搜索结果里的标题大小</div>
              <div className="mt-2 flex gap-2">
                {[
                  { value: 'small', label: '小' },
                  { value: 'medium', label: '标准' },
                  { value: 'large', label: '大' },
                ].map((option) => (
                  <button
                    key={option.value}
                    onClick={() => onUpdateDisplayConfig({ titleSize: option.value as 'small' | 'medium' | 'large' })}
                    className={`settings-option flex-1 rounded-lg border px-3 py-2 text-sm transition-colors ${
                      displayConfig.titleSize === option.value
                        ? 'settings-option--active'
                        : ''
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </SettingsGroup>

          <SettingsGroup title="语音朗读">
            <div className="px-4 py-3">
              <div className="text-sm font-medium text-ide-text-primary mb-2">朗读引擎</div>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => setEngine('native')}
                  className={`settings-option w-full px-3 py-2 rounded-lg text-sm transition-colors border ${
                    engine === 'native'
                      ? 'settings-option--active'
                      : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Volume2 size={14} />
                    <span>系统原生</span>
                    <span className="text-xs opacity-60 ml-auto">{isNativeApp ? 'Android 系统 TTS' : '浏览器内置语音'}</span>
                  </div>
                </button>
                <button
                  onClick={() => setEngine('edge-tts')}
                  disabled={isNativeApp}
                  className={`settings-option w-full px-3 py-2 rounded-lg text-sm transition-colors border ${
                    engine === 'edge-tts'
                      ? 'settings-option--active'
                      : ''
                  } ${isNativeApp ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <div className="flex items-center gap-1.5">
                    <Volume2 size={14} />
                    <span>Edge TTS</span>
                    <span className="text-xs opacity-60 ml-auto">{isNativeApp ? 'Android 版暂不支持' : '微软在线语音'}</span>
                  </div>
                </button>
                <button
                  onClick={() => setEngine('mimo-tts')}
                  className={`settings-option w-full px-3 py-2 rounded-lg text-sm transition-colors border ${
                    engine === 'mimo-tts'
                      ? 'settings-option--active'
                      : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Volume2 size={14} />
                    <span>MiMo</span>
                    <span className="text-xs opacity-60 ml-auto">小米语音大模型</span>
                  </div>
                </button>
              </div>
              {engine === 'mimo-tts' && (
                <div className="mt-3 space-y-2">
                  <div className="text-sm font-medium text-ide-text-primary">MiMo 音色</div>
                  <select
                    value={mimoVoice}
                    onChange={(e) => setMimoVoice(e.target.value)}
                    className="settings-control w-full rounded border border-ide-border px-3 py-2 text-sm text-ide-text-primary"
                  >
                    {MIMO_VOICES.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name} · {voice.lang} · {voice.gender}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {isAndroidApp && engine !== 'mimo-tts' && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-medium text-ide-text-primary">Android 语音音色</div>
                      <div className="text-xs text-gray-500">优先选择更自然的系统中文语音，如 Google 或厂商高质量女声</div>
                    </div>
                    <button
                      onClick={() => void refreshAndroidVoices()}
                      className="text-xs text-ide-accent hover:underline"
                    >
                      刷新列表
                    </button>
                  </div>
                  <select
                    value={androidVoiceId || ''}
                    onChange={(e) => setAndroidVoiceId(e.target.value || null)}
                    disabled={androidVoicesLoading || androidVoices.length === 0}
                    className="settings-control w-full rounded border border-ide-border px-3 py-2 text-sm text-ide-text-primary disabled:opacity-60"
                  >
                    {androidVoices.length === 0 ? (
                      <option value="">{androidVoicesLoading ? '正在读取系统语音...' : '未发现可用中文语音'}</option>
                    ) : (
                      androidVoices.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.name} {voice.isNetworkConnectionRequired ? '· 高质量' : '· 本地'}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {(engine === 'mimo-tts' || (engine === 'native' && isAndroidApp)) && (
                <>
                  <SettingsToggleRow
                    label="自动切换朗读人声"
                    description="连续阅读时，每读新楼层随机更换一个音色"
                    checked={autoSwitchVoice}
                    onChange={setAutoSwitchVoice}
                  />
                  {autoSwitchVoice && engine === 'mimo-tts' && (
                    <div className="px-4 pb-3">
                      <div className="mb-2 text-xs text-gray-500">
                        随机候选人声 {mimoRandomVoiceIds.length}/{MIMO_VOICES.length}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {MIMO_VOICES.map((voice) => {
                          const checked = mimoRandomVoiceIds.includes(voice.id);
                          return (
                            <label
                              key={voice.id}
                              className={`settings-option flex items-center gap-2 rounded border px-3 py-2 text-sm transition-colors ${checked ? 'settings-option--active' : ''}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleMimoRandomVoice(voice.id)}
                                className="h-4 w-4 accent-ide-accent"
                              />
                              <span className="min-w-0 flex-1 truncate">{voice.name}</span>
                              <span className="text-xs opacity-60">{voice.gender}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {autoSwitchVoice && engine === 'native' && isAndroidApp && (
                    <div className="px-4 pb-3">
                      <div className="mb-2 text-xs text-gray-500">
                        随机候选人声 {androidRandomVoiceIds.length}/{androidVoices.length}
                      </div>
                      {androidVoices.length === 0 ? (
                        <div className="settings-option rounded border px-3 py-2 text-sm text-gray-500">
                          {androidVoicesLoading ? '正在读取系统语音...' : '未发现可用中文语音，可以点上方刷新列表重试'}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {androidVoices.map((voice) => {
                            const checked = androidRandomVoiceIds.includes(voice.id);
                            return (
                              <label
                                key={voice.id}
                                className={`settings-option flex items-center gap-2 rounded border px-3 py-2 text-sm transition-colors ${checked ? 'settings-option--active' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleAndroidRandomVoice(voice.id)}
                                  className="h-4 w-4 accent-ide-accent"
                                />
                                <span className="min-w-0 flex-1 truncate">{voice.name}</span>
                                <span className="text-xs opacity-60">{voice.isNetworkConnectionRequired ? '高质量' : '本地'}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </SettingsGroup>

          <SettingsGroup title="底部板块页签">
            <div className="px-4 py-3">
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm text-gray-500">
                  已选 {tabBarConfig.sectionIds.length}/{allSections.length} 个板块
                </div>
                <button
                  onClick={onResetTabBar}
                  className="flex items-center gap-1 text-xs text-ide-accent hover:underline"
                >
                  <RotateCcw size={12} />
                  重置
                </button>
              </div>
              <SectionReorderList
                allSections={allSections}
                selectedIds={tabBarConfig.sectionIds}
                onReorder={onReorderSections}
              />
            </div>
          </SettingsGroup>

          <SettingsGroup title="账号">
            {state.auth ? (
              <div className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-ide-accent/20 flex items-center justify-center flex-shrink-0">
                    <User size={18} className="text-ide-accent" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-ide-text-primary truncate">
                      {state.auth.username}
                    </div>
                    <div className="text-xs text-gray-500">已登录</div>
                  </div>
                  <button
                    onClick={() => dispatch({ type: 'CLEAR_AUTH' })}
                    className="px-3 py-1.5 text-sm text-red-400 hover:bg-red-500/10 rounded transition-colors flex items-center gap-1"
                  >
                    <LogOut size={14} />
                    <span>登出</span>
                  </button>
                </div>
              </div>
            ) : (
              <SettingsRow
                label="登录 Stage1st"
                description="登录后可访问受限板块"
                onClick={() => setShowLogin(true)}
              >
                <ChevronRight size={16} className="text-gray-500" />
              </SettingsRow>
            )}
          </SettingsGroup>

          {isAndroidApp && (
            <SettingsGroup title="调试日志">
              <div className="px-4 py-3 border-b border-ide-border/50">
                <div className="text-sm font-medium text-ide-text-primary">MiMo 真机本地日志</div>
                <div className="text-xs text-gray-500 mt-1">
                  日志会保存在应用私有目录 `{MIMO_LOCAL_LOG_DISPLAY_PATH}`，建议直接使用下面的导出功能发给我排查。
                </div>
              </div>
              <SettingsRow
                label="导出 MiMo 调试日志"
                description="将手机本地记录的 MiMo 播放日志导出到系统分享面板"
                onClick={() => void handleExportMimoLog()}
              >
                {debugActionLoading === 'export' ? (
                  <span className="text-xs text-gray-500">导出中...</span>
                ) : (
                  <Share2 size={16} className="text-gray-500" />
                )}
              </SettingsRow>
              <SettingsRow
                label="清空 MiMo 调试日志"
                description="清除当前手机上已积累的 MiMo 播放调试日志"
                onClick={() => void handleClearMimoLog()}
              >
                {debugActionLoading === 'clear' ? (
                  <span className="text-xs text-gray-500">清空中...</span>
                ) : (
                  <Trash2 size={16} className="text-gray-500" />
                )}
              </SettingsRow>
              {debugActionMessage && (
                <div className="px-4 py-3 text-xs text-gray-500 border-t border-ide-border/50">
                  {debugActionMessage}
                </div>
              )}
            </SettingsGroup>
          )}
        </div>
      </div>

      {showLogin && (
        <LoginForm
          onSuccess={() => setShowLogin(false)}
          onClose={() => setShowLogin(false)}
        />
      )}
    </div>
  );
}

function SectionReorderList({
  allSections,
  selectedIds,
  onReorder,
}: {
  allSections: ForumSection[];
  selectedIds: string[];
  onReorder: (ids: string[]) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [overZone, setOverZone] = useState<'visible' | 'hidden' | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const visibleZoneRef = useRef<HTMLDivElement>(null);
  const hideZoneRef = useRef<HTMLDivElement>(null);

  const orderedSections = selectedIds
    .map(id => allSections.find(s => s.id === id))
    .filter((s): s is ForumSection => !!s);

  const hiddenSections = allSections.filter(s => !selectedIds.includes(s.id));

  const findOverItem = (y: number): { id: string; zone: 'visible' | 'hidden' } | null => {
    let closestId: string | null = null;
    let minDist = Infinity;
    itemRefs.current.forEach((el, id) => {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const dist = Math.abs(y - midY);
      if (dist < minDist) {
        minDist = dist;
        closestId = id;
      }
    });
    if (closestId && minDist < 60) {
      const zone = selectedIds.includes(closestId) ? 'visible' : 'hidden';
      return { id: closestId, zone };
    }
    if (visibleZoneRef.current) {
      const rect = visibleZoneRef.current.getBoundingClientRect();
      if (y >= rect.top && y <= rect.bottom) {
        return { id: orderedSections[orderedSections.length - 1]?.id || '', zone: 'visible' };
      }
    }
    if (hideZoneRef.current) {
      const rect = hideZoneRef.current.getBoundingClientRect();
      if (y >= rect.top && y <= rect.bottom) {
        return { id: hiddenSections[hiddenSections.length - 1]?.id || '', zone: 'hidden' };
      }
    }
    return null;
  };

  useEffect(() => {
    if (dragId === null) return;

    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      const hit = findOverItem(e.clientY);
      if (hit) {
        setOverId(hit.id);
        setOverZone(hit.zone);
      } else {
        setOverId(null);
        setOverZone(null);
      }
    };

    const onUp = () => {
      if (dragId !== null && overZone !== null) {
        const dragIsVisible = selectedIds.includes(dragId);
        let newIds = selectedIds.filter((id) => id !== dragId);

        if (overZone === 'visible') {
          const insertIdx = overId ? newIds.indexOf(overId) : newIds.length;
          const safeInsertIdx = insertIdx < 0 ? newIds.length : insertIdx;
          newIds.splice(safeInsertIdx, 0, dragId);
        } else if (!dragIsVisible) {
          newIds = [...selectedIds];
        }

        const changed = newIds.length !== selectedIds.length || newIds.some((id, index) => id !== selectedIds[index]);
        if (changed) {
          onReorder(newIds);
        }
      }
      setDragId(null);
      setOverId(null);
      setOverZone(null);
    };

    const onCancel = () => {
      setDragId(null);
      setOverId(null);
      setOverZone(null);
    };

    document.addEventListener('pointermove', onMove, { passive: false });
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);

    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
    };
  }, [dragId, overId, overZone, orderedSections, hiddenSections, selectedIds, onReorder]);

  const handleDragHandleDown = (e: React.PointerEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragId(id);
  };

  return (
    <div className="space-y-1">
      <div
        ref={visibleZoneRef}
        className={`space-y-1 rounded border-2 border-dashed p-2 transition-colors ${
          overZone === 'visible' && dragId ? 'settings-reorder-dropzone--active' : 'border-transparent'
        }`}
      >
        {orderedSections.map((section) => {
          const isDragSource = dragId === section.id;
          const isDragTarget = overId === section.id && dragId !== section.id;
          return (
            <div
              key={section.id}
              ref={(el) => { if (el) itemRefs.current.set(section.id, el); else itemRefs.current.delete(section.id); }}
              className={`flex items-center gap-2 px-2 py-2 rounded border transition-all select-none ${
                isDragSource
                  ? 'opacity-40 border-ide-accent scale-[0.98]'
                  : isDragTarget
                    ? 'settings-reorder-item--target'
                    : 'settings-reorder-item'
              }`}
            >
              <span className="flex-1 text-sm text-ide-text-primary truncate">{section.name}</span>
              <div
                onPointerDown={(e) => handleDragHandleDown(e, section.id)}
                className="p-1 -m-1 cursor-grab active:cursor-grabbing touch-none flex-shrink-0"
                title="拖拽排序或拖到下方隐藏区隐藏"
              >
                <GripVertical size={16} className="text-gray-400" />
              </div>
            </div>
          );
        })}
        {orderedSections.length === 0 && (
          <div className="px-2 py-3 text-xs text-gray-500">拖拽下方隐藏板块到这里即可显示</div>
        )}
      </div>

      <div
        ref={hideZoneRef}
        className={`mt-2 rounded border-2 border-dashed transition-colors min-h-[48px] p-2 ${
          overZone === 'hidden' && dragId && selectedIds.includes(dragId)
            ? 'settings-reorder-dropzone--active'
            : 'border-ide-border/50'
        }`}
      >
        <div className="text-xs text-gray-500 mb-1">
          {hiddenSections.length === 0 && !dragId ? '拖拽板块到此处即可隐藏' : '已隐藏的板块'}
        </div>
        {hiddenSections.length > 0 && (
          <div className="space-y-1">
            {hiddenSections.map((section) => {
              const isDragSource = dragId === section.id;
              const isDragTarget = overId === section.id && dragId !== section.id;
              return (
                <div
                  key={section.id}
                  ref={(el) => { if (el) itemRefs.current.set(section.id, el); else itemRefs.current.delete(section.id); }}
                  className={`flex items-center gap-2 px-2 py-2 rounded border transition-all select-none opacity-60 ${
                    isDragSource
                      ? 'opacity-30 border-ide-accent'
                      : isDragTarget
                        ? 'settings-reorder-item--target opacity-100'
                        : 'settings-reorder-item'
                  }`}
                >
                  <span className="flex-1 text-sm text-ide-text truncate">{section.name}</span>
                  <div
                    onPointerDown={(e) => handleDragHandleDown(e, section.id)}
                    className="p-1 -m-1 cursor-grab active:cursor-grabbing touch-none flex-shrink-0"
                    title="拖拽到上方显示区即可显示"
                  >
                    <GripVertical size={16} className="text-gray-300" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="px-4 pt-4 pb-1">
        <span className="text-xs font-medium text-gray-500 uppercase tracking-wider">{title}</span>
      </div>
      {children}
    </div>
  );
}

function SettingsRow({
  label,
  description,
  onClick,
  children,
}: {
  label: string;
  description?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={`px-4 py-3 flex items-center gap-3 ${onClick ? 'cursor-pointer hover:bg-ide-border/50 active:bg-ide-border' : ''}`}
      onClick={onClick}
    >
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-ide-text-primary">{label}</div>
        {description && <div className="text-xs text-gray-500 mt-0.5">{description}</div>}
      </div>
      {children}
    </div>
  );
}

function SettingsToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div
      className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-ide-border/50 active:bg-ide-border"
      onClick={() => onChange(!checked)}
    >
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-ide-text-primary">{label}</div>
        {description && <div className="text-xs text-gray-500 mt-0.5">{description}</div>}
      </div>
      <button
        className={`relative w-12 h-6 rounded-full transition-colors ${checked ? 'bg-ide-accent' : 'bg-ide-border'}`}
        onClick={(e) => { e.stopPropagation(); onChange(!checked); }}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

function LoginForm({ onSuccess, onClose }: { onSuccess: () => void; onClose: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [seccode, setSeccode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loginMeta, setLoginMeta] = useState<{ formhash: string; loginhash: string; seccodeHash: string } | null>(null);
  const [seccodeImageSrc, setSeccodeImageSrc] = useState<string>('');
  const { dispatch } = useApp();

  const handleLoginResult = (result: LoginResult) => {
    // #region debug-point A:login-form-result
    reportLoginDebug('A', 'Settings.tsx:LoginForm:handleLoginResult', 'Login form received result', {
      success: result.success,
      needSeccode: !!result.needSeccode,
      hasSeccodeImageSrc: !!result.seccodeImageSrc,
      cookieCount: Object.keys(result.cookies || {}).length,
      hasMessage: !!result.message,
    });
    // #endregion
    if (result.needSeccode && result.seccodeImageSrc) {
      setLoginMeta({
        formhash: result.formhash || '',
        loginhash: result.loginhash || '',
        seccodeHash: result.seccodeHash || '',
      });
      setSeccodeImageSrc(result.seccodeImageSrc);
      setError(result.message || '请输入验证码');
      return false;
    }

    if (result.success) {
      clearThreadListCache();
      dispatch({
        type: 'SET_AUTH',
        payload: { username, cookies: result.cookies || {} },
      });
      onSuccess();
      return true;
    }

    setError(result.message || '登录失败');
    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    // #region debug-point A:login-form-submit
    reportLoginDebug('A', 'Settings.tsx:LoginForm:handleSubmit:start', 'Login form submit start', {
      usernameLength: username.length,
      hasSeccode: !!seccode,
      hasLoginMeta: !!loginMeta,
    });
    // #endregion

    try {
      const result = await login(username, password, seccode || undefined, loginMeta || undefined);
      handleLoginResult(result);
    } catch {
      // #region debug-point E:login-form-catch
      reportLoginDebug('E', 'Settings.tsx:LoginForm:handleSubmit:catch', 'Login form submit threw', {});
      // #endregion
      setError('登录请求异常');
    } finally {
      // #region debug-point A:login-form-finally
      reportLoginDebug('A', 'Settings.tsx:LoginForm:handleSubmit:finally', 'Login form loading settled', {
        hasError: !!error,
      });
      // #endregion
      setLoading(false);
    }
  };

  const handleRefreshSeccode = async () => {
    if (!loginMeta?.seccodeHash) return;
    try {
      const src = await fetchSeccodeImage(loginMeta.seccodeHash);
      setSeccodeImageSrc(src);
      setSeccode('');
    } catch {
      setError('刷新验证码失败');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="login-dialog bg-ide-bg border border-ide-border rounded-lg p-6 relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 hover:bg-ide-border rounded"
        >
          <X size={18} />
        </button>

        <h2 className="text-xl font-bold mb-4 text-ide-text-primary">登录 Stage1st</h2>

        <form onSubmit={handleSubmit}>
          {error && (
            <div className="mb-4 p-3 bg-red-500/10 border border-red-500/50 rounded text-red-500 text-sm">
              {error}
            </div>
          )}

          <div className="mb-4">
            <label className="block text-sm font-medium mb-1 text-ide-text-primary">用户名</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="login-dialog-input w-full px-3 py-2 border border-ide-border rounded text-ide-text-primary focus:outline-none focus:border-ide-accent"
              required
            />
          </div>

          <div className="mb-4">
            <label className="block text-sm font-medium mb-1 text-ide-text-primary">密码</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="login-dialog-input w-full px-3 py-2 border border-ide-border rounded text-ide-text-primary focus:outline-none focus:border-ide-accent"
              required
            />
          </div>

          {seccodeImageSrc && (
            <div className="mb-4">
              <label className="block text-sm font-medium mb-1 text-ide-text-primary">验证码</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={seccode}
                  onChange={(e) => setSeccode(e.target.value)}
                  className="login-dialog-input flex-1 px-3 py-2 border border-ide-border rounded text-ide-text-primary focus:outline-none focus:border-ide-accent"
                  required
                />
                <img
                  src={seccodeImageSrc}
                  alt="验证码"
                  className="h-10 border border-ide-border rounded cursor-pointer"
                  onClick={handleRefreshSeccode}
                  title="点击刷新验证码"
                />
                <button
                  type="button"
                  onClick={handleRefreshSeccode}
                  className="p-2 hover:bg-ide-border rounded"
                  title="刷新验证码"
                >
                  <RefreshCw size={16} />
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full btn-primary disabled:opacity-50"
          >
            {loading ? '登录中...' : '登录'}
          </button>
        </form>
      </div>
    </div>
  );
}
