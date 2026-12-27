/** Deterministic, no-IO selection of the trading worker's executable.
 * Existing journal, PID and parent-start fences live in session-manager
 * and must remain unchanged in the compiled production mode.
 */
import path from 'path'

export interface WorkerInvocation{
  command:string
  args:string[]
  kind:'compiled'|'typescript'
}
export function resolveTradingWorkerInvocation(opts:{
  cwd:string
  nodeEnv:string|undefined
  nodeExecutable:string
  exists:(candidate:string)=>boolean
}):WorkerInvocation{
  const dir=path.join(opts.cwd,'src')
  if(opts.nodeEnv==='production'){
    // Depending on tsconfig's inferred rootDir, tsc emits one of these two
    // locations. Both are under src/ so src/node_modules resolves normally.
    const candidates=[
      path.join(dir,'dist','sessionRunner.js'),
      path.join(dir,'dist','src','sessionRunner.js'),
    ]
    const runner=candidates.find(opts.exists)
    if(!runner)throw Error('PRODUCTION_COMPILED_TRADING_WORKER_MISSING_NO_START')
    return {command:opts.nodeExecutable,args:[runner],kind:'compiled'}
  }
  const candidates=[
    path.join(dir,'node_modules','.bin','ts-node'),
    path.join(opts.cwd,'node_modules','.bin','ts-node'),
  ]
  const tsNode=candidates.find(opts.exists)??candidates[0]!
  return {command:tsNode,args:[
    '--project',path.join(dir,'tsconfig.json'),
    path.join(dir,'sessionRunner.ts'),
  ],kind:'typescript'}
}
