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

db.exec(`
  CREATE TABLE IF NOT EXISTS todos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    text       TEXT    NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`)

function rowToTodo(row) {
  return {
    id: row.id,
    text: row.text,
    done: Boolean(row.done),
    created_at: row.created_at,
  }
}

export function listTodos() {
  return db
    .prepare('SELECT id, text, done, created_at FROM todos ORDER BY id ASC')
    .all()
    .map(rowToTodo)
}

export function createTodo(text) {
  const result = db
    .prepare('INSERT INTO todos (text, done) VALUES (?, 0)')
    .run(text)
  const row = db
    .prepare('SELECT id, text, done, created_at FROM todos WHERE id = ?')
    .get(result.lastInsertRowid)
  return rowToTodo(row)
}

export function updateTodo(id, { text, done }) {
  const todo = db
    .prepare('SELECT id, text, done FROM todos WHERE id = ?')
    .get(id)
  if (!todo) return null

  const nextText = typeof text === 'string' ? text.trim() : todo.text
  const nextDone = typeof done === 'boolean' ? (done ? 1 : 0) : todo.done

  if (!nextText) {
    deleteTodo(id)
    return null
  }

  db.prepare('UPDATE todos SET text = ?, done = ? WHERE id = ?').run(
    nextText,
    nextDone,
    id,
  )

  const row = db
    .prepare('SELECT id, text, done, created_at FROM todos WHERE id = ?')
    .get(id)
  return rowToTodo(row)
}

export function deleteTodo(id) {
  const result = db.prepare('DELETE FROM todos WHERE id = ?').run(id)
  return result.changes > 0
}

export function deleteDoneTodos() {
  const result = db.prepare('DELETE FROM todos WHERE done = 1').run()
  return result.changes
}

export function deleteAllTodos() {
  const result = db.prepare('DELETE FROM todos').run()
  return result.changes
}
