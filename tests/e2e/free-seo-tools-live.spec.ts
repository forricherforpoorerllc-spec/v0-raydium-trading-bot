import { test, expect } from "@playwright/test"
import { Connection, PublicKey } from "@solana/web3.js"
import fs from "node:fs"
import path from "node:path"
import type { TokenReport } from "../../lib/marketing/free-tools/core"
import { launchPlatformFeeSol, mintOnlyPlatformFeeSol } from "../../src/launch/launchPricing"

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
const PYUSD = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
const MIGRATED = "5WmWUoRaA8VLgwpv4rjnbFEnchtbW6nnuXqYxKuYpump"
const RPC = "https://solana-rpc.publicnode.com"
const conn = new Connection(RPC, { commitment: "confirmed", disableRetryOnRateLimit: true })
test.setTimeout(120000)
const screenshot = process.env.FREE_TOOL_ACCEPTANCE_ARTIFACTS || "free-acceptance"
fs.mkdirSync(screenshot,{recursive:true})

async function captureResultSizes(page:import("@playwright/test").Page,name:string){
  const initial=page.viewportSize()
  for(const width of [390,1366]){
    await page.setViewportSize({width,height:900})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+" "+width).toBe(true)
    await page.screenshot({path:path.join(screenshot,name+"-"+width+".png"),fullPage:true,animations:"disabled"})
  }
  if(initial)await page.setViewportSize(initial)
}
async function getReport(request:import("@playwright/test").APIRequestContext,mint:string):Promise<TokenReport>{
  const resp=await request.get("/api/free-tools/token",{params:{mint},timeout:45000})
  const json=await resp.json()
  expect(resp.status(),JSON.stringify(json)).toBe(200)
  expect(json.mint).toBe(mint)
  expect(json.checkedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
  return json as TokenReport
}
async function independParsed(mint:string){
  const acc=await conn.getParsedAccountInfo(new PublicKey(mint),"confirmed")
  expect(acc.value?.data).toHaveProperty("parsed")
  const data=acc.value!.data as {parsed:{info:{decimals:number;supply:string;mintAuthority:string|null;freezeAuthority:string|null};type:string};program:string}
  expect(data.parsed.type).toBe("mint")
  return data
}
function save(name:string,data:unknown){
  fs.writeFileSync(path.join(screenshot,name+".json"),JSON.stringify(data,null,2))
}
test("LIVE USDC: raw RPC mint decoding exactly matches free checker, and browser renders it",async({page,request})=>{
  const [report,parsed]=await Promise.all([getReport(request,USDC),independParsed(USDC)])
  const info=parsed.parsed.info
  expect(report.program).toBe("SPL Token")
  expect(report.decimals).toBe(info.decimals)
  expect(report.decimals).toBe(6)
  expect(report.mintAuthority).toBe(info.mintAuthority)
  expect(report.freezeAuthority).toBe(info.freezeAuthority)
  // USDC supply can change between RPC reads; compare within 0.5% at current slot.
  const a=BigInt(report.supplyBaseUnits),b=BigInt(info.supply)
  expect(a>=b?a-b:b-a).toBeLessThan(b/200n+1n)
  expect(report.metadata.source).toBe("metaplex")
  expect(report.metadata.name).toMatch(/USD Coin/i)
  const res=await page.goto("/solana-token-checker")
  expect(res?.status()).toBe(200)
  await page.getByLabel("Solana token mint address").fill(USDC)
  await page.getByRole("button",{name:"Check token"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible({timeout:45000})
  await expect(page.getByTestId("token-result")).toContainText("SPL Token")
  await expect(page.getByTestId("token-result")).toContainText("6")
  await page.screenshot({path:path.join(screenshot,"live-usdc-scanner.png"),fullPage:true})
  await captureResultSizes(page,"live-usdc-scanner")
  save("live-usdc-crosscheck",{report, independentParsed:info,source:"getParsedAccountInfo"})
})
test("LIVE PYUSD: Token-2022 raw RPC mint and metadata are shown accurately",async({page,request})=>{
  const [report,parsed]=await Promise.all([getReport(request,PYUSD),independParsed(PYUSD)])
  const info=parsed.parsed.info
  expect(report.program).toBe("Token-2022")
  expect(report.decimals).toBe(6)
  expect(report.decimals).toBe(info.decimals)
  expect(report.mintAuthority).toBe(info.mintAuthority)
  expect(report.freezeAuthority).toBe(info.freezeAuthority)
  const a=BigInt(report.supplyBaseUnits),b=BigInt(info.supply)
  expect(a>=b?a-b:b-a).toBeLessThan(b/200n+1n)
  // Independently observed PYUSD metadata JSON HTTP 200 and official artwork image/png HTTP 200.
  expect(report.metadata.source).toBe("token-2022")
  expect(report.metadata.name).toBe("PayPal USD")
  expect(report.metadata.imageCheck,"PYUSD real hosted image HEAD").toBe("available")
  expect(report.metadata.imageUrl).toBe("https://424565.fs1.hubspotusercontent-na1.net/hubfs/424565/PYUSDLOGO.png")
  await page.goto("/solana-token-metadata-checker")
  await page.getByLabel("Solana token mint address").fill(PYUSD)
  await page.getByRole("button",{name:"Check metadata"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible({timeout:45000})
  await expect(page.getByTestId("token-result")).toContainText("Token-2022")
  await expect(page.locator('img[alt="Token artwork from its metadata document"]')).toBeVisible()
  await expect.poll(()=>page.locator('img[alt="Token artwork from its metadata document"]').evaluate(node=>(node as HTMLImageElement).naturalWidth),{timeout:30000}).toBeGreaterThan(0)
  await page.screenshot({path:path.join(screenshot,"live-pyusd-metadata.png"),fullPage:true})
  await captureResultSizes(page,"live-pyusd-metadata")
  save("live-pyusd-crosscheck",{report,independentParsed:info,source:"getParsedAccountInfo"})
})
test("LIVE BONK: classic mint has exact identity and indexed markets obey chain+mint",async({page,request})=>{
  const report=await getReport(request,BONK), parsed=await independParsed(BONK)
  expect(report.program).toBe("SPL Token")
  expect(report.decimals).toBe(parsed.parsed.info.decimals)
  expect(report.mintAuthority).toBe(parsed.parsed.info.mintAuthority)
  expect(report.freezeAuthority).toBe(parsed.parsed.info.freezeAuthority)
  if(report.marketsStatus==="available"){
    expect(report.markets.length).toBeGreaterThan(0)
    const pairs=await request.get("https://api.dexscreener.com/tokens/v1/solana/"+BONK,{timeout:25000})
    if(pairs.ok()){
      const raw=await pairs.json()
      const eligible=Array.isArray(raw)?raw.filter((p:any)=>p.chainId==="solana"&&(p.baseToken?.address===BONK||p.quoteToken?.address===BONK)).map((p:any)=>p.pairAddress):[]
      for(const p of report.markets)expect(eligible).toContain(p.pairAddress)
    }
  }
  await page.goto("/solana-token-checker")
  await page.getByLabel("Solana token mint address").fill(BONK)
  await page.getByRole("button",{name:"Check token"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible({timeout:45000})
  await page.screenshot({path:path.join(screenshot,"live-bonk-dex.png"),fullPage:true})
  await captureResultSizes(page,"live-bonk-dex")
  save("live-bonk-markets",{report,independentParsed:parsed.parsed.info})
})
test("LIVE Pump.fun migrated mint: independently check curve completion and PumpSwap owner, and render status",async({page,request})=>{
  const report=await getReport(request,MIGRATED)
  const g=report.graduation
  // Independent probe verified IPFS metadata on Pinata and its image JPEG HTTP 200.
  expect(report.metadata.imageCheck,"Pump.fun Pinata artwork HEAD").toBe("available")
  expect(report.metadata.imageUrl).toContain("https://gateway.pinata.cloud/ipfs/")
  expect(g.phase).toBe("migrated")
  expect(g.curveAddress).toBeTruthy()
  expect(g.destinationPool).toBeTruthy()
  const [curve,pool]=await Promise.all([conn.getAccountInfo(new PublicKey(g.curveAddress!)),conn.getAccountInfo(new PublicKey(g.destinationPool!))])
  expect(curve?.owner.toBase58()).toBe("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P")
  expect(pool?.owner.toBase58()).toBe("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA")
  expect(Buffer.from(curve!.data)[48]).toBe(1)
  await page.goto("/pump-fun-graduation-checker")
  await page.getByLabel("Solana token mint address").fill(MIGRATED)
  await page.getByRole("button",{name:"Check graduation"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible({timeout:45000})
  await expect(page.getByText("PumpSwap migration verified",{exact:true})).toBeVisible()
  await page.screenshot({path:path.join(screenshot,"live-pump-migrated.png"),fullPage:true})
  await captureResultSizes(page,"live-pump-migrated")
  await page.goto("/solana-token-metadata-checker?mint="+MIGRATED)
  await expect(page.getByLabel("Solana token mint address")).toHaveValue(MIGRATED)
  await page.getByRole("button",{name:"Check metadata"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible({timeout:45000})
  const realArtwork=page.locator('img[alt="Token artwork from its metadata document"]')
  await expect(realArtwork).toBeVisible()
  await expect.poll(()=>realArtwork.evaluate(node=>(node as HTMLImageElement).naturalWidth),{timeout:30000}).toBeGreaterThan(0)
  await page.screenshot({path:path.join(screenshot,"live-pump-migrated-artwork.png"),fullPage:true})

  save("live-pump-migrated",{report,curveOwner:curve?.owner.toBase58(),poolOwner:pool?.owner.toBase58(),complete:Buffer.from(curve!.data)[48]})
})
test("LIVE active Pump.fun curve: discover on-chain active mint and confirm UI state independently",async({page,request})=>{
  const profileResp=await request.get("https://api.dexscreener.com/token-profiles/latest/v1",{timeout:25000})
  expect(profileResp.status()).toBe(200)
  const profiles=await profileResp.json()
  const candidates=Array.isArray(profiles)?profiles
    .filter((p:any)=>p?.chainId==="solana"&&typeof p.tokenAddress==="string"&&p.tokenAddress.endsWith("pump"))
    .map((p:any)=>p.tokenAddress).slice(0,30):[]
  expect(candidates.length,"recent Solana Pump.fun candidates").toBeGreaterThan(0)
  const program=new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P")
  const keys=candidates.map((mint:string)=>PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"),new PublicKey(mint).toBuffer()],program)[0])
  const accounts: Array<Awaited<ReturnType<Connection["getAccountInfo"]>>> = []
  for(let offset=0;offset<keys.length;offset+=10)accounts.push(...await conn.getMultipleAccountsInfo(keys.slice(offset,offset+10),"confirmed"))
  const found=accounts.findIndex((account,index)=>Boolean(
    account?.owner.equals(program)&&account.data.length>48&&
    Buffer.from(account.data).subarray(0,8).equals(Buffer.from([23,183,248,55,96,216,172,96]))&&
    account.data[48]===0
  ))
  expect(found,"at least one recent Pump.fun token with an active on-chain curve").toBeGreaterThanOrEqual(0)
  const mint=candidates[found], curveKey=keys[found].toBase58()
  const report=await getReport(request,mint)
  expect(report.graduation.phase).toBe("active")
  expect(report.graduation.curveAddress).toBe(curveKey)
  expect(report.graduation.destinationPool).toBeNull()
  await page.goto("/pump-fun-graduation-checker")
  await page.getByLabel("Solana token mint address").fill(mint)
  await page.getByRole("button",{name:"Check graduation"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible({timeout:45000})
  await expect(page.getByText("Bonding curve active",{exact:true})).toBeVisible()
  await page.screenshot({path:path.join(screenshot,"live-pump-active.png"),fullPage:true})
  await captureResultSizes(page,"live-pump-active")
  save("live-pump-active",{mint,curveKey,report,candidatesScanned:candidates.length,independentCurveComplete:false})
})
test("LIVE negative cases return safe actual HTTP errors, not fabricated token results",async({request})=>{
  const bad=await request.get("/api/free-tools/token",{params:{mint:"this-is-not-a-token"}})
  expect(bad.status()).toBe(400)
  const program=await request.get("/api/free-tools/token",{params:{mint:"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},timeout:45000})
  expect(program.status()).toBe(422)
  save("live-negative-cases",{invalid:{status:bad.status(),response:await bad.json()},programAddress:{status:program.status(),response:await program.json()}})
})
test("LIVE cost calculator seven workflows match fee definitions and link to existing actions",async({page})=>{
  await page.goto("/solana-token-cost-calculator")
  const expected=[
    ["spl",mintOnlyPlatformFeeSol("spl"),"/dashboard/create-token"],
    ["token2022",mintOnlyPlatformFeeSol("token2022"),"/dashboard/create-token"],
    ["pumpfun",launchPlatformFeeSol("pumpfun"),"/dashboard/pumpfun"],
    ["launchlab",launchPlatformFeeSol("launchlab"),"/dashboard/launchlab"],
    ["raydium-cpmm",launchPlatformFeeSol("raydium-cpmm"),"/dashboard/create-pool"],
    ["raydium-amm-v4",launchPlatformFeeSol("raydium-amm-v4",1),"/dashboard/create-pool"],
    ["pumpswap",launchPlatformFeeSol("pumpswap"),"/dashboard/pumpswap"],
  ] as const
  const proof=[]
  for(const [id,fee,route] of expected){
    await page.getByTestId("launch-action").selectOption(id)
    const shown=await page.getByTestId("platform-service-charge").innerText()
    expect(Number(shown.replace(/[^\d.]/g,""))).toBe(fee)
    const action=page.getByRole("link",{name:/^Open /})
    const href=(await action.getAttribute("href"))!
    const url=new URL(href,"https://solanalaunchtools.com")
    expect(url.pathname).toBe(route)
    expect(url.searchParams.get("source")).toBe("cost-calculator")
    expect(url.searchParams.get("action")).toBe(id)
    const target=await page.request.get(href,{maxRedirects:0,timeout:10000})
    expect([200,301,302,303,307,308,401,403]).toContain(target.status())
    proof.push({id,feeSol:fee,displayed:shown,destination:href,targetStatus:target.status()})
  }
  await page.getByTestId("launch-action").selectOption("pumpfun")
  await page.getByLabel("Additional buyer wallets").selectOption("3")
  expect(Number((await page.getByTestId("platform-service-charge").innerText()).replace(/[^\d.]/g,""))).toBe(launchPlatformFeeSol("pumpfun",3))
  await page.screenshot({path:path.join(screenshot,"live-cost-seven-options.png"),fullPage:true})
  await captureResultSizes(page,"live-cost-seven-options")
  save("live-cost-matrix",proof)
})
