// Пробный e2e-тест: backend стартует, health-check отвечает, авторизация отсекает неавторизованных
import { startBackend, request } from './helpers.mjs'

let backend

beforeAll(async () => {
  backend = await startBackend()
})

afterAll(async () => {
  await backend.stop()
})

describe('smoke: живой backend', () => {
  test('GET /api/health → 200', async () => {
    const res = await request(backend.baseUrl, '/api/health')
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ ok: true })
  })

  test('GET /api/todos без сессии → 401', async () => {
    const res = await request(backend.baseUrl, '/api/todos')
    expect(res.status).toBe(401)
    expect(res.data.error).toBe('Требуется вход')
  })
})
