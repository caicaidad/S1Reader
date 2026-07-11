import { useState, useRef, useCallback, useEffect } from 'react';
import { Capacitor, CapacitorHttp, type PluginListenerHandle } from '@capacitor/core';
import { SpeechSynthesis } from '@capgo/capacitor-speech-synthesis';
import { TextToSpeech as AndroidTtsInstaller } from '@capacitor-community/text-to-speech';
import type { Post } from '../types';
import { useSpeechSettings, MIMO_VOICES } from '../contexts/SpeechSettingsContext';
import { extractReadableTextFromPostHtml } from '../utils/postContent';
import { persistSpeechDebugLocally } from '../services/debugLog';

export type SpeechState = 'idle' | 'playing' | 'paused';
const IS_NATIVE_APP = ['android', 'ios'].includes(Capacitor.getPlatform());
const IS_ANDROID_APP = Capacitor.getPlatform() === 'android';
const DEBUG_SERVER_URLS = [
  // Android Emulator -> host machine shortcut
  'http://10.0.2.2:7777/event',
  // Physical device -> host LAN/VPN IP (from .dbg/mimo-long-post.env)
  'http://100.72.113.111:7777/event',
] as const;
const DEBUG_SESSION_ID = 'mimo-playback-hang';
const DEBUG_RUN_ID = 'post-fix';
const MIMO_ANDROID_TIMEOUT_MS = 120000;
const MIMO_PLAYBACK_START_TIMEOUT_MS = 10000;
const MIMO_PLAYBACK_STALL_TIMEOUT_MS = 12000;
const MIMO_PLAYBACK_RETRY_COUNT = 1;

interface MiMoTtsResponse {
  choices?: Array<{
    message?: {
      audio?: {
        data?: string;
      };
    };
  }>;
}

function isRecoverableMiMoPlaybackError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message === 'Audio playback did not start'
    || error.message === 'Audio playback stalled'
    || error.message === 'Audio play rejected';
}

export function reportSpeechDebug(
  hypothesisId: 'A' | 'B' | 'C' | 'D' | 'E',
  location: string,
  msg: string,
  data: Record<string, unknown> = {},
) {
  if (!IS_ANDROID_APP) return;

  const payload = {
    sessionId: DEBUG_SESSION_ID,
    runId: DEBUG_RUN_ID,
    hypothesisId,
    location,
    msg: `[DEBUG] ${msg}`,
    data,
    ts: Date.now(),
  };

  persistSpeechDebugLocally(payload);

  DEBUG_SERVER_URLS.forEach((url) => {
    void CapacitorHttp.request({
      method: 'POST',
      url,
      headers: {
        'Content-Type': 'application/json',
      },
      data: payload,
      connectTimeout: 2000,
      readTimeout: 2000,
    }).catch(() => {});
  });
}

function getChineseVoice(): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices();
  return voices.find(v => v.lang.startsWith('zh-CN'))
    || voices.find(v => v.lang.startsWith('zh'))
    || null;
}

function waitForSpeechVoices(timeoutMs = 1200): Promise<void> {
  if (typeof speechSynthesis === 'undefined') return Promise.resolve();
  if (speechSynthesis.getVoices().length > 0) return Promise.resolve();

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      speechSynthesis.onvoiceschanged = null;
      resolve();
    }, timeoutMs);

    speechSynthesis.onvoiceschanged = () => {
      window.clearTimeout(timer);
      speechSynthesis.onvoiceschanged = null;
      resolve();
    };
  });
}

