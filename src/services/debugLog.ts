import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface DebugLogEvent {
  sessionId: string;
  runId: string;
  hypothesisId: string;
  location: string;
  msg: string;
  data?: Record<string, unknown>;
  ts: number;
}

const IS_ANDROID_APP = Capacitor.getPlatform() === 'android';
const MIMO_LOG_DIRECTORY = 'speech-debug';
const MIMO_LOG_FILE_NAME = 'mimo-playback-hang.ndjson';
const MIMO_EXPORT_DIRECTORY = 'speech-debug-export';

export const MIMO_LOCAL_LOG_RELATIVE_PATH = `${MIMO_LOG_DIRECTORY}/${MIMO_LOG_FILE_NAME}`;
export const MIMO_LOCAL_LOG_DISPLAY_PATH = `Documents/${MIMO_LOCAL_LOG_RELATIVE_PATH}`;

let ensureLogDirectoryPromise: Promise<void> | null = null;
let appendQueue: Promise<void> = Promise.resolve();

function formatExportTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

async function ensureMimoLogDirectory(): Promise<void> {
  if (!IS_ANDROID_APP) return;
  if (!ensureLogDirectoryPromise) {
    ensureLogDirectoryPromise = Filesystem.mkdir({
      path: MIMO_LOG_DIRECTORY,
      directory: Directory.Documents,
      recursive: true,
    }).then(() => undefined).catch((error) => {
      ensureLogDirectoryPromise = null;
      throw error;
    });
  }
  await ensureLogDirectoryPromise;
}

export function persistSpeechDebugLocally(event: DebugLogEvent): void {
  if (!IS_ANDROID_APP) return;

  const line = `${JSON.stringify(event)}\n`;
  appendQueue = appendQueue
    .catch(() => {})
    .then(async () => {
      await ensureMimoLogDirectory();
      await Filesystem.appendFile({
        path: MIMO_LOCAL_LOG_RELATIVE_PATH,
        directory: Directory.Documents,
        data: line,
        encoding: Encoding.UTF8,
      });
    });

  void appendQueue.catch(() => {});
}

async function readMimoLocalLog(): Promise<string> {
  await ensureMimoLogDirectory();
  const result = await Filesystem.readFile({
    path: MIMO_LOCAL_LOG_RELATIVE_PATH,
    directory: Directory.Documents,
    encoding: Encoding.UTF8,
  });
  const content = typeof result.data === 'string' ? result.data : '';
  if (!content.trim()) {
    throw new Error('当前还没有可导出的 MiMo 调试日志，请先复现一次问题。');
  }
  return content;
}

export async function exportMimoPlaybackDebugLog(): Promise<{
  fileUri: string;
  exportedCachePath: string;
  sourcePath: string;
}> {
  if (!IS_ANDROID_APP) {
    throw new Error('当前仅支持在 Android 真机中导出本地调试日志。');
  }

  const content = await readMimoLocalLog();
  const exportFileName = `mimo-playback-hang-${formatExportTimestamp(new Date())}.ndjson`;
  const exportPath = `${MIMO_EXPORT_DIRECTORY}/${exportFileName}`;

  await Filesystem.writeFile({
    path: exportPath,
    directory: Directory.Cache,
    data: content,
    encoding: Encoding.UTF8,
    recursive: true,
  });

  const { uri } = await Filesystem.getUri({
    path: exportPath,
    directory: Directory.Cache,
  });

  const { value: canShare } = await Share.canShare();
  if (!canShare) {
    throw new Error('当前设备不支持系统分享，请稍后重试。');
  }

  await Share.share({
    title: 'S1Reader MiMo 调试日志',
    text: `请把这个日志文件发给开发者。原始日志位于 ${MIMO_LOCAL_LOG_DISPLAY_PATH}`,
    files: [uri],
    dialogTitle: '导出 MiMo 调试日志',
  });

  return {
    fileUri: uri,
    exportedCachePath: `Cache/${exportPath}`,
    sourcePath: MIMO_LOCAL_LOG_DISPLAY_PATH,
  };
}

export async function clearMimoPlaybackDebugLog(): Promise<void> {
  if (!IS_ANDROID_APP) {
    throw new Error('当前仅支持在 Android 真机中清空本地调试日志。');
  }

  await appendQueue.catch(() => {});
  try {
    await Filesystem.deleteFile({
      path: MIMO_LOCAL_LOG_RELATIVE_PATH,
      directory: Directory.Documents,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/does not exist|not found|No such file/i.test(message)) {
      throw error;
    }
  }
}
