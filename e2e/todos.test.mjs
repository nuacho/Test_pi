// E2E: задачи — создание, пометка выполненными, редактирование, удаление,
// массовые действия и изоляция пользователей
import { startBackend, request, registerUser, uniqueUsername } from './helpers.mjs'

let backend

beforeAll(async () => {
  backend = await startBackend()
})

afterAll(async () => {
  await backend.stop()
})

async function setupUser(prefix) {
  const cookie = await registerUser(backend.baseUrl, uniqueUsername(prefix), 'password123')
  return cookie
}

describe('создание задач', () => {
  test('POST /api/todos → 201, задача в списке с done=false', async () => {
    const cookie = await setupUser('create')
    const created = await request(backend.baseUrl, '/api/todos', {
      method: 'POST',
      body: { text: 'Купить хлеб' },
      cookie,
    })
    expect(created.status).toBe(201)
    expect(created.data.text).toBe('Купить хлеб')
    expect(created.data.done).toBe(false)
    expect(created.data.created_at).toBeTruthy()

    const list = await request(backend.baseUrl, '/api/todos', { cookie })
    expect(list.status).toBe(200)
    expect(list.data).toHaveLength(1)
    expect(list.data[0].id).toBe(created.data.id)
  })

  test('несколько задач сохраняют порядок', async () => {
    const cookie = await setupUser('order')
    for (const text of ['Первая', 'Вторая', 'Третья']) {
      await request(backend.baseUrl, '/api/todos', { method: 'POST', body: { text }, cookie })
    }
    const list = await request(backend.baseUrl, '/api/todos', { cookie })
    expect(list.data.map((t) => t.text)).toEqual(['Первая', 'Вторая', 'Третья'])
  })

  test('пустой текст → 400; длиннее 200 символов → 400', async () => {
    const cookie = await setupUser('valid')

    const empty = await request(backend.baseUrl, '/api/todos', {
      method: 'POST',
      body: { text: '   ' },
      cookie,
    })
    expect(empty.status).toBe(400)

    const tooLong = await request(backend.baseUrl, '/api/todos', {
      method: 'POST',
      body: { text: 'x'.repeat(201) },
      cookie,
    })
    expect(tooLong.status).toBe(400)

    const ok200 = await request(backend.baseUrl, '/api/todos', {
      method: 'POST',
      body: { text: 'x'.repeat(200) },
      cookie,
    })
    expect(ok200.status).toBe(201)
  })

  test('без сессии → 401', async () => {
    const res = await request(backend.baseUrl, '/api/todos', {
      method: 'POST',
      body: { text: 'Задача' },
    })
    expect(res.status).toBe(401)
  })
})

describe('пометка выполненными (PATCH done)', () => {
  test('toggle false → true → false', async () => {
    const cookie = await setupUser('toggle')
    const task = (
      await request(backend.baseUrl, '/api/todos', {
        method: 'POST',
        body: { text: 'Погулять' },
        cookie,
      })
    ).data

    const done = await request(backend.baseUrl, `/api/todos/${task.id}`, {
      method: 'PATCH',
      body: { done: true },
      cookie,
    })
    expect(done.status).toBe(200)
    expect(done.data.done).toBe(true)

    const undone = await request(backend.baseUrl, `/api/todos/${task.id}`, {
      method: 'PATCH',
      body: { done: false },
      cookie,
    })
    expect(undone.status).toBe(200)
    expect(undone.data.done).toBe(false)
  })

  test('PATCH несуществующей/чужой задачи → 404', async () => {
    const cookie = await setupUser('ghostpatch')
    const res = await request(backend.baseUrl, '/api/todos/999999', {
      method: 'PATCH',
      body: { done: true },
      cookie,
    })
    expect(res.status).toBe(404)
  })

  test('PATCH текста задачи работает; пустой текст удаляет задачу', async () => {
    const cookie = await setupUser('edit')
    const task = (
      await request(backend.baseUrl, '/api/todos', {
        method: 'POST',
        body: { text: 'Старый текст' },
        cookie,
      })
    ).data

    const renamed = await request(backend.baseUrl, `/api/todos/${task.id}`, {
      method: 'PATCH',
      body: { text: 'Новый текст' },
      cookie,
    })
    expect(renamed.status).toBe(200)
    expect(renamed.data.text).toBe('Новый текст')

    const emptied = await request(backend.baseUrl, `/api/todos/${task.id}`, {
      method: 'PATCH',
      body: { text: '   ' },
      cookie,
    })
    expect(emptied.status).toBe(404) // задача удалена

    const list = await request(backend.baseUrl, '/api/todos', { cookie })
    expect(list.data).toHaveLength(0)
  })
})

