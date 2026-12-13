'use strict'
const { spawn } = require('node:child_process')
const { startRecoveryMonitor } = require('./recovery-monitor.cjs')

const args = process.argv.slice(2)
let port = process.env.PORT || '3000'
for (let i = 0; i < args.length; i++) {
  if (args[i] === '-p' || args[i] === '--port') port = args[i + 1] || ''
  else if (args[i].startsWith('--port=')) port = args[i].slice(7)
}
const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', ...args], {
  stdio: 'inherit', env: process.env,
})
const stopMonitor = startRecoveryMonitor({ port })
let shutdownTimer
function shutdown(signal) {
  stopMonitor()
  if (child.exitCode === null && child.signalCode === null) {
    child.kill(signal)
    shutdownTimer = setTimeout(() => child.kill('SIGKILL'), 10000)
    shutdownTimer.unref()
  }
}
process.once('SIGTERM', () => shutdown('SIGTERM'))
process.once('SIGINT', () => shutdown('SIGINT'))
child.once('error', () => {
  stopMonitor()
  console.error('[startup] Next server could not start')
  process.exitCode = 1
})
child.once('exit', (code, signal) => {
  stopMonitor()
  clearTimeout(shutdownTimer)
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1)
})
