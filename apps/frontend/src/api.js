export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

// Все запросы идут на относительный путь /api — в dev это проксируется
// Vite на localhost:3001, в production backend и фронтенд живут на одном
// origin, так что прокси не нужен.
export async function api(path, options = {}) {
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
    throw new ApiError(message, response.status)
  }

  if (response.status === 204) return null
  return response.json()
}
