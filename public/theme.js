// The Night mode and High contrast choices made in the game (app.js keeps
// them in this browser), for the pages that don't load the game: privacy,
// stats and "page not found". With nothing saved, the stylesheet follows the
// device's dark mode by itself.
try {
  const theme = localStorage.getItem('haggle:theme');
  const contrast = localStorage.getItem('haggle:contrast');
  if (theme) document.documentElement.setAttribute('data-theme', theme === 'night' ? 'night' : 'day');
  if (contrast ? contrast === 'on' : matchMedia('(prefers-contrast: more)').matches) document.documentElement.setAttribute('data-contrast', 'high');
} catch {
  // Storage is blocked: the device's own settings still apply.
}
