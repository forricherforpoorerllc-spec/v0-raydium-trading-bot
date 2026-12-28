'use strict'
// Build-only RAM optimization. Transpile exactly the same trading TypeScript,
// keeping direct pool discovery and the authorized forwarding module as
// separate CommonJS modules to preserve runtime resolution and test hooks.
// No trading behavior, wallet custody, fee policy or submission code changes.
const path = require('node:path')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const bot = path.join(root, 'src')
const esbuild = (...args) => execFileSync('npm', [
  'exec', '--yes', '--package=esbuild@0.25.12', '--', 'esbuild',
  ...args, '--bundle', '--platform=node', '--format=cjs',
  '--packages=external', '--log-level=warning',
], { cwd: root, stdio: 'inherit', timeout: 180000 })
esbuild('src/pool-keys.ts', 'src/authorizedSpotForward.ts', '--outdir=src')
esbuild('src/sessionRunner.ts',
  '--external:./pool-keys',
  '--external:./authorizedSpotForward',
  '--outfile=src/sessionRunner.compiled.cjs')
for (const file of ['pool-keys.js', 'authorizedSpotForward.js', 'sessionRunner.compiled.cjs']) {
  const full = path.join(bot, file)
  if (!fs.statSync(full).size) throw Error('COMPILED_TRADING_ASSET_EMPTY: ' + file)
  execFileSync(process.execPath, ['--check', full], { stdio: 'inherit' })
}
console.log('[build] Trading worker compiled and syntax verified (no change to trading logic)')
