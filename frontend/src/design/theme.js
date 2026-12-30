import { createTheme } from '@mui/material/styles'
import { shape, palettes } from './tokens.js'

export function createAppTheme(mode) {
  const color = palettes[mode]
  return createTheme({
    palette: {
      mode,
      primary: {
        main: color.primary,
        contrastText: color.onPrimary,
      },
      secondary: {
        main: color.secondary,
        contrastText: color.onSecondary,
      },
      error: {
        main: color.error,
        contrastText: color.onError,
      },
      background: {
        default: color.background,
        paper: color.surfaceContainer,
      },
      text: {
        primary: color.onSurface,
        secondary: color.onSurfaceVariant,
      },
      divider: color.outlineVariant,
    },
    shape: {
      borderRadius: shape.medium,
    },
    typography: {
      fontFamily: '"Roboto", "Noto Sans JP", "Yu Gothic UI", sans-serif',
      h1: { fontSize: '2rem', fontWeight: 600, letterSpacing: '-0.02em' },
      h2: { fontSize: '1.5rem', fontWeight: 600, letterSpacing: '-0.01em' },
      h3: { fontSize: '1.25rem', fontWeight: 600 },
      body1: { fontSize: '1rem', lineHeight: 1.65 },
      body2: { fontSize: '0.875rem', lineHeight: 1.6 },
      button: { fontSize: '0.9375rem', fontWeight: 600, textTransform: 'none' },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          ':root': {
            colorScheme: mode,
            '--page': color.background,
            '--sidebar': color.background,
            '--panel': color.surfaceContainer,
            '--panel-raised': color.surfaceContainerHigh,
            '--border': color.outlineVariant,
            '--border-soft': color.outlineVariant,
            '--muted': color.onSurfaceVariant,
            '--muted-2': color.onSurfaceVariant,
            '--text': color.onSurface,
            '--accent': color.primary,
            '--accent-dark': color.onPrimary,
            '--selected': color.primaryContainer,
            '--on-selected': color.onPrimaryContainer,
            '--red': color.error,
            '--amber': color.warning,
            '--green': color.success,
          },
          body: {
            backgroundColor: color.background,
            color: color.onSurface,
          },
          '*': {
            scrollbarColor: `${color.outlineVariant} transparent`,
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            minHeight: 48,
            borderRadius: shape.full,
            paddingInline: 20,
            boxShadow: 'none',
          },
          contained: {
            backgroundColor: color.primary,
            color: color.onPrimary,
            '&:hover': {
              backgroundColor: color.primary,
              filter: 'brightness(.92)',
              boxShadow: 'none',
            },
          },
          outlined: {
            borderColor: color.outline,
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            minWidth: 48,
            minHeight: 48,
            borderRadius: shape.full,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: shape.extraLarge,
            backgroundImage: 'none',
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
        },
      },
      MuiTextField: {
        defaultProps: {
          variant: 'outlined',
          size: 'medium',
        },
      },
    },
  })
}
