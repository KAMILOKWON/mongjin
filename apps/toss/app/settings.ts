import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type AppLocale = 'ko' | 'en' | 'ja' | 'zh' | 'zh-Hant';

export const THEME_STORAGE_KEY = 'mongjin.appearance.preference';
export const LOCALE_STORAGE_KEY = 'mongjin.toss.locale.v1';
export const LOCALE_OPTIONS: Array<{ value: AppLocale; label: string }> = [
  { value: 'ko', label: '한국어' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'zh', label: '简体中文' },
  { value: 'zh-Hant', label: '繁體中文' },
];

export const LOCALE_TAG: Record<AppLocale, string> = {
  ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN', 'zh-Hant': 'zh-TW',
};

export function parseThemePreference(value: string | null | undefined): ThemePreference | null {
  return value === 'system' || value === 'light' || value === 'dark' ? value : null;
}

export function parseLocale(value: string | null | undefined): AppLocale | null {
  return value === 'ko' || value === 'en' || value === 'ja' || value === 'zh' || value === 'zh-Hant' ? value : null;
}

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export interface Settings {
  theme: ThemePreference;
  locale: AppLocale;
}

/** 화면 모드와 언어 설정. WebView 저장소가 막혀도 현재 세션에서는 동작한다. */
export function createSettingsStore(
  store: Store | null = browserStore(),
  apply: (settings: Settings) => void = applyToDocument,
) {
  const read = (key: string) => {
    try {
      return store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  let current: Settings = {
    theme: parseThemePreference(read(THEME_STORAGE_KEY)) ?? 'system',
    locale: parseLocale(read(LOCALE_STORAGE_KEY)) ?? 'ko',
  };
  const listeners = new Set<() => void>();
  const write = (key: string, value: string) => {
    try {
      store?.setItem(key, value);
    } catch {
      // 저장하지 못해도 이번 실행에는 선택한 값을 쓴다.
    }
  };
  const emit = () => {
    apply(current);
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setTheme(theme: ThemePreference) {
      if (theme === current.theme) return;
      current = { ...current, theme };
      write(THEME_STORAGE_KEY, theme);
      emit();
    },
    setLocale(locale: AppLocale) {
      if (locale === current.locale) return;
      current = { ...current, locale };
      write(LOCALE_STORAGE_KEY, locale);
      emit();
    },
    apply: () => apply(current),
  };
}

function applyToDocument(settings: Settings) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.lang = settings.locale;
}

export const settingsStore = createSettingsStore();

/** 첫 화면을 그리기 전에 저장된 화면 모드를 적용한다. */
export function initSettings() {
  settingsStore.apply();
}

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get);
}
