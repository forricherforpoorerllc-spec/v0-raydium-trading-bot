import {test,expect} from "@playwright/test"
const mint="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
const sample={
  mint,program:"SPL Token",decimals:6,supplyBaseUnits:"5000000000000",initialized:true,
  mintAuthority:null,freezeAuthority:null,
  metadata:{
    name:"Example Token",symbol:"EXM",uri:"https://arweave.net/test",
    source:"metaplex",updateAuthority:mint,pointerAddress:null,imageUrl:null,imageCheck:"missing"
  },
  graduation:{phase:"active",curveAddress:mint,destinationPool:null,remainingCurveTokens:"100.50",note:"A verified Pump.fun bonding curve exists and has not completed."},
  markets:[{dex:"raydium",pairAddress:mint,baseSymbol:"EXM",quoteSymbol:"SOL",liquidityUsd:1200,volume24hUsd:300,priceUsd:0.01,href:"https://dexscreener.com/solana/"+mint}],
  marketsStatus:"available",checkedAt:"2026-12-17T17:00:00.000Z"
}
test("all four free tools are indexable, canonical and mobile-safe",async({page})=>{
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:850})
    for(const route of ["/solana-token-checker","/pump-fun-graduation-checker","/solana-token-metadata-checker","/solana-token-cost-calculator"]){
      const response=await page.goto(route,{waitUntil:"domcontentloaded"})
      expect(response?.status(),route).toBe(200)
      await expect(page.getByRole("heading",{level:1})).toHaveCount(1)
      const robots=await page.locator('meta[name="robots"]').all()
      for(const tag of robots)expect((await tag.getAttribute("content"))||"",route).not.toMatch(/noindex|nofollow/i)
      expect(await page.locator('link[rel="canonical"]').getAttribute("href"),route).toContain("solanalaunchtools.com"+route)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+" width "+width).toBe(true)
    }
  }
})

