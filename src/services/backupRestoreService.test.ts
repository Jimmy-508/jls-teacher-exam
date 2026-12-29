import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_STORAGE_ALLOWLIST,
  buildBackupFileName,
  createJlsBackup,
  parseAndValidateBackup,
  restoreJlsBackup,
  validateBackup,
} from './backupRestoreService';
import { LEARNING_RECORDS_STORAGE_KEY, createLearningRecord } from './learningEngine';
import { JLS_IMPORTED_QUESTION_BANK_STORAGE_KEY, JLS_ORPHANED_LEARNING_RECORDS_STORAGE_KEY } from './storageKeys';
import type { LearningRecord } from '../types/LearningRecord';
import { USER_SETTINGS_STORAGE_KEY, getUserSettings } from './userSettingsService';
import { DISPLAY_MODE_OPTIONS, FEEDBACK_COLOR_SCHEME_OPTIONS } from './appearanceService';
import { load, remove, save } from './storageService';
import type { JlsBackup } from '../types/JlsBackup';

vi.mock('./storageService', () => ({
  load: vi.fn(),
  remove: vi.fn(async () => undefined),
  save: vi.fn(async () => undefined),
}));

vi.mock('./questionBankStorageService', () => ({
  getActiveQuestions: vi.fn(async () => []),
}));

