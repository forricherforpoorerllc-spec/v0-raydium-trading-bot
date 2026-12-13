import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {assessOwnerRecoveryReview} from '../../lib/owner-recovery-review'

describe('owner 48-hour read-only archived-wallet review',()=>{
  const id='owner-review-qa'
  const user='user-qa'
  const admin='admin-wallet-qa'
  const archived='archived-wallet-qa'
  const active='active-wallet-qa'
  let dir:string
  const now=Date.parse('2026-12-13T20:00:00Z')
  const item=(pk=archived,role='trading')=>({
    sessionId:id,userId:user,publicKey:pk,role,
  })
  function write(archivedAt:unknown,extra:Record<string,unknown>={}){
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},
      wallets:[{address:active}],
      holderWallets:[],
      archivedWallets:[{address:archived,archivedAt}],
      ...extra,
    }))
  }
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'owner-review-'))
  })
  afterEach(()=>{
    fs.rmSync(dir,{force:true,recursive:true})
  })
  test('after verified 48h archiving, only flags for owner review (not payment)',()=>{
    const when=new Date(now-49*3600_000).toISOString()
    write(when)
    const row=assessOwnerRecoveryReview(item(),now,dir)
    expect(row).toMatchObject({
      status:'review_due',archivedAt:when,
      reviewDue:true,automaticPayeeTransferAuthorized:false,
    })
    expect(row.reviewDueAt).toBe(new Date(now-3600_000).toISOString())
  })
  test('newly archived funds are not due even if wallet was generated years ago',()=>{
    write(new Date(now-47*3600_000).toISOString())
    const row=assessOwnerRecoveryReview(item(),now,dir)
    expect(row.status).toBe('under_48_hours')
    expect(row.reviewDue).toBe(false)
    expect(row.automaticPayeeTransferAuthorized).toBe(false)
  })
  test('archived wallet at exact 48h is review due, not automatically payable',()=>{
    write(new Date(now-48*3600_000).toISOString())
    const row=assessOwnerRecoveryReview(item(),now,dir)
    expect(row.status).toBe('review_due')
    expect(row.automaticPayeeTransferAuthorized).toBe(false)
  })
  test('never offers review for session administrator, live or holder wallet',()=>{
    write(new Date(now-100*3600_000).toISOString())
    expect(assessOwnerRecoveryReview(item(admin,'admin'),now,dir).status)
      .toBe('not_applicable')
    expect(assessOwnerRecoveryReview(item(active),now,dir).status)
      .toBe('active_or_interrupted')
    expect(assessOwnerRecoveryReview(item('other-wallet'),now,dir).status)
      .toBe('not_archived')
    write(new Date(now-100*3600_000).toISOString(),{
      holderWallets:[{address:archived}],
    })
    expect(assessOwnerRecoveryReview(item(),now,dir).status)
      .toBe('active_or_interrupted')
  })
  test('PID or interruption fence blocks review at any age',()=>{
    write(new Date(now-72*3600_000).toISOString())
    fs.writeFileSync(path.join(dir,id+'.pid'),'1234')
    expect(assessOwnerRecoveryReview(item(),now,dir).status)
      .toBe('active_or_interrupted')
    fs.unlinkSync(path.join(dir,id+'.pid'))
    fs.writeFileSync(path.join(dir,id+'.interrupted'),'{}')
    expect(assessOwnerRecoveryReview(item(),now,dir).status)
      .toBe('active_or_interrupted')
  })
  test.each([undefined,null,'invalid',new Date(now+100000).toISOString()])(
    'unverified archival timestamp %# is not eligible',
    timestamp=>{
      write(timestamp)
      const row=assessOwnerRecoveryReview(item(),now,dir)
      expect(row.status).toBe('archival_date_unverified')
      expect(row.reviewDue).toBe(false)
    },
  )
  test('corrupt session or mismatched owner fails closed',()=>{
    fs.writeFileSync(path.join(dir,id+'_session.json'),'{broken')
    expect(assessOwnerRecoveryReview(item(),now,dir).status)
      .toBe('archival_date_unverified')
    write(new Date(now-72*3600_000).toISOString(),{userId:'other-user'})
    expect(assessOwnerRecoveryReview(item(),now,dir).status)
      .toBe('archival_date_unverified')
  })
})
