import path from 'path'
import {resolveTradingWorkerInvocation} from '../../lib/trading-worker-runtime'

describe('Compiled production worker without per-child ts-node compiler',()=>{
 const cwd=path.join('/tmp','slt-release')
 const nodeExecutable='/usr/bin/node'
 const compiled=path.join(cwd,'src','dist','sessionRunner.js')
 const nested=path.join(cwd,'src','dist','src','sessionRunner.js')
 test('production uses compiled JavaScript with the same Node binary',()=>{
   const result=resolveTradingWorkerInvocation({
     cwd,nodeEnv:'production',nodeExecutable,
     exists:p=>p===compiled,
   })
   expect(result).toEqual({command:nodeExecutable,args:[compiled],kind:'compiled'})
 })
 test('supports tsc inferred monorepo rootDir without ever falling back to ts-node',()=>{
   const result=resolveTradingWorkerInvocation({
     cwd,nodeEnv:'production',nodeExecutable,
     exists:p=>p===nested,
   })
   expect(result).toEqual({command:nodeExecutable,args:[nested],kind:'compiled'})
 })
 test('missing compiled artifact in production refuses to launch',()=>{
   expect(()=>resolveTradingWorkerInvocation({
     cwd,nodeEnv:'production',nodeExecutable,exists:()=>false,
   })).toThrow(/PRODUCTION_COMPILED_TRADING_WORKER_MISSING_NO_START/)
 })
 test('development retains the original ts-node launch and project config',()=>{
   const result=resolveTradingWorkerInvocation({
     cwd,nodeEnv:'development',nodeExecutable,
     exists:()=>false,
   })
   expect(result.command).toMatch(/ts-node$/)
   expect(result.args).toEqual(['--project',path.join(cwd,'src','tsconfig.json'),
     path.join(cwd,'src','sessionRunner.ts')])
 })
})
