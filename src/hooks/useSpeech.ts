import { useState, useRef, useCallback, useEffect } from 'react';
import { Capacitor, CapacitorHttp, type PluginListenerHandle } from '@capacitor/core';
import { SpeechSynthesis } from '@capgo/capacitor-speech-synthesis';
import { TextToSpeech as AndroidTtsInstaller } from '@capacitor-community/text-to-speech';
import type { Post } from '../types';
import { useSpeechSettings, MIMO_VOICES } from '../contexts/SpeechSettingsContext';
import { extractReadableTextFromPostHtml } from '../utils/postContent';

type SpeechState = 'idle' | 'playing' | 'paused';
const IS_NATIVE_APP = ['android', 'ios'].includes(Capacitor.getPlatform());
const IS_ANDROID_APP = Capacitor.getPlatform() === 'android';

function getChineseVoice(): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices();
  return voices.find(v => v.lang.startsWith('zh-CN'))
    || voices.find(v => v.lang.startsWith('zh'))
    || null;
}

async function fetchMiMoAudio(text: string, voice: string): Promise<string> {
  if (IS_ANDROID_APP) {
    const mimoApiKey = import.meta.env.VITE_MIMO_API_KEY;
    if (!mimoApiKey) throw new Error('VITE_MIMO_API_KEY not configured');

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
      connectTimeout: 30000,
      readTimeout: 30000,
    });

    const audioData = (response.data as any)?.choices?.[0]?.message?.audio?.data;
    if (!audioData) throw new Error('No audio data in MiMo response');

    const binaryStr = atob(audioData);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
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
  const { engine, androidVoiceId, androidVoices, mimoVoice, autoSwitchVoice } = useSpeechSettings();
  const stateRef = useRef(state);
  const indexRef = useRef(currentPostIndex);
  const postsRef = useRef(posts);
  const audioRef = useRef<HTMLAudioElement | null>(null);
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

  const speakNative = useCallback((text: string): Promise<void> => {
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
      speechSynthesis.speak(utterance);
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

    return new Promise<void>(async (resolve, reject) => {
      nativeSpeechPromiseRef.current = {
        utteranceId: null,
        resolve,
        reject,
      };

      try {
        const result = await SpeechSynthesis.speak({
          text,
          language: 'zh-CN',
          voiceId: selectedVoiceId || undefined,
          rate: 1.05,
          pitch: 1,
          volume: 1,
          queueStrategy: 'Flush',
        });
        currentUtteranceIdRef.current = result.utteranceId;
        if (nativeSpeechPromiseRef.current) {
          nativeSpeechPromiseRef.current.utteranceId = result.utteranceId;
        }
        setTtsHelpMessage(null);
      } catch (error) {
        nativeSpeechPromiseRef.current = null;
        currentUtteranceIdRef.current = null;
        reject(error);
      }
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
      audio.play();
    });
  }, []);

  const playAudioUrl = useCallback((audioUrl: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const audio = new Audio(audioUrl);
      audioRef.current = audio;
      currentBlobUrlRef.current = audioUrl;
      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        audioRef.current = null;
        currentBlobUrlRef.current = null;
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(audioUrl);
        audioRef.current = null;
        currentBlobUrlRef.current = null;
        reject(new Error('Audio playback failed'));
      };
      audio.play();
    });
  }, []);

  const getPostText = useCallback((index: number): { text: string; voice: string } | null => {
    const currentPosts = postsRef.current;
    if (index < 0 || index >= currentPosts.length) return null;
    const post = currentPosts[index];
    const floorText = post.floor ? `第${post.floor}楼` : `第${index + 1}楼`;
    const contentText = extractReadableTextFromPostHtml(post.content, showClientSignature);
    const text = contentText ? `${floorText}。${contentText}` : floorText;
    const voice = autoSwitchVoice
      ? MIMO_VOICES[Math.floor(Math.random() * MIMO_VOICES.length)].id
      : mimoVoice;
    return { text, voice };
  }, [showClientSignature, autoSwitchVoice, mimoVoice]);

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
      void fetchMiMoAudio(text, voice).then((blobUrl) => {
        if (fetchGenerationRef.current !== gen) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        audioCacheRef.current.set(cacheKey, blobUrl);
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

        const cacheKey = `${index}:${info.voice}`;
        let blobUrl = audioCacheRef.current.get(cacheKey);
        if (blobUrl) {
          audioCacheRef.current.delete(cacheKey);
        } else {
          preSelectedVoicesRef.current.delete(index);
          blobUrl = await fetchMiMoAudio(info.text, info.voice);
        }

        if (playbackSessionRef.current !== sessionId) return;

        prefetchUpcomingFloors(index);
        await playAudioUrl(blobUrl);
      } else if (IS_ANDROID_APP) {
        const post = postsRef.current[index];
        const floorText = post.floor ? `第${post.floor}楼` : `第${index + 1}楼`;
        const contentText = extractReadableTextFromPostHtml(post.content, showClientSignature);
        const fullText = contentText ? `${floorText}。${contentText}` : floorText;
        const androidVoiceToUse = autoSwitchVoice && androidVoices.length > 1
          ? androidVoices[Math.floor(Math.random() * androidVoices.length)].id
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
          await speakEdgeTTS(fullText);
        }
      }

      if (stateRef.current === 'playing' && playbackSessionRef.current === sessionId) {
        const nextIndex = index + 1;
        setCurrentPostIndex(nextIndex);
      }
    } catch {
      stop();
    }
  }, [engine, showClientSignature, autoSwitchVoice, androidVoices, mimoVoice, getPostText, prefetchUpcomingFloors, playAudioUrl, speakAndroidNative, speakNative, speakEdgeTTS, stop]);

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
