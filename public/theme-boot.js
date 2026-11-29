// Render-blocking theme boot (no inline script: the CSP is script-src 'self').
// Sets the `dark` class on <html> before first paint, mirroring src/design/theme.tsx.
(function () {
  var dark = false
  try {
    var theme = JSON.parse(localStorage.getItem('pp.ui') || '{}').theme
    if (theme === 'dark') dark = true
    else if (theme !== 'light') dark = window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch (e) {
    try {
      dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    } catch (e2) {}
  }
  if (dark) document.documentElement.classList.add('dark')
})()