test("homepage visibly offers all four free tools and public crawling metadata works",async({page,request})=>{
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:840})
    const homepage=await page.goto("/",{waitUntil:"domcontentloaded"})
    expect(homepage?.status()).toBe(200)
    await expect(page.getByRole("heading",{name:/Create.*Launch.*Manage/i,level:1})).toHaveCount(1)
    const spotlight=page.locator("#free-tools")
    await expect(spotlight.getByRole("heading",{name:"Explore a token before your next move."})).toBeVisible()
    for(const route of ["/solana-token-checker","/pump-fun-graduation-checker","/solana-token-metadata-checker","/solana-token-cost-calculator"]){
      await expect(spotlight.locator('a[href="'+route+'"]')).toHaveCount(1)
    }
    await expect(spotlight.getByRole("link",{name:/All free tools/})).toHaveAttribute("href","/tools#free")
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"homepage width "+width).toBe(true)
  }
  await page.goto("/tools")
  const directory=page.locator("#free")
  await expect(directory.getByRole("heading",{name:"Free Solana checkers & calculators"})).toBeVisible()
  expect(await directory.locator("a[href^='/']").count()).toBeGreaterThanOrEqual(4)
  const sitemap=await request.get("/sitemap.xml")
  expect(sitemap.ok()).toBe(true)
  const xml=await sitemap.text()
  for(const route of ["/solana-token-checker","/pump-fun-graduation-checker","/solana-token-metadata-checker","/solana-token-cost-calculator"]){
    expect(xml).toContain("https://solanalaunchtools.com"+route)
  }
  const robots=await request.get("/robots.txt")
  expect(robots.ok()).toBe(true)
  const rules=await robots.text()
  expect(rules).toContain("https://solanalaunchtools.com/sitemap.xml")
  expect(rules).toContain("Disallow: /dashboard")
})
test("token and DEX scanner shows verified facts and indexed liquidity",async({page})=>{
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(sample)}))
  await page.goto("/solana-token-checker")
  await page.getByLabel("Solana token mint address").fill(mint)
  await page.getByRole("button",{name:"Check token"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible()
  await expect(page.getByText("SPL Token",{exact:false}).first()).toBeVisible()
  await expect(page.getByText("Raydium",{exact:false}).first()).toBeVisible()
  await expect(page.getByText("Revoked / none",{exact:true}).first()).toBeVisible()
  await expect(page.getByRole("link",{name:/Explore Raydium pool creation/})).toHaveAttribute("href",/mode=pool&token=/)
})
test("graduation checker shows actual stage and never invents a progress percentage",async({page})=>{
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(sample)}))
  await page.goto("/pump-fun-graduation-checker")
  await page.getByLabel("Solana token mint address").fill(mint)
  await page.getByRole("button",{name:"Check graduation"}).click()
  await expect(page.getByText("Bonding curve active",{exact:true})).toBeVisible()
  await expect(page.getByText("100.50",{exact:true})).toBeVisible()
})
test("metadata checker reports metadata and logo status without silently inventing artwork",async({page})=>{
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(sample)}))
  await page.goto("/solana-token-metadata-checker")
  await page.getByLabel("Solana token mint address").fill(mint)
  await page.getByRole("button",{name:"Check metadata"}).click()
  await expect(page.getByText("Example Token")).toBeVisible()
  await expect(page.getByText("No logo URL found")).toBeVisible()
})
test("token metadata never creates javascript links from token-owner supplied URIs",async({page})=>{
  const injected={...sample,metadata:{...sample.metadata,uri:"javascript:alert(document.domain)"}}
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(injected)}))
  await page.goto("/solana-token-metadata-checker")
  await page.getByLabel("Solana token mint address").fill(mint)
  await page.getByRole("button",{name:"Check metadata"}).click()
  await expect(page.getByText("URI shown on-chain (unsupported link protocol)")).toBeVisible()
  expect(await page.locator('a[href^="javascript:"]').count()).toBe(0)
})
test("token scanner shows safe public API errors",async({page})=>{
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:400,contentType:"application/json",body:JSON.stringify({error:"Enter a valid Solana token mint or a Pump.fun coin link."})}))
  await page.goto("/solana-token-checker")
  await page.getByLabel("Solana token mint address").fill("bad")
  await page.getByRole("button",{name:"Check token"}).click()
  await expect(page.getByRole("alert").filter({hasText:"Enter a valid Solana token mint"})).toBeVisible()
})
test("calculator budgets match supported workflow fields and run without RPC",async({page})=>{
  let apiCalls=0
  page.on("request",req=>{if(req.url().includes("/api/free-tools/token"))apiCalls++})
  await page.goto("/solana-token-cost-calculator")
  await expect(page.getByTestId("estimated-sol")).toHaveText("0.10 SOL")
  await expect(page.getByLabel("Initial token purchase SOL")).toHaveCount(0)
  await expect(page.getByLabel("Liquidity SOL")).toHaveCount(0)
  await page.getByLabel("Network rent and venue SOL").fill("0.03")
  await expect(page.getByTestId("estimated-sol")).toHaveText("0.13 SOL")
  await page.getByTestId("launch-action").selectOption("pumpfun")
  await page.getByLabel("Initial token purchase SOL").fill("1")
  await page.getByLabel("Network rent and venue SOL").fill("0")
  await page.getByLabel("Additional buyer wallets").selectOption("1")
  await expect(page.getByTestId("platform-service-charge")).toHaveText("0.085 SOL")
  await expect(page.getByTestId("buyer-capital")).toHaveText("0.10 SOL")
  await expect(page.getByTestId("estimated-sol")).toHaveText("1.185 SOL")
  await page.getByTestId("launch-action").selectOption("launchlab")
  await expect(page.getByLabel("Additional buyer wallets")).toHaveCount(0)
  await page.getByLabel("Initial token purchase SOL").fill("11")
  await expect(page.getByRole("alert").filter({hasText:"LaunchLab creator purchases"})).toBeVisible()
  await expect(page.getByRole("link",{name:"Open Raydium LaunchLab Token Launch"})).toHaveCount(0)
  await page.getByTestId("launch-action").selectOption("raydium-amm-v4")
  await page.getByLabel("Liquidity SOL").fill("1.2")
  await page.getByLabel("Additional buyer wallets").selectOption("2")
  await page.getByLabel("SOL per initial buyer").fill("0.2")
  await page.getByLabel("Network rent and venue SOL").fill("0.03")
  await expect(page.getByTestId("platform-service-charge")).toHaveText("0.18 SOL")
  await expect(page.getByTestId("buyer-capital")).toHaveText("0.40 SOL")
  await expect(page.getByTestId("estimated-sol")).toHaveText("1.81 SOL")
  expect(apiCalls).toBe(0)
})

