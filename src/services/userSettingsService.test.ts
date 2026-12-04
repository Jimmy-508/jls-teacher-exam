import { describe, expect, it, vi } from 'vitest';
import { load, save } from './storageService';
import { COLOR_THEME_OPTIONS, DISPLAY_MODE_OPTIONS, FEEDBACK_COLOR_SCHEME_OPTIONS } from './appearanceService';
import { DEFAULT_DISPLAY_NAME, USER_SETTINGS_STORAGE_KEY, getUserSettings, saveUserSettings } from './userSettingsService';

vi.mock('./storageService', () => ({
  load: vi.fn(),
  save: vi.fn(async () => undefined),
}));

describe('userSettingsService', () => {
  it('round trips all 60 theme/mode/feedback settings without adding storage keys', async () => {
    for (const theme of COLOR_THEME_OPTIONS) for (const mode of DISPLAY_MODE_OPTIONS) for (const feedback of FEEDBACK_COLOR_SCHEME_OPTIONS) {
      const settings = { displayName: 'Jimmy', colorTheme: theme.value, displayMode: mode.value, feedbackColorScheme: feedback.value };
      vi.mocked(load).mockResolvedValue(settings);
      await expect(getUserSettings()).resolves.toMatchObject(settings);
      await saveUserSettings(settings);
      expect(save).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, expect.objectContaining(settings));
    }
  });
  it('uses Jarvis and default appearance when no settings have been saved', async () => {
    vi.mocked(load).mockResolvedValue(null);

    await expect(getUserSettings()).resolves.toMatchObject({
      displayName: DEFAULT_DISPLAY_NAME,
      colorTheme: 'classic-green',
      feedbackColorScheme: 'standard',
      displayMode: 'light',
    });
  });

  it('keeps a saved custom display name and appearance settings', async () => {
    vi.mocked(load).mockResolvedValue({
      displayName: 'Sophia',
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'starry-blue',
      feedbackColorScheme: 'colorblind-blue-orange',
      displayMode: 'light',
    });

    await expect(getUserSettings()).resolves.toMatchObject({
      displayName: 'Sophia',
      colorTheme: 'starry-blue',
      feedbackColorScheme: 'colorblind-blue-orange',
      displayMode: 'light',
    });
  });

  it('falls back to Jarvis and default appearance for legacy settings', async () => {
    vi.mocked(load).mockResolvedValue({ displayName: '   ', aiProvider: 'mock', openAIApiKey: '' });

    await expect(getUserSettings()).resolves.toMatchObject({
      displayName: DEFAULT_DISPLAY_NAME,
      colorTheme: 'classic-green',
      feedbackColorScheme: 'standard',
      displayMode: 'light',
    });
  });

  it('saves selected provider, API key, and appearance settings through StorageService', async () => {
    await saveUserSettings({
      displayName: 'Jimmy',
      aiProvider: 'openai',
      openAIApiKey: ' test-key ',
      colorTheme: 'tech-purple',
      feedbackColorScheme: 'colorblind-blue-orange',
      displayMode: 'light',
    });

    expect(vi.mocked(save)).toHaveBeenCalledWith(USER_SETTINGS_STORAGE_KEY, {
      displayName: 'Jimmy',
      aiProvider: 'openai',
      openAIApiKey: 'test-key',
      colorTheme: 'tech-purple',
      feedbackColorScheme: 'colorblind-blue-orange',
      displayMode: 'light',
    });
  });

  it('can save a display-name change while preserving saved appearance fields', async () => {
    await saveUserSettings({
      displayName: 'Jimmy',
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'warm-sand',
      feedbackColorScheme: 'colorblind-blue-orange',
      displayMode: 'light',
    });

    expect(vi.mocked(save)).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, {
      displayName: 'Jimmy',
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'warm-sand',
      feedbackColorScheme: 'colorblind-blue-orange',
      displayMode: 'light',
    });
  });

  it('can save an appearance change while preserving the saved display name', async () => {
    await saveUserSettings({
      displayName: 'Sophia',
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'sakura-pink',
      feedbackColorScheme: 'standard',
      displayMode: 'light',
    });

    expect(vi.mocked(save)).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, {
      displayName: 'Sophia',
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'sakura-pink',
      feedbackColorScheme: 'standard',
      displayMode: 'light',
    });
  });

  it('saves Jarvis and default appearance instead of blank or invalid settings', async () => {
    await saveUserSettings({
      displayName: '   ',
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'not-real' as never,
      feedbackColorScheme: 'not-real' as never,
    });

    expect(vi.mocked(save)).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, {
      displayName: DEFAULT_DISPLAY_NAME,
      aiProvider: 'mock',
      openAIApiKey: '',
      colorTheme: 'classic-green',
      feedbackColorScheme: 'standard',
      displayMode: 'light',
    });
  });

  it.each(['dark', 'system'] as const)('reads and saves the %s preference with the same storage key', async (displayMode) => {
    const settings = { displayName: 'Jimmy', colorTheme: 'aurora' as const, feedbackColorScheme: 'standard' as const, displayMode };
    vi.mocked(load).mockResolvedValue(settings);
    await expect(getUserSettings()).resolves.toMatchObject(settings);
    await saveUserSettings(settings);
    expect(save).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, expect.objectContaining(settings));
  });

  it('adds light mode without changing a legacy theme or feedback selection', async () => {
    vi.mocked(load).mockResolvedValue({ displayName: 'Jimmy', colorTheme: 'aurora', feedbackColorScheme: 'colorblind-blue-orange' });
    await expect(getUserSettings()).resolves.toMatchObject({ colorTheme: 'aurora', feedbackColorScheme: 'colorblind-blue-orange', displayMode: 'light' });
  });

  it('safely reads malformed JSON and invalid display mode without overwriting saved data', async () => {
    vi.mocked(load).mockRejectedValueOnce(new SyntaxError('Unexpected token'));
    await expect(getUserSettings()).resolves.toMatchObject({ displayMode: 'light' });
    vi.mocked(load).mockResolvedValue({ displayName: 'Jimmy', displayMode: 'automatic', colorTheme: 'tech-purple' });
    await expect(getUserSettings()).resolves.toMatchObject({ displayMode: 'light', colorTheme: 'tech-purple' });
  });
});
