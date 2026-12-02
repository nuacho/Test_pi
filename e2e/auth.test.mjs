// E2E: аутентификация (register / login / logout / me) — по критериям
// приёмки спека docs/tasks/2026-11-30-user-auth.md
import { startBackend, request, registerUser, uniqueUsername } from './helpers.mjs'

let backend

beforeAll(async () => {
  backend = await startBackend()
})

afterAll(async () => {
  await backend.stop()
})

describe('регистрация', () => {
  test('успешная регистрация → 201 + кука сессии', async () => {
    const res = await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username: uniqueUsername('reg'), password: 'password123' },
    })
    expect(res.status).toBe(201)
    expect(res.data.id).toBeGreaterThan(0)
    expect(typeof res.data.username).toBe('string')
    expect(res.cookie).toMatch(/^todo_session=/)
  })

  test('повторная регистрация того же логина → 409', async () => {
    const username = uniqueUsername('dup')
    await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username, password: 'password123' },
    })
    const res = await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username, password: 'other-pass-456' },
    })
    expect(res.status).toBe(409)
    expect(res.data.error).toContain('занят')
  })

  test('короткий пароль → 400', async () => {
    const res = await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username: uniqueUsername('short'), password: '123' },
    })
    expect(res.status).toBe(400)
  })

  test('невалидный логин (кириллица/слишком длинный) → 400', async () => {
    for (const username of ['абв', 'a', 'x'.repeat(33), 'bad login!']) {
      const res = await request(backend.baseUrl, '/api/auth/register', {
        method: 'POST',
        body: { username, password: 'password123' },
      })
      expect(res.status).toBe(400)
    }
  })
})

describe('вход', () => {
  test('верные данные → 200 + кука; me возвращает пользователя', async () => {
    const username = uniqueUsername('login')
    await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username, password: 'password123' },
    })

    const login = await request(backend.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username, password: 'password123' },
    })
    expect(login.status).toBe(200)
    expect(login.cookie).toMatch(/^todo_session=/)

    const me = await request(backend.baseUrl, '/api/auth/me', { cookie: login.cookie })
    expect(me.status).toBe(200)
    expect(me.data.username).toBe(username)
  })

  test('неверный пароль → 401 (и логин не отличим от несуществующего)', async () => {
    const username = uniqueUsername('wrong')
    await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username, password: 'password123' },
    })

    const wrongPassword = await request(backend.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username, password: 'wrong-pass-9' },
    })
    expect(wrongPassword.status).toBe(401)
    expect(wrongPassword.cookie).toBeNull()

    const unknownUser = await request(backend.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: uniqueUsername('ghost'), password: 'whatever-1' },
    })
    expect(unknownUser.status).toBe(401)
    expect(unknownUser.data.error).toBe(wrongPassword.data.error)
  })

  test('регистрация логин/пароль регистрозависимы к паролю и нечувствительны к регистру логина', async () => {
    const username = uniqueUsername('case')
    await request(backend.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username, password: 'password123' },
    })
    // логин в другом регистре (COLLATE NOCASE) — тот же пользователь
    const res = await request(backend.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: username.toUpperCase(), password: 'password123' },
    })
    expect(res.status).toBe(200)
  })
})

describe('сессия', () => {
  test('без куки /api/auth/me → 401', async () => {
    const res = await request(backend.baseUrl, '/api/auth/me')
    expect(res.status).toBe(401)
  })

  test('logout удаляет сессию: старая кука больше не работает', async () => {
    const cookie = await registerUser(backend.baseUrl, uniqueUsername('out'), 'password123')

    const meBefore = await request(backend.baseUrl, '/api/auth/me', { cookie })
    expect(meBefore.status).toBe(200)

    const logout = await request(backend.baseUrl, '/api/auth/logout', {
      method: 'POST',
      cookie,
    })
    expect(logout.status).toBe(200)
    expect(logout.cookie).toMatch(/^todo_session=$/) // кука сброшена

    const meAfter = await request(backend.baseUrl, '/api/auth/me', { cookie })
    expect(meAfter.status).toBe(401)
  })

  test('поддельная кука → 401', async () => {
    const res = await request(backend.baseUrl, '/api/auth/me', {
      cookie: 'todo_session=forged-token-value',
    })
    expect(res.status).toBe(401)
  })
})
