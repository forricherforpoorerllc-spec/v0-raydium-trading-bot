import {test,expect} from '@playwright/test'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {BASE_URL,getCookie,withCookie} from './helpers'

test.describe('SPL mint metadata fails closed before any mainnet spend',()=>{
 test('requires a real image URI for mint-only launch',async({request})=>{
  const res=await request.post(`${BASE_URL}/api/launch`,{
   headers:withCookie(await getCookie(request)),
   data:{mode:'raydium',createPool:false,name:'No Image Mint QA',symbol:'NIMA',
    adminPrivateKey:bs58.encode(Keypair.generate().secretKey),dryRun:false},
  })
  expect(res.status()).toBe(400)
  expect((await res.json()).error).toMatch(/image is required/i)
 })
 test('requires configured image and metadata uploader before token mint or platform fee',async({request})=>{
  const res=await request.post(`${BASE_URL}/api/launch`,{
   headers:withCookie(await getCookie(request)),
   data:{mode:'raydium',createPool:false,name:'Upload Gate QA',symbol:'UGQA',dryRun:false,
    imageUri:'https://raw.githubusercontent.com/stancemarketingllc-del/1/main/qa/fixtures/token2022-metadata.svg',
    adminPrivateKey:bs58.encode(Keypair.generate().secretKey)},
  })
  expect(res.status()).toBe(503)
  expect((await res.json()).error).toMatch(/PINATA_JWT/)
 })
})
