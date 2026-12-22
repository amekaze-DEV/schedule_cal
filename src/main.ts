import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { vuetify } from './plugins/vuetify'
import { useAppStore } from './stores/app'
import { isTauri } from './services/bridge'
import './styles/main.css'

async function bootstrap() {
  if (isTauri()) document.documentElement.dataset.platform = 'desktop'
  const app = createApp(App)
  const pinia = createPinia()
  app.use(pinia)
  app.use(router)
  app.use(vuetify)

  const store = useAppStore(pinia)
  try {
    await store.init()
  } catch (error) {
    console.error('应用初始化失败', error)
  }
  app.mount('#app')
}

void bootstrap()
