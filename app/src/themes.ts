export type ThemeId = 'slate' | 'warm' | 'sage' | 'nord' | 'graphite';

export interface ThemePreset {
  id: ThemeId;
  label: string;
  swatch: string;
  titleBarColor: string;
  symbolColor: string;
}

export const THEMES: ThemePreset[] = [
  {
    id: 'slate',
    label: '柔霧石板',
    swatch: '#94a3b8',
    titleBarColor: '#e8ecf0',
    symbolColor: '#334155',
  },
  {
    id: 'warm',
    label: '暖紙燕麥',
    swatch: '#b8a99a',
    titleBarColor: '#ece8e1',
    symbolColor: '#44403c',
  },
  {
    id: 'sage',
    label: '鼠尾草綠',
    swatch: '#7d9b8a',
    titleBarColor: '#e3eae6',
    symbolColor: '#2f4538',
  },
  {
    id: 'nord',
    label: '暮光藍灰',
    swatch: '#5e81ac',
    titleBarColor: '#242933',
    symbolColor: '#cbd5e1',
  },
  {
    id: 'graphite',
    label: '暖炭石墨',
    swatch: '#71717a',
    titleBarColor: '#201f23',
    symbolColor: '#d4d4d8',
  },
];

const STORAGE_KEY = 'picokeys_config_gui_theme';

export function loadSavedTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as ThemeId | null;
    if (saved && THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // ignore
  }
  return 'nord';
}

export function saveTheme(id: ThemeId) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore
  }
}

export function getThemePreset(id: ThemeId): ThemePreset {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function getNextThemeId(current: ThemeId): ThemeId {
  const idx = THEMES.findIndex((t) => t.id === current);
  return THEMES[(idx + 1) % THEMES.length].id;
}
