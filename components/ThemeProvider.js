import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_THEME,
  getStoredAppearance,
  setStoredTheme,
  THEMES,
} from '../lib/theme'

const ThemeContext = createContext({
  theme: DEFAULT_THEME,
  appearance: DEFAULT_THEME,
  setTheme: () => {},
  toggleTheme: () => {},
})

export function ThemeProvider({ children }) {
  const [appearance, setAppearanceState] = useState(DEFAULT_THEME)
  const [theme, setThemeState] = useState(DEFAULT_THEME)

  useEffect(() => {
    const pref = getStoredAppearance()
    const applied = setStoredTheme(pref)
    setAppearanceState(applied.appearance)
    setThemeState(applied.theme)
  }, [])

  useEffect(() => {
    if (appearance !== THEMES.SYSTEM) return undefined
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = () => {
      const applied = setStoredTheme(THEMES.SYSTEM)
      setThemeState(applied.theme)
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [appearance])

  const setTheme = useCallback((next) => {
    const applied = setStoredTheme(next)
    setAppearanceState(applied.appearance)
    setThemeState(applied.theme)
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK)
  }, [setTheme, theme])

  const value = useMemo(
    () => ({ theme, appearance, setTheme, toggleTheme }),
    [theme, appearance, setTheme, toggleTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  return useContext(ThemeContext)
}
