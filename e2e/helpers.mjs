// Хелпер для e2e-тестов: поднимает реальный backend (node src/server.js)
// на свободном порту с временной SQLite-БД и убирает за собой.
import net from 'node:net'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
    server.on('error', reject)
  })
}

async function waitFor(fn, timeoutMs, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await fn()) return
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error(`Ожидание истекло (${timeoutMs} мс)`)
}

export async function startBackend() {
  const port = await getFreePort()
  const dbPath = path.join(
    os.tmpdir(),
    `todos-e2e-${Date.now()}-${process.pid}.db`
  )

  const child = spawn(
    process.execPath,
    [path.join(ROOT_DIR, 'apps', 'backend', 'src', 'server.js')],
    {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        DB_PATH: dbPath,
        // в e2e имитируем прод-условия выключенными (кука без Secure)
        COOKIE_SECURE: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  )
  child.stderr.on('data', (data) => {
    // ExperimentalWarning от node:sqlite — шум; остальное показываем
    const text = String(data)
    if (!text.includes('ExperimentalWarning')) process.stderr.write(text)
  })

  const baseUrl = `http://127.0.0.1:${port}`
  await waitFor(async () => {
    try {
      const res = await fetch(`${baseUrl}/api/health`)
      return res.ok
    } catch {
      return false
    }
  }, 10000)

  return {
    baseUrl,
    dbPath,
    async stop() {
      if (child.exitCode == null) {
        child.kill()
        await new Promise((resolve) => setTimeout(resolve, 500))
        if (child.exitCode == null) {
          // Windows: SIGTERM может не завершить процесс — добиваем принудительно
          try {
            if (process.platform === 'win32') {
              spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
            } else {
              child.kill('SIGKILL')
            }
          } catch {
            /* лучшее усилие */
          }
          await waitFor(
            () => child.exitCode != null,
            5000
          ).catch(() => {
            console.warn('e2e: backend не завершился — возможно, останется процесс-сирота')
          })
        }
      }
      try {
        fs.rmSync(dbPath, { force: true })
      } catch {
        /* Windows может удерживать файл — не критично */
      }
    },
  }
}

// ---------- HTTP-хелперы с поддержкой кук ----------

function extractSessionCookie(res) {
  const setCookie = res.headers.get('set-cookie')
  if (!setCookie) return null
  const pair = setCookie.split(';')[0] // "todo_session=<token>"
  return pair.startsWith('todo_session=') ? pair : null
}

export async function request(baseUrl, pathname, { method = 'GET', body, cookie } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers['Cookie'] = cookie

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  let data = null
  try {
    data = await res.json()
  } catch {
    /* без тела */
  }

  return {
    status: res.status,
    data,
    cookie: extractSessionCookie(res),
  }
}

export async function registerUser(baseUrl, username, password) {
  const res = await request(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { username, password },
  })
  if (res.status !== 201) {
    throw new Error(`Не удалось зарегистрировать ${username}: ${JSON.stringify(res.data)}`)
  }
  return res.cookie
}

// Уникальный логин на каждый запуск тестов (на случай общей БД)
export function uniqueUsername(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
}
