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
} from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PORT = Number(process.env.PORT) || 3001
const HOST = process.env.HOST || '0.0.0.0'
const MAX_BODY_SIZE = 10 * 1024 // 10 КБ — больше чем достаточно для текста задачи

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

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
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

// ---------- API ----------
async function handleApi(req, res, urlPath) {
  const method = req.method

  if (urlPath === '/api/todos' && method === 'GET') {
    return sendJson(res, 200, listTodos())
  }

  if (urlPath === '/api/todos' && method === 'POST') {
    const body = await readBody(req)
    const text = String(body?.text ?? '').trim()
    if (!text) return sendJson(res, 400, { error: 'Поле text обязательно' })
    if (text.length > 200)
      return sendJson(res, 400, { error: 'Максимум 200 символов' })
    return sendJson(res, 201, createTodo(text))
  }

  // ВАЖНО: /api/todos/done проверяем до /api/todos/:id
  if (urlPath === '/api/todos/done' && method === 'DELETE') {
    deleteDoneTodos()
    return sendJson(res, 200, { ok: true })
  }

  const idMatch = urlPath.match(/^\/api\/todos\/(\d+)$/)
  if (idMatch) {
    const id = Number(idMatch[1])

    if (method === 'PATCH') {
      const body = await readBody(req)
      const todo = updateTodo(id, body)
      if (!todo) return sendJson(res, 404, { error: 'Задача не найдена' })
      return sendJson(res, 200, todo)
    }

    if (method === 'DELETE') {
      if (!deleteTodo(id))
        return sendJson(res, 404, { error: 'Задача не найдена' })
      return sendJson(res, 200, { ok: true })
    }
  }

  if (urlPath === '/api/todos' && method === 'DELETE') {
    deleteAllTodos()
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

  if (urlPath.startsWith('/api/')) {
    handleApi(req, res, urlPath).catch((err) => {
      const status = err?.status || 500
      sendJson(res, status, { error: err?.message || 'Internal error' })
    })
  } else {
    serveStatic(res, urlPath)
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Backend запущен: http://localhost:${PORT} (API: /api/todos)`)
  console.log(`БД: ${process.env.DB_PATH || 'apps/backend/data/todos.db'}`)
  console.log(`Статика: ${STATIC_DIR}`)
})
