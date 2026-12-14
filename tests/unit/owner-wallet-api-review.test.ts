/** Owner console GET contract: read-only 48h archived wallet review, never transaction authorization. */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {Keypair} from '@solana/web3.js'
import {NextRequest,NextResponse} from 'next/server'
import {GET} from '../../app/api/admin/wallets/route'
import {requireAdminToken} from '../../lib/admin-auth'
import {readRecoveryFile} from '../../lib/wallet-recovery'
import {getConnectionWithFallback} from '../../lib/rpc'

jest.mock('@/lib/admin-auth',()=>({requireAdminToken:jest.fn()}))
jest.mock('@/lib/wallet-recovery',()=>({readRecoveryFile:jest.fn()}))
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}))
const gate=requireAdminToken as jest.Mock
const inventory=readRecoveryFile as jest.Mock
const rpc=getConnectionWithFallback as jest.Mock
const user='owner-user-qa'
const sessionId='owned-session-qa'
const wallet=Keypair.generate().publicKey.toBase58()
const admin=Keypair.generate().publicKey.toBase58()
const request=()=>new NextRequest('https://example.com/api/admin/wallets?userId='+user)

describe('owner-only wallet review API',()=>{
  const oldDir=process.env.SESSION_DIR
  let dir:string
  beforeEach(()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'owner-wallet-api-'))
    process.env.SESSION_DIR=dir
    gate.mockReturnValue(null)
    inventory.mockReturnValue([{
      sessionId,userId:user,lap:1,role:'trading',
      publicKey:wallet,privateKey:'SHOULD_NEVER_LEAK',
      tokenAddress:'',createdAt:'2025-01-01T00:00:00Z',
    }])
    rpc.mockResolvedValue({
      getBalance:jest.fn(async()=>100_000_000),
      getTokenAccountsByOwner:jest.fn(),
    })
  })
  afterEach(()=>{
    fs.rmSync(dir,{recursive:true,force:true})
    if(oldDir===undefined)delete process.env.SESSION_DIR
    else process.env.SESSION_DIR=oldDir
  })
  test('an unauthorized caller sees no wallets and performs no RPC read',async()=>{
    gate.mockReturnValue(NextResponse.json({ok:false,error:'Unauthorized'},{status:401}))
    const result=await GET(request())
    expect(result.status).toBe(401)
    expect(inventory).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
  test('archived wallet is due for 48h owner review independent of session closure',async()=>{
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},wallets:[],holderWallets:[],
      archivedWallets:[{address:wallet,
        archivedAt:new Date(Date.now()-72*3600_000).toISOString()}],
    }))
    const response=await GET(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const json=await response.json()
    expect(json.ok).toBe(true)
    expect(json.data[0]).toMatchObject({
      publicKey:wallet,solBalance:0.1,balanceVerified:true,
      ownerRecoveryReview:{
        status:'review_due',reviewDue:true,automaticPayeeTransferAuthorized:false,
      },
    })
    expect(JSON.stringify(json)).not.toContain('SHOULD_NEVER_LEAK')
    expect(rpc).toHaveBeenCalledTimes(1)
  })
  test('owner GET cannot report recovery due before the full 48-hour archive window',async()=>{
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},wallets:[],holderWallets:[],
      archivedWallets:[{address:wallet,
        archivedAt:new Date(Date.now()-47*3600_000).toISOString()}],
    }))
    const response=await GET(request())
    expect(response.status).toBe(200)
    const body=await response.json()
    expect(body.data[0].ownerRecoveryReview).toMatchObject({
      status:'under_48_hours',reviewDue:false,
      automaticPayeeTransferAuthorized:false,
    })
  })
  test('unverified archive date does not grant payee status',async()=>{
    const response=await GET(request())
    const json=await response.json()
    expect(json.data[0].ownerRecoveryReview.status).toBe('archival_date_unverified')
    expect(json.data[0].ownerRecoveryReview.automaticPayeeTransferAuthorized).toBe(false)
  })
  test('RPC outage fails closed with no fabricated balances or leaked provider key',async()=>{
    rpc.mockResolvedValue({
      getBalance:jest.fn(async()=>{throw Error('secret rpc url token ABC')}),
    })
    const response=await GET(request())
    expect(response.status).toBe(503)
    const json=await response.json()
    expect(json.ok).toBe(false)
    expect(json).not.toHaveProperty('data')
    expect(JSON.stringify(json)).not.toContain('ABC')
  })
})
