import { Capacitor, registerPlugin } from '@capacitor/core';

interface ScreenAwakePlugin {
  setEnabled(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
}

const nativeScreenAwake = registerPlugin<ScreenAwakePlugin>('ScreenAwake');

export async function setScreenAwakeEnabled(enabled: boolean) {
  if (Capacitor.getPlatform() !== 'android') return false;
  await nativeScreenAwake.setEnabled({ enabled });
  return true;
}
