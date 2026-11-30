import crypto from 'node:crypto'

// Параметры scrypt — минимум по рекомендациям OWASP
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 }
const KEY_LENGTH = 64

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 дней
export const SESSION_COOKIE = 'todo_session'

// ---------- Пароли ----------

// Формат хранения: scrypt$N$r$p$<salt_b64>$<hash_b64>
export function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS)
  return [
    'scrypt',
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString('base64'),
    hash.toString('base64'),
  ].join('$')
}

export function verifyPassword(password, stored) {
  try {
    const [algo, n, r, p, saltB64, hashB64] = String(stored).split('$')
    if (algo !== 'scrypt') return false
    const salt = Buffer.from(saltB64, 'base64')
    const expected = Buffer.from(hashB64, 'base64')
    const actual = crypto.scryptSync(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    })
    return crypto.timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

// Фиктивная проверка: выравнивает время ответа для несуществующего логина,
// чтобы нельзя было отличить «нет такого пользователя» от «неверный пароль»
export function dummyVerify() {
  crypto.scryptSync('dummy-password', Buffer.alloc(16), KEY_LENGTH, SCRYPT_PARAMS)
}

// ---------- Сессии ----------

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url')
}

// В БД храним только хеш токена: утечка БД не даёт живых сессий
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}
