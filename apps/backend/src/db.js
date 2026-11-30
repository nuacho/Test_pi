import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Путь к файлу БД можно переопределить переменной окружения DB_PATH
// (в Docker-контейнере это volume-каталог).
const DB_PATH =
  process.env.DB_PATH || path.join(__dirname, '..', 'data', 'todos.db')

mkdirSync(path.dirname(DB_PATH), { recursive: true })

const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA foreign_keys = ON')

// ---------- Миграции (идемпотентные, выполняются при старте) ----------

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS todos (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      text       TEXT    NOT NULL,
      done       INTEGER NOT NULL DEFAULT 0,
      created_at TEXT    NOT NULL DEFAULT (datetime('now')),
      user_id    INTEGER REFERENCES users(id)
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT    NOT NULL,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT    PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `)

  // Для старых БД (до введения пользователей): добавляем колонку, если её нет
  const columns = db.prepare('PRAGMA table_info(todos)').all()
  if (!columns.some((c) => c.name === 'user_id')) {
    db.exec(
      'ALTER TABLE todos ADD COLUMN user_id INTEGER REFERENCES users(id)'
    )
  }

  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_todos_user ON todos(user_id)'
  )
}

migrate()

// ---------- Задачи (все операции — только в рамках одного пользователя) ----------

function rowToTodo(row) {
  return {
    id: row.id,
    text: row.text,
    done: Boolean(row.done),
    created_at: row.created_at,
  }
}

export function listTodos(userId) {
  return db
    .prepare(
      'SELECT id, text, done, created_at FROM todos WHERE user_id = ? ORDER BY id ASC'
    )
    .all(userId)
    .map(rowToTodo)
}

export function createTodo(userId, text) {
  const result = db
    .prepare('INSERT INTO todos (text, done, user_id) VALUES (?, 0, ?)')
    .run(text, userId)
  const row = db
    .prepare(
      'SELECT id, text, done, created_at FROM todos WHERE id = ? AND user_id = ?'
    )
    .get(result.lastInsertRowid, userId)
  return rowToTodo(row)
}

export function updateTodo(userId, id, { text, done }) {
  const todo = db
    .prepare('SELECT id, text, done FROM todos WHERE id = ? AND user_id = ?')
    .get(id, userId)
  if (!todo) return null

  const nextText = typeof text === 'string' ? text.trim() : todo.text
  const nextDone = typeof done === 'boolean' ? (done ? 1 : 0) : todo.done

  if (!nextText) {
    deleteTodo(userId, id)
    return null
  }

  db.prepare('UPDATE todos SET text = ?, done = ? WHERE id = ? AND user_id = ?').run(
    nextText,
    nextDone,
    id,
    userId
  )

  const row = db
    .prepare(
      'SELECT id, text, done, created_at FROM todos WHERE id = ? AND user_id = ?'
    )
    .get(id, userId)
  return rowToTodo(row)
}

export function deleteTodo(userId, id) {
  const result = db
    .prepare('DELETE FROM todos WHERE id = ? AND user_id = ?')
    .run(id, userId)
  return result.changes > 0
}

export function deleteDoneTodos(userId) {
  const result = db
    .prepare('DELETE FROM todos WHERE done = 1 AND user_id = ?')
    .run(userId)
  return result.changes
}

export function deleteAllTodos(userId) {
  const result = db
    .prepare('DELETE FROM todos WHERE user_id = ?')
    .run(userId)
  return result.changes
}

// Привязка «старых» задач (до введения пользователей) к первому
// зарегистрированному пользователю — см. спек docs/tasks/2026-11-30-user-auth.md
export function claimOrphanTodos(userId) {
  return db
    .prepare('UPDATE todos SET user_id = ? WHERE user_id IS NULL')
    .run(userId).changes
}

// ---------- Пользователи ----------

export function countUsers() {
  return db.prepare('SELECT COUNT(*) AS n FROM users').get().n
}

// Возвращает { id, username } или null, если логин занят (UNIQUE constraint)
export function createUser(username, passwordHash) {
  try {
    const result = db
      .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
      .run(username, passwordHash)
    return { id: Number(result.lastInsertRowid), username }
  } catch (error) {
    const marker = `${error?.code || ''} ${error?.message || ''}`
    if (marker.includes('SQLITE_CONSTRAINT') || marker.includes('UNIQUE constraint')) {
      return null
    }
    throw error
  }
}

export function getUserByUsername(username) {
  return (
    db
      .prepare('SELECT id, username, password_hash FROM users WHERE username = ?')
      .get(username) || null
  )
}

// ---------- Сессии (expires_at — epoch ms) ----------

export function createSession(tokenHash, userId, expiresAtMs) {
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'
  ).run(tokenHash, userId, expiresAtMs)
}

export function getSession(tokenHash) {
  return (
    db
      .prepare(
        `SELECT s.token_hash, s.expires_at, s.user_id, u.username
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) || null
  )
}

export function touchSession(tokenHash, expiresAtMs) {
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(
    expiresAtMs,
    tokenHash
  )
}

export function deleteSession(tokenHash) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash)
}

export function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
}