async function fetchMiMoAudio(text: string, voice: string): Promise<string> {
  if (IS_ANDROID_APP) {
    const mimoApiKey = import.meta.env.VITE_MIMO_API_KEY;
    if (!mimoApiKey) throw new Error('VITE_MIMO_API_KEY not configured');

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // #region debug-point B:mimo-request-start
    reportSpeechDebug('B', 'useSpeech.ts:fetchMiMoAudio:start', 'MiMo request start', {
      requestId,
      voice,
      textLength: text.length,
    });
    // #endregion

    try {
      const response = await CapacitorHttp.request({
        method: 'POST',
        url: 'https://api.xiaomimimo.com/v1/chat/completions',
        headers: {
          'api-key': mimoApiKey,
          'Content-Type': 'application/json',
        },
        data: {
          model: 'mimo-v2.5-tts',
          messages: [{ role: 'assistant', content: text }],
          audio: { format: 'wav', voice },
        },
        responseType: 'json',
        connectTimeout: MIMO_ANDROID_TIMEOUT_MS,
        readTimeout: MIMO_ANDROID_TIMEOUT_MS,
      });

      const audioData = (response.data as MiMoTtsResponse)?.choices?.[0]?.message?.audio?.data;
      if (!audioData) throw new Error('No audio data in MiMo response');

      const binaryStr = atob(audioData);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'audio/wav' });
      // #region debug-point B:mimo-request-success
      reportSpeechDebug('B', 'useSpeech.ts:fetchMiMoAudio:success', 'MiMo request success', {
        requestId,
        voice,
        audioBase64Length: audioData.length,
        byteLength: bytes.length,
      });
      // #endregion
      return URL.createObjectURL(blob);
    } catch (error) {
      // #region debug-point B:mimo-request-fail
      reportSpeechDebug('B', 'useSpeech.ts:fetchMiMoAudio:error', 'MiMo request failed', {
        requestId,
        voice,
        error: error instanceof Error ? error.message : String(error),
      });
      // #endregion
      throw error;
    }
  } else {
    const ttsBase = window.location.port === '5173' || window.location.port === '5174'
      ? 'http://localhost:9001'
      : '';
    const response = await fetch(`${ttsBase}/api/mimo-tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice }),
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => null);
      throw new Error(errBody?.error || 'MiMo TTS request failed');
    }

    const blob = await response.blob();
    return URL.createObjectURL(blob);
  }
}

export function useSpeech(
  posts: Post[],
  currentPage: number,
  totalPages: number,
  onLoadNextPage: () => void,
  showClientSignature: boolean
) {
  const [state, setState] = useState<SpeechState>('idle');
  const [currentPostIndex, setCurrentPostIndex] = useState(-1);
  const [waitingNextPage, setWaitingNextPage] = useState(false);
  const [playbackCycle, setPlaybackCycle] = useState(0);
  const [ttsHelpMessage, setTtsHelpMessage] = useState<string | null>(null);
  const [ttsAvailable, setTtsAvailable] = useState<boolean>(!IS_ANDROID_APP);
  const { engine, androidVoiceId, androidVoices, mimoVoice, autoSwitchVoice, mimoRandomVoiceIds, androidRandomVoiceIds } = useSpeechSettings();
  const stateRef = useRef(state);
  const indexRef = useRef(currentPostIndex);
  const postsRef = useRef(posts);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioCleanupRef = useRef<(() => void) | null>(null);
  const currentBlobUrlRef = useRef<string | null>(null);
  const currentUtteranceIdRef = useRef<string | null>(null);
  const nativeSpeechPromiseRef = useRef<{
    utteranceId: string | null;
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null>(null);
  const nativeAvailabilityRef = useRef<boolean | null>(null);
  const listenerHandlesRef = useRef<PluginListenerHandle[]>([]);
  const nextPageTargetRef = useRef<number | null>(null);
  const playbackSessionRef = useRef(0);
  const lastPageRef = useRef(currentPage);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const preSelectedVoicesRef = useRef<Map<number, string>>(new Map());
  const fetchGenerationRef = useRef(0);

  stateRef.current = state;
  indexRef.current = currentPostIndex;
  postsRef.current = posts;

  const clearAudioCache = useCallback(() => {
    fetchGenerationRef.current += 1;
    for (const url of audioCacheRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    audioCacheRef.current.clear();
    preSelectedVoicesRef.current.clear();
  }, []);

  const resolveNativeSpeech = useCallback(() => {
    if (nativeSpeechPromiseRef.current) {
      nativeSpeechPromiseRef.current.resolve();
      nativeSpeechPromiseRef.current = null;
    }
    currentUtteranceIdRef.current = null;
  }, []);

  const rejectNativeSpeech = useCallback((error: unknown) => {
    if (nativeSpeechPromiseRef.current) {
      nativeSpeechPromiseRef.current.reject(error);
      nativeSpeechPromiseRef.current = null;
    }
    currentUtteranceIdRef.current = null;
  }, []);

  const cancelCurrentPlayback = useCallback(() => {
    if (IS_ANDROID_APP) {
      void SpeechSynthesis.cancel().catch(() => {});
      resolveNativeSpeech();
    } else {
      speechSynthesis.cancel();
    }
    activeAudioCleanupRef.current?.();
    activeAudioCleanupRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (currentBlobUrlRef.current) {
      URL.revokeObjectURL(currentBlobUrlRef.current);
      currentBlobUrlRef.current = null;
    }
  }, [resolveNativeSpeech]);

  const setAndroidTtsUnavailable = useCallback((message: string) => {
    nativeAvailabilityRef.current = false;
    setTtsAvailable(false);
    setTtsHelpMessage(message);
  }, []);

  useEffect(() => {
    if (!IS_ANDROID_APP) return;

    let active = true;

    const setupNativeSpeech = async () => {
      try {
        await SpeechSynthesis.initialize();
        const { isAvailable } = await SpeechSynthesis.isAvailable();
        nativeAvailabilityRef.current = isAvailable;
        setTtsAvailable(isAvailable);
        if (!isAvailable) {
          setTtsHelpMessage('当前设备未启用系统 TTS 引擎，请先安装或启用后再试。');
          return;
        }

        const { voices } = await SpeechSynthesis.getVoices();
        if (!voices.some((voice) => voice.language.startsWith('zh'))) {
          setTtsHelpMessage('当前设备缺少中文系统语音，请先安装更自然的中文语音包后再试。');
        }

        const endHandle = await SpeechSynthesis.addListener('end', (event) => {
          if (event.utteranceId === currentUtteranceIdRef.current) {
            resolveNativeSpeech();
          }
        });
        const errorHandle = await SpeechSynthesis.addListener('error', (event) => {
          if (!currentUtteranceIdRef.current || event.utteranceId === currentUtteranceIdRef.current) {
            rejectNativeSpeech(new Error(event.error || 'Native TTS failed'));
          }
        });

        if (!active) {
          await endHandle.remove();
          await errorHandle.remove();
          return;
        }

        listenerHandlesRef.current = [endHandle, errorHandle];
      } catch (error) {
        setAndroidTtsUnavailable('系统 TTS 初始化失败，请检查系统语音引擎。');
        console.error('Failed to initialize native TTS', error);
      }
    };

    void setupNativeSpeech();

    return () => {
      active = false;
      const handles = [...listenerHandlesRef.current];
      listenerHandlesRef.current = [];
      handles.forEach((handle) => {
        void handle.remove();
      });
      void SpeechSynthesis.removeAllListeners().catch(() => {});
    };
  }, [rejectNativeSpeech, resolveNativeSpeech, setAndroidTtsUnavailable]);

  const stop = useCallback(() => {
    // #region debug-point D:stop
    reportSpeechDebug('D', 'useSpeech.ts:stop', 'Stop called', {
      state: stateRef.current,
      currentPostIndex: indexRef.current,
      waitingNextPage,
      cacheSize: audioCacheRef.current.size,
    });
    // #endregion
    stateRef.current = 'idle';
    playbackSessionRef.current += 1;
    cancelCurrentPlayback();
    clearAudioCache();
    setState('idle');
    setWaitingNextPage(false);
    nextPageTargetRef.current = null;
    setCurrentPostIndex(-1);
  }, [cancelCurrentPlayback, clearAudioCache]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, []);

  const firstPostIdRef = useRef<string | null>(null);
  useEffect(() => {
    const firstId = posts[0]?.id ?? null;
    if (firstPostIdRef.current !== null && firstPostIdRef.current !== firstId) {
      clearAudioCache();
    }
    firstPostIdRef.current = firstId;
  }, [posts, clearAudioCache]);

  useEffect(() => {
    if (state === 'idle') return;
    if (waitingNextPage) return;

    if (currentPostIndex >= posts.length) {
      if (currentPage < totalPages) {
        const nextPage = currentPage + 1;
        nextPageTargetRef.current = nextPage;
        setWaitingNextPage(true);
        onLoadNextPage();
      } else {
        stop();
      }
    }
  }, [currentPostIndex, posts.length, currentPage, totalPages, state, waitingNextPage, onLoadNextPage, stop]);

  useEffect(() => {
    if (!waitingNextPage) return;
    if (nextPageTargetRef.current !== currentPage) return;
    if (posts.length === 0) return;

    nextPageTargetRef.current = null;
    setWaitingNextPage(false);
    setCurrentPostIndex(0);
    setPlaybackCycle((cycle) => cycle + 1);
  }, [currentPage, waitingNextPage, posts.length]);

  useEffect(() => {
    if (lastPageRef.current === currentPage) return;
    lastPageRef.current = currentPage;
    clearAudioCache();

    if (stateRef.current !== 'playing') return;

    playbackSessionRef.current += 1;
    cancelCurrentPlayback();
    setCurrentPostIndex(0);
    setPlaybackCycle((cycle) => cycle + 1);
  }, [currentPage, cancelCurrentPlayback]);

  const speakNative = useCallback(async (text: string): Promise<void> => {
    await waitForSpeechVoices();

    return new Promise((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = getChineseVoice();
      if (voice) utterance.voice = voice;
      utterance.lang = 'zh-CN';
      utterance.rate = 1.1;
      utterance.onend = () => resolve();
      utterance.onerror = (e) => {
        if (e.error !== 'interrupted' && e.error !== 'canceled') {
          reject(e);
        } else {
          resolve();
        }
      };
      try {
        speechSynthesis.speak(utterance);
      } catch (error) {
        reject(error);
      }
    });
  }, []);

  const speakAndroidNative = useCallback(async (text: string, voiceIdOverride?: string): Promise<void> => {
    if (nativeAvailabilityRef.current === null) {
      await SpeechSynthesis.initialize();
      const { isAvailable } = await SpeechSynthesis.isAvailable();
      nativeAvailabilityRef.current = isAvailable;
      setTtsAvailable(isAvailable);
    }

    if (!nativeAvailabilityRef.current) {
      setAndroidTtsUnavailable('当前设备未启用系统 TTS 引擎，请先安装或启用后再试。');
      throw new Error('Android TTS unavailable');
    }

    const { isAvailable: isChineseAvailable } = await SpeechSynthesis.isLanguageAvailable({ language: 'zh-CN' });
    if (!isChineseAvailable) {
      setAndroidTtsUnavailable('当前设备缺少中文语音包，请先安装或启用中文 TTS。');
      throw new Error('Android zh-CN TTS unavailable');
    }

    const preferredVoiceId = voiceIdOverride ?? androidVoiceId;
    const selectedVoiceId = androidVoices.some((voice) => voice.id === preferredVoiceId)
      ? preferredVoiceId
      : null;

    return new Promise<void>((resolve, reject) => {
      nativeSpeechPromiseRef.current = {
        utteranceId: null,
        resolve,
        reject,
      };

      void SpeechSynthesis.speak({
          text,
          language: 'zh-CN',
          voiceId: selectedVoiceId || undefined,
          rate: 1.05,
          pitch: 1,
          volume: 1,
          queueStrategy: 'Flush',
        })
        .then((result) => {
        currentUtteranceIdRef.current = result.utteranceId;
        if (nativeSpeechPromiseRef.current) {
          nativeSpeechPromiseRef.current.utteranceId = result.utteranceId;
        }
        setTtsHelpMessage(null);
        })
        .catch((error) => {
          nativeSpeechPromiseRef.current = null;
          currentUtteranceIdRef.current = null;
          reject(error);
        });
    });
  }, [androidVoiceId, androidVoices, setAndroidTtsUnavailable]);

  const speakEdgeTTS = useCallback(async (text: string): Promise<void> => {
    const ttsBase = window.location.port === '5173' || window.location.port === '5174'
      ? 'http://localhost:9001'
      : '';
    const response = await fetch(`${ttsBase}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice: 'zh-CN-XiaoxiaoNeural' }),
    });

    if (!response.ok) throw new Error('TTS request failed');

    const blob = await response.blob();
    if (blob.size === 0) throw new Error('Edge TTS returned empty audio');
    const url = URL.createObjectURL(blob);

    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        audioRef.current = null;
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        audioRef.current = null;
        reject(new Error('Audio playback failed'));
      };
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise.catch((error) => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          reject(error instanceof Error ? error : new Error('Audio play rejected'));
        });
      }
    });
  }, []);

  const playAudioUrl = useCallback((audioUrl: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const audio = new Audio(audioUrl);
      audioRef.current = audio;
      currentBlobUrlRef.current = audioUrl;
      let settled = false;
      let lastLoggedSecond = -1;
      let playStartedAt = Date.now();
      let lastProgressAt = Date.now();
      let lastObservedTime = 0;
      let sawTimeProgress = false;

      const snapshotAudioState = () => ({
        audioUrl,
        currentTime: Number.isFinite(audio.currentTime) ? Number(audio.currentTime.toFixed(3)) : null,
        duration: Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(3)) : null,
        paused: audio.paused,
        ended: audio.ended,
        readyState: audio.readyState,
        networkState: audio.networkState,
      });

      const heartbeatTimer = window.setInterval(() => {
        if (settled) return;
        // #region debug-point D:audio-heartbeat
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:heartbeat', 'Audio playback heartbeat', snapshotAudioState());
        // #endregion
      }, 1500);

      const watchdogTimer = window.setInterval(() => {
        if (settled || audio.ended || stateRef.current === 'paused') return;
        const now = Date.now();
        const currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        if (currentTime > lastObservedTime + 0.05) {
          lastObservedTime = currentTime;
          lastProgressAt = now;
          sawTimeProgress = true;
        }

        const startTimedOut = !sawTimeProgress && now - playStartedAt >= MIMO_PLAYBACK_START_TIMEOUT_MS;
        const progressTimedOut = sawTimeProgress && now - lastProgressAt >= MIMO_PLAYBACK_STALL_TIMEOUT_MS;
        if (!startTimedOut && !progressTimedOut) return;

        const reason = startTimedOut ? 'Audio playback did not start' : 'Audio playback stalled';
        // #region debug-point D:audio-watchdog-timeout
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:watchdog', 'Audio watchdog timeout', {
          ...snapshotAudioState(),
          reason,
          idleMs: sawTimeProgress ? now - lastProgressAt : now - playStartedAt,
        });
        // #endregion
        cleanup();
        audio.pause();
        URL.revokeObjectURL(audioUrl);
        audioRef.current = null;
        currentBlobUrlRef.current = null;
        reject(new Error(reason));
      }, 1500);

      const cleanup = () => {
        if (settled) return;
        settled = true;
        if (activeAudioCleanupRef.current === cleanup) {
          activeAudioCleanupRef.current = null;
        }
        window.clearInterval(heartbeatTimer);
        window.clearInterval(watchdogTimer);
        audio.onloadedmetadata = null;
        audio.ondurationchange = null;
        audio.oncanplay = null;
        audio.onplaying = null;
        audio.onpause = null;
        audio.onwaiting = null;
        audio.onstalled = null;
        audio.onsuspend = null;
        audio.ontimeupdate = null;
        audio.onended = null;
        audio.onerror = null;
      };
      activeAudioCleanupRef.current = cleanup;

      // #region debug-point D:audio-create
      reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:create', 'Audio element created for MiMo playback', snapshotAudioState());
      // #endregion
      audio.onloadedmetadata = () => {
        // #region debug-point D:audio-loadedmetadata
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onloadedmetadata', 'Audio loadedmetadata', snapshotAudioState());
        // #endregion
      };
      audio.ondurationchange = () => {
        // #region debug-point D:audio-durationchange
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:ondurationchange', 'Audio duration changed', snapshotAudioState());
        // #endregion
      };
      audio.oncanplay = () => {
        // #region debug-point D:audio-canplay
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:oncanplay', 'Audio canplay', snapshotAudioState());
        // #endregion
      };
      audio.onplaying = () => {
        playStartedAt = Date.now();
        lastProgressAt = playStartedAt;
        // #region debug-point D:audio-playing
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onplaying', 'Audio playing event', snapshotAudioState());
        // #endregion
      };
      audio.onpause = () => {
        // #region debug-point D:audio-pause
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onpause', 'Audio pause event', snapshotAudioState());
        // #endregion
      };
      audio.onwaiting = () => {
        // #region debug-point D:audio-waiting
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onwaiting', 'Audio waiting event', snapshotAudioState());
        // #endregion
      };
      audio.onstalled = () => {
        // #region debug-point D:audio-stalled
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onstalled', 'Audio stalled event', snapshotAudioState());
        // #endregion
      };
      audio.onsuspend = () => {
        // #region debug-point D:audio-suspend
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onsuspend', 'Audio suspend event', snapshotAudioState());
        // #endregion
      };
      audio.ontimeupdate = () => {
        const currentSecond = Math.floor(audio.currentTime);
        if (audio.currentTime > lastObservedTime + 0.05) {
          lastObservedTime = audio.currentTime;
          lastProgressAt = Date.now();
          sawTimeProgress = true;
        }
        if (currentSecond === lastLoggedSecond) return;
        lastLoggedSecond = currentSecond;
        // #region debug-point D:audio-timeupdate
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:ontimeupdate', 'Audio timeupdate', snapshotAudioState());
        // #endregion
      };
      audio.onended = () => {
        // #region debug-point D:audio-ended
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onended', 'Audio playback ended', {
          ...snapshotAudioState(),
        });
        // #endregion
        cleanup();
        URL.revokeObjectURL(audioUrl);
        audioRef.current = null;
        currentBlobUrlRef.current = null;
        resolve();
      };
      audio.onerror = () => {
        // #region debug-point D:audio-error
        reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:onerror', 'Audio playback error event', {
          ...snapshotAudioState(),
        });
        // #endregion
        cleanup();
        URL.revokeObjectURL(audioUrl);
        audioRef.current = null;
        currentBlobUrlRef.current = null;
        reject(new Error('Audio playback failed'));
      };
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise.then(() => {
          playStartedAt = Date.now();
          // #region debug-point D:audio-play-resolved
          reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:play', 'Audio play resolved', {
            audioUrl,
          });
          // #endregion
        }).catch((error) => {
          // #region debug-point D:audio-play-rejected
          reportSpeechDebug('D', 'useSpeech.ts:playAudioUrl:play', 'Audio play rejected', {
            audioUrl,
            error: error instanceof Error ? error.message : String(error),
            networkState: audio.networkState,
            readyState: audio.readyState,
          });
          // #endregion
          cleanup();
          URL.revokeObjectURL(audioUrl);
          audioRef.current = null;
          currentBlobUrlRef.current = null;
          reject(new Error('Audio play rejected'));
        });
      }
    });
  }, []);

  const getPostText = useCallback((index: number): { text: string; voice: string } | null => {
    const currentPosts = postsRef.current;
    if (index < 0 || index >= currentPosts.length) return null;
    const post = currentPosts[index];
    const floorText = post.floor ? `第${post.floor}楼` : `第${index + 1}楼`;
    const contentText = extractReadableTextFromPostHtml(post.content, showClientSignature);
    const text = contentText ? `${floorText}。${contentText}` : floorText;
    const lockedVoice = preSelectedVoicesRef.current.get(index);
    const mimoVoicePool = MIMO_VOICES
      .map((voiceItem) => voiceItem.id)
      .filter((voiceId) => mimoRandomVoiceIds.includes(voiceId));
    const randomPool = mimoVoicePool.length > 0 ? mimoVoicePool : [mimoVoice];
    const voice = autoSwitchVoice
      ? (lockedVoice ?? randomPool[Math.floor(Math.random() * randomPool.length)])
      : mimoVoice;
    if (autoSwitchVoice && !lockedVoice) {
      preSelectedVoicesRef.current.set(index, voice);
    }
    // #region debug-point A:text-profile
    reportSpeechDebug('A', 'useSpeech.ts:getPostText', 'Prepared post text for speech', {
      index,
      floor: post.floor,
      contentLength: contentText.length,
      fullTextLength: text.length,
      contentHead: contentText.slice(0, 80),
      contentTail: contentText.slice(-80),
      hasQuote: contentText.includes('引用'),
      voice,
    });
    // #endregion
    return { text, voice };
  }, [showClientSignature, autoSwitchVoice, mimoVoice, mimoRandomVoiceIds]);

  const prefetchUpcomingFloors = useCallback((currentIndex: number) => {
    const gen = fetchGenerationRef.current;
    for (let offset = 1; offset <= 5; offset++) {
      const targetIndex = currentIndex + offset;
      const info = getPostText(targetIndex);
      if (!info) continue;
      const cacheKey = `${targetIndex}:${info.voice}`;
      if (audioCacheRef.current.has(cacheKey)) continue;
      preSelectedVoicesRef.current.set(targetIndex, info.voice);
      const voice = info.voice;
      const text = info.text;
      // #region debug-point C:prefetch-start
      reportSpeechDebug('C', 'useSpeech.ts:prefetch:start', 'MiMo prefetch start', {
        currentIndex,
        targetIndex,
        cacheKey,
        generation: gen,
        textLength: text.length,
        voice,
      });
      // #endregion
      void fetchMiMoAudio(text, voice).then((blobUrl) => {
        if (fetchGenerationRef.current !== gen) {
          URL.revokeObjectURL(blobUrl);
          // #region debug-point C:prefetch-stale
          reportSpeechDebug('C', 'useSpeech.ts:prefetch:stale', 'MiMo prefetch dropped due to generation mismatch', {
            currentIndex,
            targetIndex,
            cacheKey,
            generation: gen,
            latestGeneration: fetchGenerationRef.current,
          });
          // #endregion
          return;
        }
        audioCacheRef.current.set(cacheKey, blobUrl);
        // #region debug-point C:prefetch-success
        reportSpeechDebug('C', 'useSpeech.ts:prefetch:success', 'MiMo prefetch cached', {
          currentIndex,
          targetIndex,
          cacheKey,
          cacheSize: audioCacheRef.current.size,
        });
        // #endregion
      }).catch(() => {});
    }
  }, [getPostText]);

  const speakPost = useCallback(async (index: number) => {
    if (index >= postsRef.current.length) return;

    const sessionId = playbackSessionRef.current;

    try {
      if (engine === 'mimo-tts') {
        const info = getPostText(index);
        if (!info) return;

        try {
          const cacheKey = `${index}:${info.voice}`;
          let blobUrl = audioCacheRef.current.get(cacheKey);
          // #region debug-point A:cache-check
          reportSpeechDebug('A', 'useSpeech.ts:speakPost:cache-check', 'MiMo cache lookup', {
            index,
            sessionId,
            cacheKey,
            cacheHit: !!blobUrl,
            cacheSize: audioCacheRef.current.size,
            voice: info.voice,
          });
          // #endregion
          if (blobUrl) {
            audioCacheRef.current.delete(cacheKey);
          } else {
            blobUrl = await fetchMiMoAudio(info.text, info.voice);
          }
          preSelectedVoicesRef.current.delete(index);

          if (playbackSessionRef.current !== sessionId) return;

          prefetchUpcomingFloors(index);
          // #region debug-point D:play-audio-start
          reportSpeechDebug('D', 'useSpeech.ts:speakPost:play', 'Start playing MiMo audio', {
            index,
            sessionId,
            cacheKey,
            voice: info.voice,
          });
          // #endregion
          let playbackCompleted = false;
          let playbackAttempt = 0;
          let playbackUrl: string = blobUrl;
          while (!playbackCompleted) {
            try {
              await playAudioUrl(playbackUrl);
              playbackCompleted = true;
            } catch (error) {
              const recoverable = isRecoverableMiMoPlaybackError(error);
              // #region debug-point E:mimo-playback-attempt-fail
              reportSpeechDebug('E', 'useSpeech.ts:speakPost:playback-attempt', 'MiMo playback attempt failed', {
                index,
                sessionId,
                cacheKey,
                voice: info.voice,
                playbackAttempt,
                recoverable,
                error: error instanceof Error ? error.message : String(error),
              });
              // #endregion
              if (!recoverable || playbackAttempt >= MIMO_PLAYBACK_RETRY_COUNT) {
                throw error;
              }
              playbackAttempt += 1;
              playbackUrl = await fetchMiMoAudio(info.text, info.voice);
              // #region debug-point D:mimo-playback-retry
              reportSpeechDebug('D', 'useSpeech.ts:speakPost:playback-retry', 'Retry MiMo playback after watchdog failure', {
                index,
                sessionId,
                cacheKey,
                voice: info.voice,
                playbackAttempt,
              });
              // #endregion
            }
          }
        } catch (error) {
          if (IS_NATIVE_APP) throw error;
          setTtsHelpMessage(error instanceof Error && error.message.includes('MIMO_API_KEY')
            ? 'MiMo 未配置 API Key，PC 预览已临时改用浏览器内置语音。'
            : 'MiMo 语音暂时不可用，PC 预览已临时改用浏览器内置语音。');
          if (playbackSessionRef.current !== sessionId) return;
          await speakNative(info.text);
        }
      } else if (IS_ANDROID_APP) {
        const post = postsRef.current[index];
        const floorText = post.floor ? `第${post.floor}楼` : `第${index + 1}楼`;
        const contentText = extractReadableTextFromPostHtml(post.content, showClientSignature);
        const fullText = contentText ? `${floorText}。${contentText}` : floorText;
        const androidVoicePool = androidVoices.filter((voice) => androidRandomVoiceIds.includes(voice.id));
        const androidVoiceToUse = autoSwitchVoice && androidVoicePool.length > 0
          ? androidVoicePool[Math.floor(Math.random() * androidVoicePool.length)].id
          : undefined;
        if (playbackSessionRef.current !== sessionId) return;
        await speakAndroidNative(fullText, androidVoiceToUse);
      } else {
        const post = postsRef.current[index];
        const floorText = post.floor ? `第${post.floor}楼` : `第${index + 1}楼`;
        const contentText = extractReadableTextFromPostHtml(post.content, showClientSignature);
        const fullText = contentText ? `${floorText}。${contentText}` : floorText;
        if (playbackSessionRef.current !== sessionId) return;
        if (engine === 'native' || IS_NATIVE_APP) {
          await speakNative(fullText);
        } else {
          try {
            await speakEdgeTTS(fullText);
          } catch (error) {
            setTtsHelpMessage('Edge TTS 暂时不可用，PC 预览已临时改用浏览器内置语音。');
            if (playbackSessionRef.current !== sessionId) return;
            await speakNative(fullText);
          }
        }
      }

      if (stateRef.current === 'playing' && playbackSessionRef.current === sessionId) {
        const nextIndex = index + 1;
        // #region debug-point D:advance
        reportSpeechDebug('D', 'useSpeech.ts:speakPost:advance', 'Advance to next post', {
          index,
          nextIndex,
          sessionId,
        });
        // #endregion
        setCurrentPostIndex(nextIndex);
      }
    } catch (error) {
      if (
        engine === 'mimo-tts'
        && isRecoverableMiMoPlaybackError(error)
        && stateRef.current === 'playing'
        && playbackSessionRef.current === sessionId
      ) {
        const nextIndex = index + 1;
        // #region debug-point E:mimo-skip-stalled-post
        reportSpeechDebug('E', 'useSpeech.ts:speakPost:skip', 'Skip stalled MiMo post and continue', {
          index,
          nextIndex,
          sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
        // #endregion
        setCurrentPostIndex(nextIndex);
        return;
      }
      // #region debug-point E:speak-fail
      reportSpeechDebug('E', 'useSpeech.ts:speakPost:error', 'Speak post failed', {
        index,
        sessionId,
        engine,
        error: error instanceof Error ? error.message : String(error),
      });
      // #endregion
      stop();
    }
  }, [engine, showClientSignature, autoSwitchVoice, androidVoices, androidRandomVoiceIds, mimoVoice, getPostText, prefetchUpcomingFloors, playAudioUrl, speakAndroidNative, speakNative, speakEdgeTTS, stop]);

  useEffect(() => {
    console.log('useSpeech useEffect triggered:', { state, waitingNextPage, currentPostIndex, postsLength: posts.length, playbackCycle });
    if (state !== 'playing') return;
    if (waitingNextPage) return;
    if (currentPostIndex < 0 || currentPostIndex >= posts.length) return;

    console.log('Calling speakPost with index:', currentPostIndex);
    speakPost(currentPostIndex);
  }, [currentPostIndex, state, waitingNextPage, posts.length, speakPost, playbackCycle]);

  const play = useCallback(() => {
    if (IS_ANDROID_APP) {
      if (nativeAvailabilityRef.current === false) {
        setTtsHelpMessage((current) => current || '当前设备未启用系统 TTS 引擎，请先安装或启用后再试。');
        return;
      }
      void SpeechSynthesis.cancel().catch(() => {});
      resolveNativeSpeech();
    } else {
      speechSynthesis.cancel();
    }
    stateRef.current = 'playing';
    playbackSessionRef.current += 1;
    setTtsHelpMessage(null);
    setState('playing');
    setWaitingNextPage(false);
    nextPageTargetRef.current = null;
    setPlaybackCycle((cycle) => cycle + 1);
    setCurrentPostIndex(prev => prev < 0 ? 0 : prev);
  }, [resolveNativeSpeech]);

  const playFromIndex = useCallback((index: number) => {
    if (IS_ANDROID_APP) {
      if (nativeAvailabilityRef.current === false) {
        setTtsHelpMessage((current) => current || '当前设备未启用系统 TTS 引擎，请先安装或启用后再试。');
        return;
      }
      void SpeechSynthesis.cancel().catch(() => {});
      resolveNativeSpeech();
    } else {
      speechSynthesis.cancel();
    }
    stateRef.current = 'playing';
    playbackSessionRef.current += 1;
    setState('playing');
    setWaitingNextPage(false);
    nextPageTargetRef.current = null;
    setPlaybackCycle((cycle) => cycle + 1);
    setCurrentPostIndex(Math.max(0, index));
  }, [resolveNativeSpeech]);

  const pause = useCallback(() => {
    if (IS_ANDROID_APP) {
      void SpeechSynthesis.pause().catch(() => {});
    } else if (engine === 'native' || IS_NATIVE_APP) {
      speechSynthesis.pause();
    } else if (audioRef.current) {
      audioRef.current.pause();
    }
    stateRef.current = 'paused';
    setState('paused');
  }, [engine]);

  const resume = useCallback(() => {
    if (IS_ANDROID_APP) {
      void SpeechSynthesis.resume().catch(() => {});
    } else if (engine === 'native' || IS_NATIVE_APP) {
      speechSynthesis.resume();
    } else if (audioRef.current) {
      audioRef.current.play();
    }
    stateRef.current = 'playing';
    playbackSessionRef.current += 1;
    setState('playing');
    setPlaybackCycle((cycle) => cycle + 1);
  }, [engine]);

  const openTtsInstall = useCallback(async () => {
    if (!IS_ANDROID_APP) return;
    try {
      await AndroidTtsInstaller.openInstall();
    } catch {
      setTtsHelpMessage('请在系统设置中启用文本转语音（TTS）引擎，然后返回应用重试。');
    }
  }, []);

  const dismissTtsHelp = useCallback(() => {
    setTtsHelpMessage(null);
  }, []);

  return {
    state,
    currentPostIndex,
    waitingNextPage,
    engine,
    ttsAvailable,
    ttsHelpMessage,
    play,
    playFromIndex,
    pause,
    resume,
    stop,
    openTtsInstall,
    dismissTtsHelp,
  };
}
