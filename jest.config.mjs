export default {
  testEnvironment: 'node',
  // ESM-проект: тесты пишутся в .mjs (import/export), запуск — через
  // scripts/test.mjs, который добавляет --experimental-vm-modules в NODE_OPTIONS
  testMatch: [
    '**/apps/backend/tests/**/*.test.mjs',
    '**/e2e/**/*.test.mjs',
  ],
  testPathIgnorePatterns: ['/node_modules/'],
  // e2e-тесты поднимают реальный сервер — нужен запас времени
  testTimeout: 20000,
}