describe('backupRestoreService', () => {
  beforeEach(() => {
    vi.mocked(load).mockReset();
    vi.mocked(save).mockReset();
    vi.mocked(remove).mockReset();
  });

  it('creates backup from allowlisted keys and removes sensitive fields', async () => {
    vi.mocked(load).mockImplementation(async (key: string) => {
      if (key === USER_SETTINGS_STORAGE_KEY) {
        return { displayName: 'Jimmy', openAIApiKey: 'secret-key', nested: { token: 'abc', safe: true } };
      }

      return BACKUP_STORAGE_ALLOWLIST.includes(key as (typeof BACKUP_STORAGE_ALLOWLIST)[number])
        ? { value: key }
        : null;
    });

    const backup = await createJlsBackup(new Date('2026-07-12T10:35:00.000Z'));

    expect(backup.app).toBe('JLS');
    expect(backup.backupVersion).toBe(2);
    expect(backup.includesQuestionBank).toBe(false);
    expect(backup.questionBankIdentity?.algorithm).toBe('SHA-256');
    expect(backup.learningRecordQuestionIdentities).toEqual({});
    expect(backup.data.storage).not.toHaveProperty(JLS_IMPORTED_QUESTION_BANK_STORAGE_KEY);
    expect(JSON.stringify(backup)).not.toContain('openAIApiKey');
    expect(JSON.stringify(backup)).not.toContain('secret-key');
    expect(JSON.stringify(backup)).not.toContain('token');
  });

  it('validates restore input and rejects unsafe data', () => {
    expect(parseAndValidateBackup('{bad json').isValid).toBe(false);
    expect(validateBackup({ app: 'OTHER' }).isValid).toBe(false);
    expect(validateBackup({ ...createBackup(), backupVersion: 999 }).isValid).toBe(false);
    expect(
      validateBackup({
        ...createBackup(),
        data: { storage: { [JLS_IMPORTED_QUESTION_BANK_STORAGE_KEY]: { csvText: 'ID,題幹' } } },
      }).errors[0],
    ).toContain('題庫資料');
    expect(
      validateBackup({
        ...createBackup(),
        data: { storage: { [USER_SETTINGS_STORAGE_KEY]: { openAIApiKey: 'secret' } } },
      }).isValid,
    ).toBe(false);
  });

  it('restores allowlisted keys and rolls back on failure', async () => {
    const backup = createBackup({
      [USER_SETTINGS_STORAGE_KEY]: { displayName: 'Sophia' },
    });
    vi.mocked(load).mockResolvedValue({ displayName: 'Jimmy' });
    vi.mocked(save).mockRejectedValueOnce(new Error('write failed'));

    await expect(restoreJlsBackup(backup)).rejects.toThrow('write failed');

    expect(remove).toHaveBeenCalledWith(USER_SETTINGS_STORAGE_KEY);
    expect(save).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, { displayName: 'Jimmy' });
  });

  it('initializes totalWrongCount from wrongCount when restoring a legacy backup', async () => {
    const legacyRecord: LearningRecord = {
      ...createLearningRecord('q-legacy'),
      correctCount: 1,
      wrongCount: 3,
    };
    delete (legacyRecord as Partial<LearningRecord>).totalWrongCount;
    const backup = createBackup({
      [LEARNING_RECORDS_STORAGE_KEY]: { 'q-legacy': legacyRecord },
    });
    vi.mocked(load).mockResolvedValue(null);

    await restoreJlsBackup(backup);

    // 舊紀錄缺少 questionIdentity，還原對帳時會被隔離保存；
    // 隔離前 normalize 已把 totalWrongCount 以當下 wrongCount 補值，不弄壞紀錄。
    const isolatedCall = vi
      .mocked(save)
      .mock.calls.find(([key]) => key === JLS_ORPHANED_LEARNING_RECORDS_STORAGE_KEY);
    expect(isolatedCall).toBeDefined();
    const isolated = isolatedCall?.[1] as Array<{ record: LearningRecord }>;
    expect(isolated).toHaveLength(1);
    expect(isolated[0].record.questionId).toBe('q-legacy');
    expect(isolated[0].record.wrongCount).toBe(3);
    expect(isolated[0].record.totalWrongCount).toBe(3);
  });

  it('formats backup filename', () => {
    expect(buildBackupFileName(new Date('2026-07-12T10:35:00'))).toBe('JLS_backup_2026-07-12_103500.json');
  });

  it.each(['cosmic-black', 'dubai-gold'] as const)('backs up and restores every %s appearance without changing the backup schema', async (colorTheme) => {
    for (const mode of DISPLAY_MODE_OPTIONS) for (const feedback of FEEDBACK_COLOR_SCHEME_OPTIONS) {
      const settings = { displayName: 'Jimmy', colorTheme, displayMode: mode.value, feedbackColorScheme: feedback.value };
      vi.mocked(load).mockImplementation(async (key) => key === USER_SETTINGS_STORAGE_KEY ? settings : null);
      const backup = await createJlsBackup();
      expect(backup.backupVersion).toBe(2);
      expect(validateBackup(backup).isValid).toBe(true);
      expect(backup.data.storage[USER_SETTINGS_STORAGE_KEY]).toEqual(settings);
      await restoreJlsBackup(backup);
      expect(save).toHaveBeenLastCalledWith(USER_SETTINGS_STORAGE_KEY, settings);
      await expect(getUserSettings()).resolves.toMatchObject(settings);
    }
  });

  it.each(['light', 'dark', 'system'] as const)('backs up and restores %s without changing the backup version or key', async (displayMode) => {
    const settings = { displayName: 'Jimmy', colorTheme: 'aurora', feedbackColorScheme: 'colorblind-blue-orange', displayMode };
    vi.mocked(load).mockImplementation(async (key) => key === USER_SETTINGS_STORAGE_KEY ? settings : null);
    const backup = await createJlsBackup();
    expect(backup.backupVersion).toBe(2);
    expect(backup.data.storage[USER_SETTINGS_STORAGE_KEY]).toEqual(settings);
    expect(validateBackup(backup).isValid).toBe(true);
    await restoreJlsBackup(backup);
    expect(save).toHaveBeenCalledWith(USER_SETTINGS_STORAGE_KEY, settings);
  });

  it.each([1, 2] as const)('restores a version %s legacy appearance with light mode fallback', async (backupVersion) => {
    const settings = { displayName: 'Jimmy', colorTheme: 'warm-sand', feedbackColorScheme: 'standard' };
    const backup = { ...createBackup({ [USER_SETTINGS_STORAGE_KEY]: settings }), backupVersion };
    vi.mocked(load).mockResolvedValue(settings);
    await restoreJlsBackup(backup);
    expect(save).toHaveBeenCalledWith(USER_SETTINGS_STORAGE_KEY, settings);
    await expect(getUserSettings()).resolves.toMatchObject({ ...settings, displayMode: 'light' });
  });
});

function createBackup(storage: Record<string, unknown> = {}): JlsBackup {
  return {
    app: 'JLS',
    appVersion: '4.2.0',
    backupVersion: 2,
    createdAt: '2026-07-12T10:35:00.000Z',
    includesQuestionBank: false,
    questionBankIdentity: {
      algorithm: 'SHA-256',
      identityVersion: 1,
      fingerprint: '',
      questionCount: 0,
      generatedAt: '2026-07-12T10:35:00.000Z',
    },
    learningRecordQuestionIdentities: {},
    data: { storage },
  };
}
