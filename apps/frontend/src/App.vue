<script setup>
import TodoFooter from './components/TodoFooter.vue'
import TodoForm from './components/TodoForm.vue'
import TodoHeader from './components/TodoHeader.vue'
import TodoList from './components/TodoList.vue'
import AuthForm from './components/AuthForm.vue'
import { useTodos } from './composables/useTodos.js'
import { useAuth } from './composables/useAuth.js'

const {
  draft,
  filter,
  loading,
  error,
  visibleTodos,
  activeCount,
  doneCount,
  totalCount,
  add,
  toggle,
  update,
  remove,
  clearDone,
  clearAll,
} = useTodos()

const { user, authReady, logout } = useAuth()
</script>

<template>
  <main class="flex min-h-screen items-center justify-center p-4 sm:p-6">
    <div
      class="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-400/25 bg-slate-900/85 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      <template v-if="user">
        <TodoHeader
          :total="totalCount"
          :username="user.username"
          @logout="logout()"
        />

        <p
          v-if="error"
          class="border-b border-red-400/30 bg-red-500/10 px-5 py-2 text-xs text-red-400 sm:px-6"
        >
          {{ error }}
        </p>

        <TodoForm v-model="draft" @add="add()" />

        <TodoList
          v-if="!loading"
          :todos="visibleTodos"
          @toggle="toggle"
          @remove="remove"
          @update="update"
        />

        <TodoFooter
          :active-count="activeCount"
          :done-count="doneCount"
          :filter="filter"
          @update:filter="filter = $event"
          @clear-done="clearDone"
          @clear-all="clearAll"
        />
      </template>

      <template v-else-if="authReady">
        <TodoHeader :total="0" />
        <AuthForm />
      </template>

      <p v-else class="px-6 py-10 text-center text-sm text-slate-500 italic">
        Загрузка...
      </p>
    </div>
  </main>
</template>
