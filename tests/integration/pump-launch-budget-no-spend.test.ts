import { test, expect } from '@playwright/test'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {BASE_URL,getCookie,withCookie} from './helpers'

const TEST_IMAGE='https://raw.githubusercontent.com/stancemarketingllc-del/1/main/qa/fixtures/token2022-metadata.svg'
const input=()=>({
 mode:'pumpfun',name:'No Broadcast QA',symbol:'NBQA',
 description:'Insufficient wallet SOL must fail before Pinata upload, fee or Jito.',
 imageUri:TEST_IMAGE,
 adminPrivateKey:bs58.encode(Keypair.generate().secretKey),
 snipeCount:0,devBuySol:0, jitoTipLamports:100000,dryRun:false,
})

test.describe('Pump.fun API — no-spend launch gate',()=>{
 test('server dry-run rejects a live launch request before wallet or network work',async({request})=>{
  const res=await request.post(`${BASE_URL}/api/launch`,{
   headers:withCookie(await getCookie(request)),data:input(),
  })
  expect(res.status()).toBe(409)
  const json=await res.json()
  expect(json.ok).toBe(false)
  expect(json.error).toMatch(/DRY_RUN_LIVE_LAUNCH_DISABLED/)
 })
 test('invalid launch inputs fail closed without reaching an upload or a trade',async({request})=>{
  const res=await request.post(`${BASE_URL}/api/launch`,{
   headers:withCookie(await getCookie(request)),data:{...input(),dryRun:true,snipeCount:-1},
  })
  expect(res.status()).toBe(400)
  const json=await res.json()
  expect(json.error).toMatch(/COUNT_OUT_OF_RANGE/)
 })
})
