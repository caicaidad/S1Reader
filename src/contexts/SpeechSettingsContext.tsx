import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { SpeechSynthesis, type VoiceInfo } from '@capgo/capacitor-speech-synthesis';

type SpeechEngine = 'native' | 'edge-tts' | 'mimo-tts';
const SPEECH_ENGINE_KEY = 'speech-engine';
const ANDROID_VOICE_KEY = 'android-tts-voice';
const MIMO_VOICE_KEY = 'mimo-tts-voice';
const AUTO_SWITCH_VOICE_KEY = 'auto-switch-voice';
const MIMO_RANDOM_VOICE_IDS_KEY = 'mimo-random-voice-ids';
const ANDROID_RANDOM_VOICE_IDS_KEY = 'android-random-voice-ids';

export const MIMO_VOICES = [
  { id: '冰糖', name: '冰糖', lang: '中文', gender: '女' },
  { id: '茉莉', name: '茉莉', lang: '中文', gender: '女' },
  { id: '苏打', name: '苏打', lang: '中文', gender: '男' },
  { id: '白桦', name: '白桦', lang: '中文', gender: '男' },
  { id: 'Mia', name: 'Mia', lang: '英文', gender: '女' },
  { id: 'Chloe', name: 'Chloe', lang: '英文', gender: '女' },
  { id: 'Milo', name: 'Milo', lang: '英文', gender: '男' },
  { id: 'Dean', name: 'Dean', lang: '英文', gender: '男' },
] as const;

interface SpeechSettingsContextType {
  engine: SpeechEngine;
  setEngine: (engine: SpeechEngine) => void;
  androidVoiceId: string | null;
  setAndroidVoiceId: (voiceId: string | null) => void;
  androidVoices: VoiceInfo[];
  androidVoicesLoading: boolean;
  refreshAndroidVoices: () => Promise<void>;
  mimoVoice: string;
  setMimoVoice: (voice: string) => void;
  autoSwitchVoice: boolean;
  setAutoSwitchVoice: (value: boolean) => void;
  mimoRandomVoiceIds: string[];
  setMimoRandomVoiceIds: (voiceIds: string[]) => void;
  androidRandomVoiceIds: string[];
  setAndroidRandomVoiceIds: (voiceIds: string[]) => void;
}

const SpeechSettingsContext = createContext<SpeechSettingsContextType>({
  engine: 'native',
  setEngine: () => {},
  androidVoiceId: null,
  setAndroidVoiceId: () => {},
  androidVoices: [],
  androidVoicesLoading: false,
  refreshAndroidVoices: async () => {},
  mimoVoice: '冰糖',
  setMimoVoice: () => {},
  autoSwitchVoice: false,
  setAutoSwitchVoice: () => {},
  mimoRandomVoiceIds: [],
  setMimoRandomVoiceIds: () => {},
  androidRandomVoiceIds: [],
  setAndroidRandomVoiceIds: () => {},
});

const IS_ANDROID_APP = Capacitor.getPlatform() === 'android';

function scoreAndroidVoice(voice: VoiceInfo): number {
  let score = 0;
  const name = voice.name.toLowerCase();

  if (voice.language.startsWith('zh-CN')) score += 40;
  else if (voice.language.startsWith('zh')) score += 20;

  if (voice.isNetworkConnectionRequired) score += 20;
  if (/google|xiaoxiao|xiaoyi|xiaoxuan|xiaoyan|晓晓|小艺|小萱|小燕|女/.test(name)) score += 30;
  if (/female/.test(name)) score += 10;

  return score;
}

function readStoredStringArray(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : null;
  } catch {
    return null;
  }
}

function writeStoredStringArray(key: string, values: string[]) {
  localStorage.setItem(key, JSON.stringify(Array.from(new Set(values))));
}