describe('изоляция пользователей', () => {
  test('второй пользователь не видит и не может менять задачи первого', async () => {
    const cookieA = await setupUser('iso-a')
    const cookieB = await setupUser('iso-b')

    const taskA = (
      await request(backend.baseUrl, '/api/todos', {
        method: 'POST',
        body: { text: 'Секретная задача A' },
        cookie: cookieA,
      })
    ).data

    const listB = await request(backend.baseUrl, '/api/todos', { cookie: cookieB })
    expect(listB.data).toHaveLength(0)

    const patchB = await request(backend.baseUrl, `/api/todos/${taskA.id}`, {
      method: 'PATCH',
      body: { done: true },
      cookie: cookieB,
    })
    expect(patchB.status).toBe(404)

    const deleteB = await request(backend.baseUrl, `/api/todos/${taskA.id}`, {
      method: 'DELETE',
      cookie: cookieB,
    })
    expect(deleteB.status).toBe(404)

    // задача A не пострадала
    const listA = await request(backend.baseUrl, '/api/todos', { cookie: cookieA })
    expect(listA.data).toHaveLength(1)
    expect(listA.data[0].done).toBe(false)
  })
})

describe('удаление и массовые действия', () => {
  test('DELETE /api/todos/:id удаляет задачу; повторно → 404', async () => {
    const cookie = await setupUser('delete')
    const task = (
      await request(backend.baseUrl, '/api/todos', {
        method: 'POST',
        body: { text: 'На удаление' },
        cookie,
      })
    ).data

    const del = await request(backend.baseUrl, `/api/todos/${task.id}`, {
      method: 'DELETE',
      cookie,
    })
    expect(del.status).toBe(200)

    const again = await request(backend.baseUrl, `/api/todos/${task.id}`, {
      method: 'DELETE',
      cookie,
    })
    expect(again.status).toBe(404)
  })

  test('DELETE /api/todos/done удаляет только выполненные', async () => {
    const cookie = await setupUser('cleardone')
    const ids = []
    for (const [text, done] of [
      ['Активная 1', false],
      ['Готовая 1', true],
      ['Активная 2', false],
      ['Готовая 2', true],
    ]) {
      const created = (
        await request(backend.baseUrl, '/api/todos', {
          method: 'POST',
          body: { text },
          cookie,
        })
      ).data
      if (done) {
        await request(backend.baseUrl, `/api/todos/${created.id}`, {
          method: 'PATCH',
          body: { done: true },
          cookie,
        })
      }
      ids.push(created.id)
    }

    await request(backend.baseUrl, '/api/todos/done', { method: 'DELETE', cookie })

    const list = await request(backend.baseUrl, '/api/todos', { cookie })
    expect(list.data.map((t) => t.text)).toEqual(['Активная 1', 'Активная 2'])
  })

  test('DELETE /api/todos очищает всё; чужие задачи не затрагиваются', async () => {
    const cookieA = await setupUser('clearall-a')
    const cookieB = await setupUser('clearall-b')

    for (const cookie of [cookieA, cookieB]) {
      await request(backend.baseUrl, '/api/todos', {
        method: 'POST',
        body: { text: 'Задача' },
        cookie,
      })
    }

    await request(backend.baseUrl, '/api/todos', { method: 'DELETE', cookie: cookieA })

    const listA = await request(backend.baseUrl, '/api/todos', { cookie: cookieA })
    expect(listA.data).toHaveLength(0)

    const listB = await request(backend.baseUrl, '/api/todos', { cookie: cookieB })
    expect(listB.data).toHaveLength(1)
  })
})
