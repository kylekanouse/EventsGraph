import { createTheme } from '@mui/material/styles'

// Text colours keep at least WCAG AA contrast on the opaque panel background, disabled text included.
export const PANEL = '#15171c'

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#58a6ff' },
    error: { main: '#f85149' },
    warning: { main: '#d29922' },
    success: { main: '#3fb950' },
    background: { default: '#0d1117', paper: PANEL },
    text: { primary: '#e6edf3', secondary: '#b1bac4', disabled: '#8b949e' },
    divider: '#30363d',
    action: { disabled: '#8b949e', disabledBackground: '#21262d' },
  },
  typography: { fontSize: 13 },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiFormHelperText: { styleOverrides: { root: { color: '#b1bac4' } } },
  },
})