export function SpeechSettingsProvider({ children }: { children: ReactNode }) {
  const [engine, setEngine] = useState<SpeechEngine>(() => {
    const saved = localStorage.getItem(SPEECH_ENGINE_KEY);
    if (saved === 'edge-tts' || saved === 'mimo-tts') return saved;
    return 'native';
  });
  const [androidVoiceId, setAndroidVoiceIdState] = useState<string | null>(() => {
    if (!IS_ANDROID_APP) return null;
    return localStorage.getItem(ANDROID_VOICE_KEY) || null;
  });
  const [mimoVoice, setMimoVoiceState] = useState<string>(() => {
    return localStorage.getItem(MIMO_VOICE_KEY) || '冰糖';
  });
  const [autoSwitchVoice, setAutoSwitchVoiceState] = useState<boolean>(() => {
    return localStorage.getItem(AUTO_SWITCH_VOICE_KEY) === 'true';
  });
  const [mimoRandomVoiceIds, setMimoRandomVoiceIdsState] = useState<string[]>(() => {
    const validIds = new Set<string>(MIMO_VOICES.map((voice) => voice.id));
    const saved = readStoredStringArray(MIMO_RANDOM_VOICE_IDS_KEY);
    return saved ? saved.filter((id) => validIds.has(id)) : MIMO_VOICES.map((voice) => voice.id);
  });
  const [androidRandomVoiceIds, setAndroidRandomVoiceIdsState] = useState<string[]>(() => {
    if (!IS_ANDROID_APP) return [];
    return readStoredStringArray(ANDROID_RANDOM_VOICE_IDS_KEY) || [];
  });
  const [androidVoices, setAndroidVoices] = useState<VoiceInfo[]>([]);
  const [androidVoicesLoading, setAndroidVoicesLoading] = useState(IS_ANDROID_APP);

  const handleSetEngine = (newEngine: SpeechEngine) => {
    setEngine(newEngine);
    localStorage.setItem(SPEECH_ENGINE_KEY, newEngine);
  };

  const setAndroidVoiceId = useCallback((voiceId: string | null) => {
    setAndroidVoiceIdState(voiceId);
    if (voiceId) {
      localStorage.setItem(ANDROID_VOICE_KEY, voiceId);
    } else {
      localStorage.removeItem(ANDROID_VOICE_KEY);
    }
  }, []);

  const setMimoVoice = useCallback((voice: string) => {
    setMimoVoiceState(voice);
    localStorage.setItem(MIMO_VOICE_KEY, voice);
  }, []);

  const setAutoSwitchVoice = useCallback((value: boolean) => {
    setAutoSwitchVoiceState(value);
    localStorage.setItem(AUTO_SWITCH_VOICE_KEY, String(value));
  }, []);

  const setMimoRandomVoiceIds = useCallback((voiceIds: string[]) => {
    const validIds = new Set<string>(MIMO_VOICES.map((voice) => voice.id));
    const nextIds = voiceIds.filter((id) => validIds.has(id));
    setMimoRandomVoiceIdsState(nextIds);
    writeStoredStringArray(MIMO_RANDOM_VOICE_IDS_KEY, nextIds);
  }, []);

  const setAndroidRandomVoiceIds = useCallback((voiceIds: string[]) => {
    setAndroidRandomVoiceIdsState(voiceIds);
    writeStoredStringArray(ANDROID_RANDOM_VOICE_IDS_KEY, voiceIds);
  }, []);

  const refreshAndroidVoices = useCallback(async () => {
    if (!IS_ANDROID_APP) return;
    setAndroidVoicesLoading(true);
    try {
      await SpeechSynthesis.initialize();
      const { voices } = await SpeechSynthesis.getVoices();
      const chineseVoices = voices
        .filter((voice) => voice.language.startsWith('zh'))
        .sort((a, b) => scoreAndroidVoice(b) - scoreAndroidVoice(a) || a.name.localeCompare(b.name));

      setAndroidVoices(chineseVoices);
      setAndroidRandomVoiceIdsState((current) => {
        const validIds = new Set(chineseVoices.map((voice) => voice.id));
        const saved = readStoredStringArray(ANDROID_RANDOM_VOICE_IDS_KEY);
        const source = saved ?? current;
        const nextIds = source.length > 0
          ? source.filter((id) => validIds.has(id))
          : chineseVoices.map((voice) => voice.id);
        writeStoredStringArray(ANDROID_RANDOM_VOICE_IDS_KEY, nextIds);
        return nextIds;
      });
      setAndroidVoiceIdState((current) => {
        const nextId = chineseVoices.some((voice) => voice.id === current)
          ? current
          : chineseVoices[0]?.id || null;
        if (nextId) {
          localStorage.setItem(ANDROID_VOICE_KEY, nextId);
        } else {
          localStorage.removeItem(ANDROID_VOICE_KEY);
        }
        return nextId;
      });
    } catch {
      setAndroidVoices([]);
    } finally {
      setAndroidVoicesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!IS_ANDROID_APP) return;
    void refreshAndroidVoices();
  }, [refreshAndroidVoices]);

  const value = useMemo(() => ({
    engine,
    setEngine: handleSetEngine,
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
  }), [engine, androidVoiceId, setAndroidVoiceId, androidVoices, androidVoicesLoading, refreshAndroidVoices, mimoVoice, setMimoVoice, autoSwitchVoice, setAutoSwitchVoice, mimoRandomVoiceIds, setMimoRandomVoiceIds, androidRandomVoiceIds, setAndroidRandomVoiceIds]);

  return (
    <SpeechSettingsContext.Provider value={value}>
      {children}
    </SpeechSettingsContext.Provider>
  );
}

export function useSpeechSettings() {
  return useContext(SpeechSettingsContext);
}
