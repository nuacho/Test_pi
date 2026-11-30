<script setup>
import { ref } from 'vue'
import { useAuth } from '../composables/useAuth.js'

const { login, register } = useAuth()

const mode = ref('login') // 'login' | 'register'
const username = ref('')
const password = ref('')
const busy = ref(false)
const error = ref('')

function switchMode(next) {
  mode.value = next
  error.value = ''
}

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const name = username.value.trim()
    if (mode.value === 'login') {
      await login(name, password.value)
    } else {
      await register(name, password.value)
    }
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="px-5 py-8 sm:px-6">
    <div class="mx-auto max-w-xs">
      <div class="mb-5 flex justify-center gap-1.5">
        <button
          type="button"
          :aria-pressed="mode === 'login'"
          class="rounded-full border px-4 py-1 text-sm transition-colors"
          :class="
            mode === 'login'
              ? 'border-sky-400 bg-sky-400/15 text-sky-400'
              : 'border-slate-400/30 text-slate-400 hover:border-sky-400 hover:text-sky-400'
          "
          @click="switchMode('login')"
        >
          Вход
        </button>
        <button
          type="button"
          :aria-pressed="mode === 'register'"
          class="rounded-full border px-4 py-1 text-sm transition-colors"
          :class="
            mode === 'register'
              ? 'border-sky-400 bg-sky-400/15 text-sky-400'
              : 'border-slate-400/30 text-slate-400 hover:border-sky-400 hover:text-sky-400'
          "
          @click="switchMode('register')"
        >
          Регистрация
        </button>
      </div>

      <form class="space-y-3" @submit.prevent="submit">
        <div>
          <label
            for="auth-username"
            class="mb-1 block text-xs text-slate-400"
          >
            Логин
          </label>
          <input
            id="auth-username"
            v-model="username"
            type="text"
            maxlength="32"
            autocomplete="username"
            class="w-full rounded-xl border border-slate-400/30 bg-slate-800/80 px-3.5 py-2.5 text-base text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-sky-400 focus:ring-4 focus:ring-sky-400/20"
          />
        </div>

        <div>
          <label
            for="auth-password"
            class="mb-1 block text-xs text-slate-400"
          >
            Пароль
          </label>
          <input
            id="auth-password"
            v-model="password"
            type="password"
            maxlength="128"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            class="w-full rounded-xl border border-slate-400/30 bg-slate-800/80 px-3.5 py-2.5 text-base text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-sky-400 focus:ring-4 focus:ring-sky-400/20"
          />
          <p v-if="mode === 'register'" class="mt-1 text-xs text-slate-500">
            Минимум 8 символов
          </p>
        </div>

        <p v-if="error" class="text-xs text-red-400">
          {{ error }}
        </p>

        <button
          type="submit"
          :disabled="busy"
          class="w-full rounded-xl bg-[linear-gradient(135deg,#38bdf8,#6366f1)] px-5 py-2.5 font-semibold text-white transition hover:brightness-115 disabled:opacity-60"
        >
          {{ busy ? '...' : mode === 'login' ? 'Войти' : 'Создать аккаунт' }}
        </button>
      </form>
    </div>
  </section>
</template>
