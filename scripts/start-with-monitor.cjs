'use strict'
const { spawn } = require('node:child_process')
const { startRecoveryMonitor } = require('./recovery-monitor.cjs')

// A production worker must not accept sessions on an ephemeral filesystem.
// This reuses the existing full no-broadcast startup gate (including an actual
// mountinfo check, fee wallets, encryption, and all fsync-capable journal paths).
// Render configuration is intentionally NOT modified by this code change.
if(process.env.NODE_ENV==='production'){
  const {spawnSync}=require('node:child_process')
  const checked=spawnSync(process.execPath,
    [require.resolve('./check-release-readiness.cjs')],
    {stdio:'inherit',env:process.env,timeout:30000})
  if(checked.status!==0){
    console.error('[startup] Persistent runtime preflight failed. No trading server started.')
    process.exit(1)
  }
}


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
let automationWorker = null
let automationRestart = null
let shuttingDown = false
function startAutomationWorker(){
  if(shuttingDown || process.env.AUTOMATION_LIVE_ENABLED !== 'true' ||
     process.env.DRY_RUN === 'true') return
  automationWorker = spawn(process.execPath,
    ['-r', require.resolve('../src/node_modules/ts-node/register'),
      require.resolve('../src/automation/worker.ts')],
    {stdio:'inherit', env:process.env})
  automationWorker.once('error',()=>{
    console.error('[automation] worker failed to start')
  })
  automationWorker.once('exit',()=>{
    automationWorker = null
    if(!shuttingDown){
      automationRestart = setTimeout(startAutomationWorker,5000)
      automationRestart.unref()
    }
  })
}
startAutomationWorker()
let shutdownTimer
function shutdown(signal) {
  shuttingDown = true
  clearTimeout(automationRestart)
  if(automationWorker && automationWorker.exitCode === null)
    automationWorker.kill(signal)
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
  shutdown('SIGTERM')
  stopMonitor()
  console.error('[startup] Next server could not start')
  process.exitCode = 1
})
child.once('exit', (code, signal) => {
  shuttingDown = true
  clearTimeout(automationRestart)
  if(automationWorker && automationWorker.exitCode === null)
    automationWorker.kill('SIGTERM')
  stopMonitor()
  clearTimeout(shutdownTimer)
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1)
})
