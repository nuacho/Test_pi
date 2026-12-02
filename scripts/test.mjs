#!/usr/bin/env node
// Лаунчер Jest: добавляет --experimental-vm-modules в NODE_OPTIONS (нужно
// для ESM-тестов), не требуя cross-env на Windows/Unix.
// Использование: node scripts/test.mjs [аргументы jest]
//   npm test                — все тесты
//   npm run test:watch      — watch-режим
//   npm run test:e2e        — только e2e
//   npm run test:unit       — только unit
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const nodeOptions = [process.env.NODE_OPTIONS, '--experimental-vm-modules']
  .filter(Boolean)
  .join(' ')

const result = spawnSync('npx', ['jest', '--runInBand', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, NODE_OPTIONS: nodeOptions },
})

process.exit(result.status ?? 1)
