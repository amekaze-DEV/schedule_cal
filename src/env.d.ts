/// <reference types="vite/client" />

import type { DesktopApi } from './services/bridge'

declare global {
  interface Window {
    scheduleApi?: DesktopApi
  }
}

export {}
