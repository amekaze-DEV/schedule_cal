import 'vuetify/styles'
import '@mdi/font/css/materialdesignicons.css'
import '@fontsource-variable/roboto'
import '@fontsource-variable/roboto-mono'

import { createVuetify } from 'vuetify'
import { zhHans } from 'vuetify/locale'
import { palettes } from '@/theme/palette'

export const vuetify = createVuetify({
  locale: {
    locale: 'zhHans',
    fallback: 'en',
    messages: { zhHans },
  },
  theme: {
    defaultTheme: 'light',
    themes: {
      light: {
        dark: false,
        colors: { ...palettes.light },
      },
      dark: {
        dark: true,
        colors: { ...palettes.dark },
      },
    },
  },
  display: {
    mobileBreakpoint: 'sm',
    thresholds: { xs: 0, sm: 600, md: 840, lg: 1145, xl: 1545, xxl: 2138 },
  },
  defaults: {
    VBtn: { rounded: 'pill', elevation: 0 },
    VCard: { rounded: 'xl', elevation: 0 },
    VDialog: { maxWidth: 560, rounded: 'xl' },
    VMenu: { rounded: 'lg' },
    VSnackbar: { rounded: 'lg' },
    VSelect: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto', color: 'primary' },
    VTextField: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto', color: 'primary' },
    VTextarea: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto', color: 'primary' },
    VNumberInput: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto', color: 'primary' },
    VSwitch: { color: 'primary', hideDetails: 'auto', inset: true },
    VChip: { rounded: 'pill' },
    VTooltip: { location: 'top' },
  },
  icons: { defaultSet: 'mdi' },
})

export default vuetify
