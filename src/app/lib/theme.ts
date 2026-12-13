// Light, dark, or follow the device. The choice is saved on this device only.
export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'recall.theme'
const DARK_BG = '#13121b'
const LIGHT_BG = '#f6f6fa'

export function readTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved
  } catch {
    /* storage is blocked */
  }
  return 'system'
}

/** Sets the look on <html>, where the CSS tokens switch. */
export function applyTheme(choice: ThemeChoice): void {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? DARK_BG : LIGHT_BG)
}

export function saveTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(KEY, choice)
  } catch {
    /* the look still changes for this visit */
  }
  applyTheme(choice)
}
