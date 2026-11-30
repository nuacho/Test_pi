import { ref } from 'vue'
import { api } from '../api.js'

// Состояние общее для всего приложения (модуль-синглтон):
// useAuth() в любом компоненте возвращает одни и те же refs.
const user = ref(null) // { id, username } | null
const authReady = ref(false) // завершилась ли стартовая проверка /api/auth/me

let initStarted = false

function init() {
  if (initStarted) return
  initStarted = true

  api('/api/auth/me')
    .then((data) => {
      user.value = data
    })
    .catch(() => {
      user.value = null
    })
    .finally(() => {
      authReady.value = true
    })
}

export function useAuth() {
  init()

  async function register(username, password) {
    const data = await api('/api/auth/register', {
      method: 'POST',
      body: { username, password },
    })
    user.value = data
    return data
  }

  async function login(username, password) {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    })
    user.value = data
    return data
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } catch {
      /* выходить всё равно выходим */
    }
    user.value = null
  }

  // Принудительный выход при 401 (истекшая сессия)
  function forceLogout() {
    user.value = null
  }

  return { user, authReady, login, register, logout, forceLogout }
}
