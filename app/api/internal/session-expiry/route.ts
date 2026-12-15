import {NextRequest,NextResponse} from 'next/server'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {timingSafeEqual} from 'node:crypto'
import {getSessionManager} from '@/lib/session-manager'
import {
  readTemporaryLease,isTemporaryLeaseExpired,markTemporaryLeaseExpired,
} from '@/lib/temporary-session-lease'

export const runtime='nodejs'
export const maxDuration=300

/** Scheduled temporary-session lifecycle. Does not read private keys,
 * transfer funds, or change the owner fee/recovery destination.
 * A live worker must exit before marking its session expired. */
export async function POST(req:NextRequest){
  const secret=process.env.CRON_SECRET?.trim()
  if(!secret)return NextResponse.json({ok:false,error:'Session expiry scheduler not configured'},{status:503})
  const expected=Buffer.from('Bearer '+secret)
  const actual=Buffer.from(req.headers.get('authorization')||'')
  if(expected.length!==actual.length||!timingSafeEqual(expected,actual))
    return NextResponse.json({ok:false,error:'Unauthorized'},{status:401})

  const dir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions')
  const result={due:0,stopRequested:0,expired:0,blocked:0,legacySkipped:0,transfers:0}
  const mgr=getSessionManager()
  try{
    const names=fs.readdirSync(dir).filter(f=>f.endsWith('_session.json'))
    for(const filename of names){
      const id=filename.slice(0,-'_session.json'.length)
      let lease
      try{lease=readTemporaryLease(id,dir)}catch{result.blocked++;continue}
      if(!lease){result.legacySkipped++;continue}
      if(!isTemporaryLeaseExpired(lease))continue
      result.due++
      if(lease.expiredAt!==null){result.expired++;continue}
      // Preserve settlement while stopping: a status alone is insufficient
      // when a durable process or interruption marker still exists.
      const pid=path.join(dir,id+'.pid')
      const interrupted=path.join(dir,id+'.interrupted')
      const live=mgr.getStatus(id)
      if(['running','paused','starting','stopping'].includes(live)){
        if(live!=='stopping'){
          try{await mgr.stopSession(id);result.stopRequested++}
          catch{result.blocked++}
        }else result.blocked++
        continue
      }
      if(fs.existsSync(pid)||fs.existsSync(interrupted)){
        result.blocked++
        continue
      }
      // Authorization of any subsequent wallet movement remains independent.
      // An expired session is a completed temporary access lifecycle, not
      // proof of zero balances or permission to seize customer assets.
      markTemporaryLeaseExpired(id,dir)
      result.expired++
    }
    // Standalone token creation does not spawn a trading worker. Its
    // generated funding wallet has its own recovery reference and the same
    // 12-hour lease. Expiry is an inventory action, never a fund transfer.
    const launchDir=path.join(dir,'.temporary-token-launches')
    if(fs.existsSync(launchDir)){
      for(const name of fs.readdirSync(launchDir).filter(x=>x.endsWith('.json'))){
        const launchId=name.slice(0,-5)
        let lease
        try{lease=readTemporaryLease(launchId,dir)}catch{result.blocked++;continue}
        if(!lease){result.blocked++;continue}
        if(!isTemporaryLeaseExpired(lease))continue
        result.due++
        try{
          markTemporaryLeaseExpired(launchId,dir)
          result.expired++
        }catch{result.blocked++}
      }
    }
    return NextResponse.json({ok:result.blocked===0,...result},{
      status:result.blocked===0?200:503,
      headers:{'Cache-Control':'no-store'},
    })
  }catch{
    return NextResponse.json({ok:false,error:'Temporary session expiry scan incomplete',...result},{status:503})
  }
}
