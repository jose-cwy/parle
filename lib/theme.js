export const THEME_STORAGE_KEY = 'parle.theme'

export const THEMES = {
  LIGHT: 'light',
  DARK: 'dark',
  SYSTEM: 'system',
}

export const DEFAULT_THEME = THEMES.DARK

export function getSystemTheme() {
  if (typeof window === 'undefined') return THEMES.DARK
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? THEMES.LIGHT : THEMES.DARK
  } catch {
    return THEMES.DARK
  }
}

export function getStoredAppearance() {
  if (typeof window === 'undefined') return DEFAULT_THEME
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === THEMES.LIGHT || stored === THEMES.DARK || stored === THEMES.SYSTEM) return stored
    return DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function resolveTheme(value) {
  if (value === THEMES.LIGHT) return THEMES.LIGHT
  if (value === THEMES.DARK) return THEMES.DARK
  if (value === THEMES.SYSTEM) return getSystemTheme()
  return DEFAULT_THEME
}

export function getStoredTheme() {
  return resolveTheme(getStoredAppearance())
}

export function applyTheme(theme) {
  if (typeof document === 'undefined') return DEFAULT_THEME
  const resolved = resolveTheme(theme)
  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved
  return resolved
}

export function setStoredTheme(theme) {
  const appearance =
    theme === THEMES.LIGHT || theme === THEMES.DARK || theme === THEMES.SYSTEM ? theme : DEFAULT_THEME
  const resolved = applyTheme(appearance)
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, appearance)
  } catch {
    /* ignore */
  }
  return { appearance, theme: resolved }
}
