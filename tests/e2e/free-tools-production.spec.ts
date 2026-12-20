import {test,expect} from "@playwright/test"
const owner=process.env.OWNER_TOKEN!
const alias=process.env.OWNER_CONSOLE_PATH!
test("analytics event schema, owner-only snapshot, and marketing interaction, never transaction submission",async({page,request})=>{
  test.skip(!owner || !alias || !process.env.TEST_BASE_URL || !process.env.FREE_TOOLS_STATE_REST_URL,
    "Requires an explicitly configured shared-state preview and owner console")
  test.setTimeout(60000)
  expect(owner).toBeTruthy();expect(alias).toBeTruthy()
  const base=process.env.TEST_BASE_URL!
  const denied=await request.get("/api/admin/free-tools-analytics");expect(denied.status()).toBe(401)
  const forbidden=await request.post("/api/free-tools/events",{headers:{origin:"https://untrusted.example"},data:{event:"page_view",scope:"home",source:"direct"}});expect(forbidden.status()).toBe(403)
  const invalid=await request.post("/api/free-tools/events",{headers:{origin:base},data:{event:"page_view",scope:"home",source:"direct",wallet:"public-or-private-not-allowed"}});expect(invalid.status()).toBe(400)
  const posted=await request.post("/api/free-tools/events",{headers:{origin:base},data:{event:"page_view",scope:"home",source:"direct"}});expect(posted.status()).toBe(204)
  const readCounts=async()=>{
    const res=await request.get("/api/admin/free-tools-analytics",{headers:{"x-owner-token":owner}})
    expect(res.status()).toBe(200)
    const json=await res.json()
    expect(json.data.mode).toBe("shared")
    return json.data.daily.at(-1).counts as Record<string,number>
  }
  await expect.poll(async()=> (await readCounts())["page_view:home:direct"]||0,{timeout:10000}).toBeGreaterThan(0)
  const unsafe:string[]=[]
  await page.route("**/api/**",route=>{
    const req=route.request(),path=new URL(req.url()).pathname
    if(req.method()!=="GET"&&req.method()!=="HEAD"&&path!=="/api/free-tools/events"){unsafe.push(path);return route.abort()}
    if(path==="/api/admin/users")return route.fulfill({json:{ok:true,data:[]}})
    if(path==="/api/admin/recovery-status")return route.fulfill({json:{enabled:false,configured:false,status:null}})
    return route.continue()
  })
  await page.goto("/solana-token-cost-calculator")
  await expect.poll(async()=> (await readCounts())["page_view:calculator:direct"]||0,{timeout:10000}).toBeGreaterThan(0)
  await page.getByTestId("launch-action").selectOption("token2022")
  const handoffResponse=page.waitForResponse(res=>res.url().endsWith("/api/free-tools/events")&&res.request().postDataJSON()?.event==="handoff")
  await page.getByRole("link",{name:"Open Token-2022 Creator"}).click()
  expect((await handoffResponse).status()).toBe(204)
  await expect(page.getByRole("button",{name:"Token-2022",exact:true})).toHaveAttribute("aria-pressed","true")
  await expect.poll(async()=>{
    const r=await request.get("/api/admin/free-tools-analytics",{headers:{"x-owner-token":owner}})
    expect(r.status()).toBe(200)
    const body=await r.json()
    return body.data.daily.at(-1).counts["handoff:calculator:unknown"]||0
  },{timeout:10000}).toBeGreaterThan(0)
  await page.evaluate(token=>sessionStorage.setItem("_adm",token),owner)
  await page.goto("/"+alias)
  await page.getByRole("button",{name:"Free-tool analytics"}).click()
  const dialog=page.getByRole("dialog",{name:"Free-tool analytics"})
  await expect(dialog.getByText("Launch workflow clicks",{exact:true})).toBeVisible()
  await expect(dialog.getByText(/workflow clicks are not purchases/)).toBeVisible()
  await page.screenshot({path:(process.env.FREE_TOOL_ACCEPTANCE_ARTIFACTS||"free-acceptance")+"/owner-free-tool-analytics.png",fullPage:true})
  await dialog.getByRole("button",{name:"Close",exact:true}).click()
  expect(unsafe).toEqual([])
})