test("polished checker results stay responsive and preserve the exact mint across tools",async({page})=>{
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(sample)}))
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:850})
    for(const [route,button] of [["/solana-token-checker","Check token"],["/pump-fun-graduation-checker","Check graduation"],["/solana-token-metadata-checker","Check metadata"]]){
      await page.goto(route)
      await page.getByLabel("Solana token mint address").fill(mint)
      await page.getByRole("button",{name:button,exact:true}).click()
      const result=page.getByTestId("token-result")
      await expect(result).toBeVisible()
      await expect(result.getByRole("button",{name:"Copy mint address",exact:true})).toBeVisible()
      await expect(result.locator('a[href="https://explorer.solana.com/address/'+mint+'"]').first()).toBeVisible()
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+" result "+width).toBe(true)
      if(route==="/solana-token-checker"){
        await expect(result.getByText("Liquidity",{exact:true})).toBeVisible()
        await expect(result.getByRole("button",{name:"Copy pool address"})).toBeVisible()
        await expect(result.getByRole("link",{name:"Check metadata & logo"})).toHaveAttribute("href","/solana-token-metadata-checker?mint="+mint)
      }else{
        await expect(result.getByRole("link",{name:/Explore Raydium pool creation/})).toHaveCount(0)
        await expect(result.getByRole("link",{name:"Check token & markets"})).toHaveAttribute("href","/solana-token-checker?mint="+mint)
      }
    }
  }
})
test("calculator comparison selects the existing launch workflow and fits small screens",async({page})=>{
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:850})
    await page.goto("/solana-token-cost-calculator")
    const comparison=page.getByRole("region",{name:"Compare platform charges"})
    await expect(comparison.getByRole("button")).toHaveCount(7)
    await comparison.getByRole("button",{name:/Pump.fun Token Launch/}).click()
    await expect(page.getByTestId("launch-action")).toHaveValue("pumpfun")
    await expect(comparison.getByRole("button",{name:/Pump.fun Token Launch/})).toHaveAttribute("aria-pressed","true")
    await expect(page.getByRole("link",{name:"Open Pump.fun Token Launch"})).toHaveAttribute("href",/\/dashboard\/pumpfun\?source=cost-calculator&action=pumpfun/)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"calculator "+width).toBe(true)
  }
})

test("free tool schema and contextual guide links are truthful and reciprocal", async ({page,request})=>{
  test.setTimeout(90000)
  const pairs=[
    ["/solana-token-checker","/guides/solana-mint-vs-freeze-authority"],
    ["/pump-fun-graduation-checker","/guides/pump-fun-vs-raydium-launchlab"],
    ["/solana-token-metadata-checker","/guides/spl-vs-token-2022"],
    ["/solana-token-cost-calculator","/guides/solana-token-creation-cost"],
  ]
  const sitemap=await (await request.get("/sitemap.xml")).text()
  for(const [tool,guide] of pairs){
    await page.setViewportSize({width:320,height:850})
    expect((await page.goto(tool))?.status()).toBe(200)
    const schemas=await page.locator('script[type="application/ld+json"]').allTextContents()
    const schema=schemas.map(s=>JSON.parse(s)).find(s=>s["@type"]==="WebApplication")
    expect(schema.url).toBe("https://solanalaunchtools.com"+tool)
    expect(schema.isAccessibleForFree).toBe(true)
    expect(schema.offers.price).toBe(0)
    expect(schema.aggregateRating).toBeUndefined()
    expect(schema.review).toBeUndefined()
    await expect(page.getByRole("region",{name:"Related guides"}).locator('a[href="'+guide+'"]')).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
    expect((await page.goto(guide))?.status()).toBe(200)
    await expect(page.getByRole("region",{name:"Try a free tool"}).locator('a[href="'+tool+'"]')).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
    expect(sitemap).toContain("https://solanalaunchtools.com"+guide)
  }
})

