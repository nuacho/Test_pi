import { hashPassword, verifyPassword, dummyVerify, generateSessionToken, hashToken } from '../src/auth.js'

describe('auth: пароли', () => {
  test('hashPassword → verifyPassword: верный пароль проходит', () => {
    const hash = hashPassword('password123')
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(verifyPassword('password123', hash)).toBe(true)
  })

  test('неверный пароль не проходит', () => {
    const hash = hashPassword('password123')
    expect(verifyPassword('wrong-password', hash)).toBe(false)
  })

  test('у одинаковых паролей разные соли → разные хеши', () => {
    const a = hashPassword('same-password')
    const b = hashPassword('same-password')
    expect(a).not.toBe(b)
    expect(verifyPassword('same-password', a)).toBe(true)
    expect(verifyPassword('same-password', b)).toBe(true)
  })

  test('битый/поддельный хеш → false, без исключений', () => {
    expect(verifyPassword('x', 'not-a-valid-hash')).toBe(false)
    expect(verifyPassword('x', '')).toBe(false)
    expect(verifyPassword('x', 'md5$1$2$3$abc$def')).toBe(false)
  })

  test('dummyVerify выполняется без ошибок (защита от timing-атак)', () => {
    expect(() => dummyVerify()).not.toThrow()
  })
})

describe('auth: сессии', () => {
  test('токены уникальны', () => {
    const tokens = new Set(Array.from({ length: 100 }, () => generateSessionToken()))
    expect(tokens.size).toBe(100)
  })

  test('hashToken детерминирован и не совпадает с исходным токеном', () => {
    const token = generateSessionToken()
    const hash1 = hashToken(token)
    const hash2 = hashToken(token)
    expect(hash1).toBe(hash2)
    expect(hash1).not.toBe(token)
    expect(hash1).toHaveLength(64) // sha256 hex
  })
})
