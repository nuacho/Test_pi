import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  listTodos,
  createTodo,
  updateTodo,
  deleteTodo,
  deleteDoneTodos,
  deleteAllTodos,
  countUsers,
  createUser,
  getUserByUsername,
  claimOrphanTodos,
  createSession,
  getSession,
  touchSession,
  deleteSession,
  purgeExpiredSessions,
} from './db.js'
import {
  hashPassword,
  verifyPassword,
  dummyVerify,
  generateSessionToken,
  hashToken,
  SESSION_TTL_MS,
  SESSION_COOKIE,
} from './auth.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PORT = Number(process.env.PORT) || 3001
const HOST = process.env.HOST || '0.0.0.0'
const MAX_BODY_SIZE = 10 * 1024 // 10 КБ — больше чем достаточно для текста задачи
// Secure-флаг куки: включать только там, где есть HTTPS (прод через nginx-proxy).
// На локальном dev (http://localhost) и прямом HTTP-порте прода флаг не ставится.
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1'

// Каталог собранного фронтенда (apps/frontend/dist). В production-образе
// он лежит рядом; в dev-режиме раздачу статики делает Vite, поэтому
// отсутствие dist не является ошибкой.
const STATIC_DIR =
  process.env.STATIC_DIR || path.join(__dirname, '..', '..', 'frontend', 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(body)
}

function sendText(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(message)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_SIZE) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function parseCookies(req) {
  const header = req.headers.cookie
  const cookies = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const name = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()
    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = value
    }
  }
  return cookies
}

// ---------- Сессии ----------

function sessionCookie(token, maxAgeSeconds) {
  const flags = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ]
  if (COOKIE_SECURE) flags.push('Secure')
  return flags.join('; ')
}

function startSession(res, user) {
  const token = generateSessionToken()
  const expiresAt = Date.now() + SESSION_TTL_MS
  createSession(hashToken(token), user.id, expiresAt)
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS / 1000))
}

// Возвращает { userId, username, tokenHash } или null
function getSessionFromRequest(req) {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (!token) return null

  const tokenHash = hashToken(token)
  const session = getSession(tokenHash)
  if (!session) return null

  if (session.expires_at < Date.now()) {
    deleteSession(tokenHash)
    return null
  }

  // Скользящее продление сессии
  touchSession(tokenHash, Date.now() + SESSION_TTL_MS)
  return { userId: session.user_id, username: session.username, tokenHash }
}

// ---------- API: аутентификация ----------

async function handleAuth(req, res, urlPath) {
  const method = req.method

  if (urlPath === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req)
    const username = String(body?.username ?? '').trim()
    const password = String(body?.password ?? '')

    if (!USERNAME_RE.test(username)) {
      return sendJson(res, 400, {
        error: 'Логин: 3–32 символа, латиница, цифры и _ . -',
      })
    }
    if (password.length < 8) {
      return sendJson(res, 400, { error: 'Пароль: минимум 8 символов' })
    }

    purgeExpiredSessions()
    const isFirstUser = countUsers() === 0
    const user = createUser(username, hashPassword(password))
    if (!user) {
      return sendJson(res, 409, { error: 'Этот логин уже занят' })
    }

    // Первый зарегистрированный пользователь получает все «старые» задачи
    if (isFirstUser) claimOrphanTodos(user.id)

    startSession(res, user)
    return sendJson(res, 201, { id: user.id, username: user.username })
  }

  if (urlPath === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req)
    const username = String(body?.username ?? '').trim()
    const password = String(body?.password ?? '')

    const user = getUserByUsername(username)
    if (!user) {
      dummyVerify()
      return sendJson(res, 401, { error: 'Неверный логин или пароль' })
    }
    if (!verifyPassword(password, user.password_hash)) {
      return sendJson(res, 401, { error: 'Неверный логин или пароль' })
    }

    startSession(res, user)
    return sendJson(res, 200, { id: user.id, username: user.username })
  }

  sendJson(res, 404, { error: 'Not found' })
}

// ---------- API: задачи (только для аутентифицированных) ----------