test("calculator opens the selected mint standard and never overrides pending mint recovery", async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("rv:recovery-seen","1"))
  await page.goto("/solana-token-cost-calculator")
  await page.getByTestId("launch-action").selectOption("token2022")
  await page.getByRole("link",{name:"Open Token-2022 Creator"}).click()
  await expect(page.getByRole("button",{name:"Token-2022",exact:true})).toHaveAttribute("aria-pressed","true")
  await expect(page.getByRole("button",{name:"Classic SPL",exact:true})).toHaveAttribute("aria-pressed","false")
  await expect(page.getByPlaceholder("My Token")).toHaveValue("")
  await page.evaluate(()=>{sessionStorage.setItem("token-mint-current-request","pending-read-only-test");sessionStorage.setItem("token-mint-current-standard","spl")})
  await page.goto("/dashboard/create-token?source=cost-calculator&action=token2022")
  await expect(page.getByRole("button",{name:"Classic SPL",exact:true})).toHaveAttribute("aria-pressed","true")
  await page.evaluate(()=>{sessionStorage.removeItem("token-mint-current-request");sessionStorage.removeItem("token-mint-current-standard")})
})

test("calculator hands creator cost to real launch forms without submitting a transaction",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("rv:recovery-seen","1"))
  test.setTimeout(90000)
  const mutations:string[]=[]
  await page.route("**/api/**",async route=>{
    if(new URL(route.request().url()).pathname!=="/api/free-tools/events"&&route.request().method()!=="GET"&&route.request().method()!=="HEAD"){mutations.push(route.request().url());return route.abort()}
    return route.continue()
  })
  await page.goto("/solana-token-cost-calculator")
  await page.getByTestId("launch-action").selectOption("launchlab")
  await page.getByLabel("Initial token purchase SOL").fill("1.25")
  await page.getByRole("link",{name:"Open Raydium LaunchLab Token Launch"}).click()
  await expect(page.getByLabel("Initial creator purchase SOL")).toHaveValue("1.25")
  await page.goto("/solana-token-cost-calculator")
  await page.getByTestId("launch-action").selectOption("pumpfun")
  await page.getByLabel("Initial token purchase SOL").fill("0.25")
  await page.getByLabel("Additional buyer wallets").selectOption("1")
  await page.getByRole("link",{name:"Open Pump.fun Token Launch"}).click()
  await page.getByPlaceholder("My Token").fill("Planning test")
  await page.getByPlaceholder("MYTKN").fill("PLAN")
  await page.locator("textarea").first().fill("Read-only handoff test")
  await page.getByPlaceholder("https://…",{exact:true}).fill("https://example.com/token.png")
  await page.getByRole("button",{name:"Next",exact:true}).click()
  await expect(page.getByLabel("Initial creator purchase SOL")).toHaveValue("0.25")
  await expect(page.getByRole("button",{name:"1",exact:true})).toHaveAttribute("aria-pressed","true")
  expect(mutations).toEqual([])
})

