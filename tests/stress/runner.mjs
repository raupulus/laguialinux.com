#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const registerPath = path.join(__dirname, 'register-loader.mjs')

const suites = [
  'api-client-stress.mjs',
  'adversarial-edge-cases.mjs',
  'challenger-deep-stress.mjs',
]

for (const suite of suites) {
  execFileSync(
    process.execPath,
    ['--no-warnings', '--import', registerPath, path.join(__dirname, suite)],
    { stdio: 'inherit' }
  )
}
