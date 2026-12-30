import { describe, expect, it, vi } from 'vitest';
import { createSettingsStore, LOCALE_STORAGE_KEY, parseLocale, parseThemePreference, THEME_STORAGE_KEY } from './settings';

const memory = (seed: Record<string, string> = {}) => {
  const values = new Map(Object.entries(seed));
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, values };
};

describe('화면 설정', () => {
  it('기본값은 기기 설정과 한국어이고, 저장된 값을 복원한다', () => {
    expect(createSettingsStore(memory(), () => {}).get()).toEqual({ theme: 'system', locale: 'ko' });
    const restored = createSettingsStore(memory({ [THEME_STORAGE_KEY]: 'dark', [LOCALE_STORAGE_KEY]: 'ja' }), () => {});
    expect(restored.get()).toEqual({ theme: 'dark', locale: 'ja' });
  });

  it('잘못 저장된 값은 무시한다', () => {
    expect(parseThemePreference('blue')).toBeNull();
    expect(parseLocale('fr')).toBeNull();
    expect(createSettingsStore(memory({ [THEME_STORAGE_KEY]: 'blue', [LOCALE_STORAGE_KEY]: 'fr' }), () => {}).get()).toEqual({ theme: 'system', locale: 'ko' });
  });

  it.each(['zh', 'zh-Hant'] as const)('%s 선택을 저장하고 다음 실행에서 복원한다', (locale) => {
    const store = memory();
    const settings = createSettingsStore(store, () => {});
    settings.setLocale(locale);
    expect(store.values.get(LOCALE_STORAGE_KEY)).toBe(locale);
    expect(createSettingsStore(store, () => {}).get().locale).toBe(locale);
  });

  it('선택하면 저장하고 적용하며 구독자에게 알린다', () => {
    const store = memory();
    const apply = vi.fn();
    const settings = createSettingsStore(store, apply);
    const listener = vi.fn();
    settings.subscribe(listener);
    settings.setTheme('dark');
    settings.setLocale('en');
    settings.setTheme('dark');
    expect(store.values.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(store.values.get(LOCALE_STORAGE_KEY)).toBe('en');
    expect(apply).toHaveBeenLastCalledWith({ theme: 'dark', locale: 'en' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('저장소를 쓸 수 없어도 현재 실행에서는 선택이 유지된다', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    const settings = createSettingsStore(broken, () => {});
    settings.setTheme('light');
    expect(settings.get().theme).toBe('light');
  });
});
