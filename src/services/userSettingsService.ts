import { normalizeAppearanceSettings } from './appearanceService';
import { load, save } from './storageService';
import type { UserSettings } from '../types/UserSettings';

export const USER_SETTINGS_STORAGE_KEY = 'jls.userSettings.v1';
export const DEFAULT_DISPLAY_NAME = 'Jarvis';

export async function getUserSettings(): Promise<UserSettings> {
  let settings: UserSettings | null;
  try {
    const stored = await load<UserSettings>(USER_SETTINGS_STORAGE_KEY);
    settings = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    settings = null;
  }

  const appearanceSettings = normalizeAppearanceSettings(settings ?? undefined);

  return {
    ...settings,
    displayName: normalizeDisplayName(settings?.displayName),
    aiProvider: settings?.aiProvider ?? 'mock',
    openAIApiKey: settings?.openAIApiKey?.trim() ?? '',
    colorTheme: appearanceSettings.colorTheme,
    feedbackColorScheme: appearanceSettings.feedbackColorScheme,
    displayMode: appearanceSettings.displayMode,
  };
}

export async function saveUserSettings(settings: UserSettings): Promise<void> {
  const appearanceSettings = normalizeAppearanceSettings(settings ?? undefined);

  await save<UserSettings>(USER_SETTINGS_STORAGE_KEY, {
    displayName: normalizeDisplayName(settings.displayName),
    aiProvider: settings.aiProvider ?? 'mock',
    openAIApiKey: settings.openAIApiKey?.trim() ?? '',
    colorTheme: appearanceSettings.colorTheme,
    feedbackColorScheme: appearanceSettings.feedbackColorScheme,
    displayMode: appearanceSettings.displayMode,
  });
}

export async function getDisplayName(): Promise<string> {
  const settings = await getUserSettings();
  return settings.displayName.trim() || DEFAULT_DISPLAY_NAME;
}

function normalizeDisplayName(value: string | undefined): string {
  return value?.trim() || DEFAULT_DISPLAY_NAME;
}
