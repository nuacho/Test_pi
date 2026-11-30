import { computed, ref } from 'vue'

// Все запросы идут на относительный путь /api — в dev это проксируется
// Vite на localhost:3001, в production backend и фронтенд живут на одном
// origin, так что прокси не нужен.
async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })

  if (!response.ok) {
    let message = `HTTP ${response.status}`
    try {
      const data = await response.json()
      if (data?.error) message = data.error
    } catch {
      /* тело не JSON — оставляем HTTP-статус */
    }
    throw new Error(message)
  }

  if (response.status === 204) return null
  return response.json()
}

export function useTodos() {
  const todos = ref([])
  const filter = ref('all')
  const draft = ref('')
  const loading = ref(true)
  const error = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      todos.value = await api('/api/todos')
    } catch (e) {
      error.value = `Не удалось загрузить задачи: ${e.message}`
    } finally {
      loading.value = false
    }
  }

  load()

  async function refresh() {
    try {
      todos.value = await api('/api/todos')
      error.value = ''
    } catch (e) {
      error.value = `Ошибка синхронизации: ${e.message}`
      await load()
    }
  }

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
      error.value = `Не удалось добавить задачу: ${e.message}`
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
      error.value = `Ошибка: ${e.message}`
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
      error.value = `Ошибка: ${e.message}`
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
      error.value = `Ошибка: ${e.message}`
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
      error.value = `Ошибка: ${e.message}`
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
      error.value = `Ошибка: ${e.message}`
      todos.value = snapshot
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
