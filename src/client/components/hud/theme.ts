import { createTheme } from '@mui/material/styles'
import { DEFAULT_THEME } from '../../theme'

const role = (name: string): string => DEFAULT_THEME.hex(name)

// Text colours keep at least WCAG AA contrast on the opaque panel background, disabled text included.
export const PANEL = role('surface.panel')

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: role('interface.accent') },
    error: { main: role('semantic.error') },
    warning: { main: role('semantic.warning') },
    success: { main: role('semantic.recovery') },
    background: { default: role('surface.background'), paper: PANEL },
    text: { primary: role('text.primary'), secondary: role('text.secondary'), disabled: role('text.disabled') },
    divider: role('surface.divider'),
    action: { disabled: role('text.disabled'), disabledBackground: role('surface.disabled') },
  },
  typography: { fontSize: 13 },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiFormHelperText: { styleOverrides: { root: { color: role('text.secondary') } } },
  },
})
