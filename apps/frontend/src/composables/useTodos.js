import { computed, ref, watch } from 'vue'
import { api, ApiError } from '../api.js'
import { useAuth } from './useAuth.js'

export function useTodos() {
  const { user, forceLogout } = useAuth()

  const todos = ref([])
  const filter = ref('all')
  const draft = ref('')
  const loading = ref(true)
  const error = ref('')

  // 401 в любом запросе = сессия истекла → показываем форму входа
  function handleError(e, message) {
    if (e instanceof ApiError && e.status === 401) {
      forceLogout()
      return
    }
    error.value = `${message}: ${e.message}`
  }

  async function load() {
    if (!user.value) {
      todos.value = []
      loading.value = false
      return
    }
    loading.value = true
    error.value = ''
    try {
      todos.value = await api('/api/todos')
    } catch (e) {
      handleError(e, 'Не удалось загрузить задачи')
    } finally {
      loading.value = false
    }
  }

  // Загружаем список при входе, очищаем при выходе
  watch(
    user,
    (value) => {
      if (value) {
        load()
      } else {
        todos.value = []
        draft.value = ''
        filter.value = 'all'
        error.value = ''
        loading.value = false
      }
    },
    { immediate: true }
  )

  async function add(text = draft.value) {
    const value = String(text ?? '').trim()
    if (!value) return false

    try {
      const created = await api('/api/todos', {
        method: 'POST',
        body: { text: value },
      })
      todos.value.push(created)
      draft.value = ''
      error.value = ''
      return true
    } catch (e) {
      handleError(e, 'Не удалось добавить задачу')
      return false
    }
  }

  async function toggle(id) {
    const todo = todos.value.find((t) => t.id === id)
    if (!todo) return
    // оптимистичное обновление, при ошибке — перезагрузка с сервера
    todo.done = !todo.done
    try {
      await api(`/api/todos/${id}`, {
        method: 'PATCH',
        body: { done: todo.done },
      })
      error.value = ''
    } catch (e) {
      handleError(e, 'Ошибка')
      await refresh()
    }
  }

  async function update(id, text) {
    const value = String(text ?? '').trim()
    const todo = todos.value.find((t) => t.id === id)
    if (!todo) return false
    if (!value) {
      await remove(id)
      return false
    }
    try {
      const updated = await api(`/api/todos/${id}`, {
        method: 'PATCH',
        body: { text: value },
      })
      // updateTodo может удалить пустую задачу (вернёт null из API 404)
      if (updated) {
        todo.text = updated.text
      } else {
        await refresh()
      }
      error.value = ''
      return true
    } catch (e) {
      handleError(e, 'Ошибка')
      await refresh()
      return false
    }
  }

  async function remove(id) {
    const snapshot = todos.value
    todos.value = todos.value.filter((t) => t.id !== id)
    try {
      await api(`/api/todos/${id}`, { method: 'DELETE' })
      error.value = ''
    } catch (e) {
      handleError(e, 'Ошибка')
      todos.value = snapshot
    }
  }

  async function clearDone() {
    const snapshot = todos.value
    todos.value = todos.value.filter((t) => !t.done)
    try {
      await api('/api/todos/done', { method: 'DELETE' })
      error.value = ''
    } catch (e) {
      handleError(e, 'Ошибка')
      todos.value = snapshot
    }
  }

  async function clearAll() {
    const snapshot = todos.value
    todos.value = []
    try {
      await api('/api/todos', { method: 'DELETE' })
      error.value = ''
    } catch (e) {
      handleError(e, 'Ошибка')
      todos.value = snapshot
    }
  }

  async function refresh() {
    if (!user.value) return
    try {
      todos.value = await api('/api/todos')
      error.value = ''
    } catch (e) {
      handleError(e, 'Ошибка синхронизации')
      await load()
    }
  }

  const visibleTodos = computed(() => {
    if (filter.value === 'active') return todos.value.filter((t) => !t.done)
    if (filter.value === 'done') return todos.value.filter((t) => t.done)
    return todos.value
  })

  const activeCount = computed(() => todos.value.filter((t) => !t.done).length)
  const doneCount = computed(() => todos.value.filter((t) => t.done).length)
  const totalCount = computed(() => todos.value.length)

  return {
    todos,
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
  }
}