test("pool calculator opens correct workflow and prefilled budget without importing an old wallet",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("rv:recovery-seen","1"))
  test.setTimeout(90000)
  const mutations:string[]=[]
  await page.route("**/api/**",async route=>{
    if(new URL(route.request().url()).pathname!=="/api/free-tools/events"&&route.request().method()!=="GET"&&route.request().method()!=="HEAD"){mutations.push(route.request().url());return route.abort()}
    return route.continue()
  })
  await page.goto("/solana-token-cost-calculator")
  await page.evaluate(()=>sessionStorage.setItem("pipeline",JSON.stringify({adminPrivateKey:"stale-test-only"})))
  await page.getByTestId("launch-action").selectOption("raydium-amm-v4")
  await page.getByLabel("Liquidity SOL").fill("1.2")
  await page.getByLabel("Additional buyer wallets").selectOption("2")
  await page.getByLabel("SOL per initial buyer").fill("0.2")
  await page.getByRole("link",{name:"Open Raydium AMM V4 Pool + Initial Buy"}).click()
  await page.getByPlaceholder("Token mint address").fill(mint)
  await page.getByRole("button",{name:"Next",exact:true}).click()
  await expect(page.getByRole("spinbutton",{name:"SOL liquidity",exact:true})).toHaveValue("1.2")
  await expect(page.getByRole("button",{name:"2",exact:true})).toHaveAttribute("aria-pressed","true")
  await expect(page.getByRole("spinbutton",{name:"SOL per initial buyer",exact:true})).toHaveValue("0.2")
  await expect(page.getByPlaceholder("Base58 private key")).toHaveValue("")
  await page.goto("/solana-token-cost-calculator")
  await page.getByTestId("launch-action").selectOption("raydium-cpmm")
  await page.getByLabel("Liquidity SOL").fill("2.5")
  await page.getByRole("link",{name:"Open Raydium CPMM Pool Creation"}).click()
  await page.getByPlaceholder("Token mint address").fill(mint)
  await page.getByRole("button",{name:"Next",exact:true}).click()
  await expect(page.getByRole("spinbutton",{name:"SOL liquidity",exact:true})).toHaveValue("2.5")
  await expect(page.getByRole("spinbutton",{name:"SOL per initial buyer",exact:true})).toHaveCount(0)
  await expect(page.getByPlaceholder("Base58 private key")).toHaveValue("")
  await page.goto("/solana-token-cost-calculator")
  await page.getByTestId("launch-action").selectOption("pumpswap")
  await page.getByLabel("Liquidity SOL").fill("1.75")
  await page.getByRole("link",{name:"Open PumpSwap Pool Creation"}).click()
  await expect(page.getByRole("spinbutton",{name:"SOL liquidity",exact:true})).toHaveValue("1.75")
  expect(mutations).toEqual([])
  await page.evaluate(()=>sessionStorage.removeItem("pipeline"))
})

test("token checker does not recommend unsupported Token-2022 pool creation",async({page})=>{
  await page.route("**/api/free-tools/token?*",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({...sample,program:"Token-2022"})}))
  await page.goto("/solana-token-checker")
  await page.getByLabel("Solana token mint address").fill(mint)
  await page.getByRole("button",{name:"Check token"}).click()
  await expect(page.getByTestId("token-result")).toBeVisible()
  await expect(page.getByRole("link",{name:/Explore Raydium pool creation/})).toHaveCount(0)
  await expect(page.getByRole("link",{name:"Check Token-2022 metadata"})).toHaveAttribute("href","/solana-token-metadata-checker?mint="+mint)
})

test("dashboard discovers free tools on desktop and mobile",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("rv:recovery-seen","1"))
  await page.setViewportSize({width:1280,height:850})
  await page.goto("/dashboard/create-token")
  const free=page.getByRole("link",{name:"Free tools",exact:true})
  await expect(free).toBeVisible()
  await expect(free).toHaveAttribute("href","/tools#free")
  await page.setViewportSize({width:390,height:850})
  await page.getByRole("link",{name:"More",exact:true}).click()
  await expect(free).toBeVisible()
  await free.click()
  await expect(page).toHaveURL(/\/tools#free$/)
  await expect(page.locator("#free")).toBeVisible()
})