async function handleApi(req, res, urlPath, session) {
  const method = req.method
  const userId = session.userId

  if (urlPath === '/api/health' && method === 'GET') {
    // Открытый health-check (без аутентификации) — для deploy.sh и Docker HEALTHCHECK
    return sendJson(res, 200, { ok: true })
  }

  if (urlPath === '/api/auth/me' && method === 'GET') {
    return sendJson(res, 200, { id: userId, username: session.username })
  }

  if (urlPath === '/api/auth/logout' && method === 'POST') {
    deleteSession(session.tokenHash)
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': sessionCookie('', 0) }
    )
  }

  if (urlPath === '/api/todos' && method === 'GET') {
    return sendJson(res, 200, listTodos(userId))
  }

  if (urlPath === '/api/todos' && method === 'POST') {
    const body = await readBody(req)
    const text = String(body?.text ?? '').trim()
    if (!text) return sendJson(res, 400, { error: 'Поле text обязательно' })
    if (text.length > 200)
      return sendJson(res, 400, { error: 'Максимум 200 символов' })
    return sendJson(res, 201, createTodo(userId, text))
  }

  // ВАЖНО: /api/todos/done проверяем до /api/todos/:id
  if (urlPath === '/api/todos/done' && method === 'DELETE') {
    deleteDoneTodos(userId)
    return sendJson(res, 200, { ok: true })
  }

  const idMatch = urlPath.match(/^\/api\/todos\/(\d+)$/)
  if (idMatch) {
    const id = Number(idMatch[1])

    if (method === 'PATCH') {
      const body = await readBody(req)
      const todo = updateTodo(userId, id, body)
      if (!todo) return sendJson(res, 404, { error: 'Задача не найдена' })
      return sendJson(res, 200, todo)
    }

    if (method === 'DELETE') {
      if (!deleteTodo(userId, id))
        return sendJson(res, 404, { error: 'Задача не найдена' })
      return sendJson(res, 200, { ok: true })
    }
  }

  if (urlPath === '/api/todos' && method === 'DELETE') {
    deleteAllTodos(userId)
    return sendJson(res, 200, { ok: true })
  }

  sendJson(res, 404, { error: 'Not found' })
}

// ---------- Статика (SPA) ----------

function serveStatic(res, urlPath) {
  if (urlPath.includes('..')) return sendText(res, 400, '400 Bad Request')
  if (urlPath === '/') urlPath = '/index.html'

  const filePath = path.join(STATIC_DIR, urlPath)

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      fs.readFile(filePath, (readErr, data) => {
        if (readErr) return sendText(res, 500, '500 Internal Server Error')
        res.writeHead(200, {
          'Content-Type':
            MIME[path.extname(filePath).toLowerCase()] ||
            'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        res.end(data)
      })
    } else {
      // SPA-fallback: всё неизвестное отдаём как index.html
      fs.readFile(path.join(STATIC_DIR, 'index.html'), (readErr, data) => {
        if (readErr) return sendText(res, 404, '404 Not Found (dist не собран)')
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        })
        res.end(data)
      })
    }
  })
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0])

  if (urlPath.startsWith('/api/auth/register')) {
    handleAuth(req, res, urlPath).catch(handleApiError(res))
    return
  }
  if (urlPath.startsWith('/api/auth/login')) {
    handleAuth(req, res, urlPath).catch(handleApiError(res))
    return
  }
  if (urlPath === '/api/health') {
    sendJson(res, 200, { ok: true })
    return
  }

  if (urlPath.startsWith('/api/')) {
    const session = getSessionFromRequest(req)
    if (!session) {
      sendJson(res, 401, { error: 'Требуется вход' })
      return
    }
    handleApi(req, res, urlPath, session).catch(handleApiError(res))
    return
  }

  serveStatic(res, urlPath)
})

function handleApiError(res) {
  return (err) => {
    const status = err?.status || 500
    sendJson(res, status, { error: err?.message || 'Internal error' })
  }
}

purgeExpiredSessions()

server.listen(PORT, HOST, () => {
  console.log(`Backend запущен: http://localhost:${PORT} (API: /api)`)
  console.log(`БД: ${process.env.DB_PATH || 'apps/backend/data/todos.db'}`)
  console.log(`Статика: ${STATIC_DIR}`)
})
