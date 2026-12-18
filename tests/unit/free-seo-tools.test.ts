import {PublicKey} from "@solana/web3.js"
import {
  resolveMintInput,formatTokenAmount,parseMetaplexMetadata,
  readPumpCurve,readPumpQuoteMint,normalizeDexPairs,safeMediaUri,PUMP_PROGRAM
} from "../../lib/marketing/free-tools/core"
const mint="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
describe("free Solana checkers: input boundaries",()=>{
  test("accepts only canonical token addresses and supported Pump.fun coin links",()=>{
    expect(resolveMintInput(mint)).toBe(mint)
    expect(resolveMintInput("https://pump.fun/coin/"+mint)).toBe(mint)
    expect(resolveMintInput("https://www.pump.fun/coin/"+mint+"?x=1")).toBe(mint)
  })
  test.each(["", "xyz", "https://127.0.0.1/coin/"+mint,"http://pump.fun/coin/"+mint,
    "https://localhost/coin/"+mint,"https://pump.fun/other/"+mint,
    "https://pump.fun@localhost/coin/"+mint,
    "https://pump.fun:444/coin/"+mint,
    "https://dexscreener.com/solana/"+mint,
    "So11111111111111111111111111111111111111112",
    "11111111111111111111111111111111",
    "x".repeat(600)
  ])("blocks unsupported or dangerous mint input %s",raw=>expect(()=>resolveMintInput(raw)).toThrow())
  test("never turns an arbitrary hostname into an outbound request",()=>{
    expect(safeMediaUri("https://localhost/metadata.json")).toBeNull()
    expect(safeMediaUri("https://127.0.0.1/image.png")).toBeNull()
    expect(safeMediaUri("http://ipfs.io/image.png")).toBeNull()
    expect(safeMediaUri("https://ipfs.io:444/image.png")).toBeNull()
    expect(safeMediaUri("https://ipfs.io@localhost/image.png")).toBeNull()
    expect(safeMediaUri("https://ipfs.io/ipfs/QmFoo")).toBe("https://gateway.pinata.cloud/ipfs/QmFoo")
    expect(safeMediaUri("ar://QPC6FYdUn-3V8ytFNuoCS85S2tHAuiDblh6u3CIZLsw")).toBe("https://arweave.net/QPC6FYdUn-3V8ytFNuoCS85S2tHAuiDblh6u3CIZLsw")
    expect(safeMediaUri("ipfs://bafkreiasa66255cp4xhfsidvt2oupm5nul564ontjgl2wiaomctsbqxwj4")).toBe("https://gateway.pinata.cloud/ipfs/bafkreiasa66255cp4xhfsidvt2oupm5nul564ontjgl2wiaomctsbqxwj4")
    expect(safeMediaUri("ipfs://bafkreiasa66255cp4xhfsidvt2oupm5nul564ontjgl2wiaomctsbqxwj4/../private")).toBeNull()
    expect(safeMediaUri("https://token-metadata.paxos.com/pyusd_metadata/prod/solana/pyusd_metadata.json")).toBe("https://token-metadata.paxos.com/pyusd_metadata/prod/solana/pyusd_metadata.json")
    expect(safeMediaUri("https://424565.fs1.hubspotusercontent-na1.net/hubfs/424565/PYUSDLOGO.png")).toBe("https://424565.fs1.hubspotusercontent-na1.net/hubfs/424565/PYUSDLOGO.png")

  })
})
describe("read-only on-chain layouts",()=>{
  test("formats base units without floating point loss",()=>{
    expect(formatTokenAmount("123456789012345678901234",9)).toBe("123456789012345.678901234")
    expect(formatTokenAmount("1",0)).toBe("1")
    expect(formatTokenAmount("x",9)).toBe("—")
  })
  test("parses a mint-bound Metaplex metadata header",()=>{
    const bytes=[Buffer.from([4]),PublicKey.default.toBuffer(),new PublicKey(mint).toBuffer()]
    for(const value of ["Sample","SMP","https://arweave.net/some-metadata"]){
      const data=Buffer.from(value)
      const len=Buffer.alloc(4);len.writeUInt32LE(data.length)
      bytes.push(len,data)
    }
    const packed=Buffer.concat(bytes)
    expect(parseMetaplexMetadata(packed,new PublicKey(mint))).toMatchObject({name:"Sample",symbol:"SMP",uri:"https://arweave.net/some-metadata"})
    expect(parseMetaplexMetadata(packed,PublicKey.default)).toBeNull()
    const bad=Buffer.from(packed);bad.writeUInt32LE(60000,65)
    expect(parseMetaplexMetadata(bad,new PublicKey(mint))).toBeNull()
  })
  test("decodes Pump.fun V5 quote mint rather than assuming SOL for every destination pool",()=>{
    const legacy=Buffer.alloc(83)
    expect(readPumpQuoteMint(legacy).toBase58()).toBe("So11111111111111111111111111111111111111112")
    const latest=Buffer.alloc(115)
    expect(readPumpQuoteMint(latest).toBase58()).toBe("So11111111111111111111111111111111111111112")
    new PublicKey(mint).toBuffer().copy(latest,83)
    expect(readPumpQuoteMint(latest).toBase58()).toBe(mint)
  })
  test("checks Pump.fun owner and curve state",()=>{
    const data=Buffer.alloc(49)
    Buffer.from([23,183,248,55,96,216,172,96]).copy(data)
    data.writeBigUInt64LE(1_234_000n,24)
    expect(readPumpCurve(data,PUMP_PROGRAM,6)).toEqual({complete:false,remaining:"1.234"})
    data[48]=1
    expect(readPumpCurve(data,PUMP_PROGRAM,6)).toEqual({complete:true,remaining:"1.234"})
    expect(readPumpCurve(data,PublicKey.default,6)).toBeNull()
    data[0]=0
    expect(readPumpCurve(data,PUMP_PROGRAM,6)).toBeNull()
  })
})
describe("untrusted public DEX market data",()=>{
  test("uses only exact Solana mint pairs, sort liquidity and rebuild safe market URLs",()=>{
    const other="11111111111111111111111111111111"
    const input=[
      {chainId:"ethereum",baseToken:{address:mint},pairAddress:other},
      {chainId:"solana",baseToken:{address:other},quoteToken:{address:other},pairAddress:other},
      {chainId:"solana",dexId:"raydium",baseToken:{address:mint,symbol:"AAA"},quoteToken:{address:other,symbol:"SOL"},pairAddress:other,liquidity:{usd:2},volume:{h24:5},url:"https://evil.test"},
      {chainId:"solana",dexId:"pumpswap",baseToken:{address:mint,symbol:"AAA"},quoteToken:{address:other,symbol:"SOL"},pairAddress:mint,liquidity:{usd:100}},
      {chainId:"solana",dexId:"duplicate",baseToken:{address:mint},pairAddress:mint,liquidity:{usd:100000}},
    ]
    const out=normalizeDexPairs(input,mint)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({dex:"pumpswap",liquidityUsd:100})
    expect(out[1].href).toBe("https://dexscreener.com/solana/"+other)
    expect(out[0].href).toBe("https://dexscreener.com/solana/"+mint)
    expect(normalizeDexPairs({},mint)).toEqual([])
  })
})

import {freeToolGuideLinks,freeToolsForGuide,guidesForFreeTool} from "../../lib/marketing/free-tool-guide-links"
import {getPublicGuide} from "../../lib/marketing/public-guides"
import {getPublicTool} from "../../lib/marketing/public-tool-content"
import {seoTargets} from "../../lib/marketing/seo-targets"

describe("free tool editorial SEO",()=>{
  const slugs=["solana-token-checker","pump-fun-graduation-checker","solana-token-metadata-checker","solana-token-cost-calculator"] as const
  test("every linked guide and free tool exists, with reciprocal links",()=>{
    for(const [guide,tools] of Object.entries(freeToolGuideLinks)){
      expect(getPublicGuide(guide)).toBeDefined()
      expect(new Set(tools).size).toBe(tools.length)
      for(const tool of tools){
        expect(slugs).toContain(tool)
        expect(getPublicTool(tool).slug).toBe(tool)
        expect(guidesForFreeTool(tool)).toContain(guide)
        expect(freeToolsForGuide(guide)).toContain(tool)
      }
    }
    for(const slug of slugs)expect(guidesForFreeTool(slug).length).toBeGreaterThan(0)
  })
  test("free tool search intent and page titles remain distinct",()=>{
    expect(new Set(slugs.map(s=>seoTargets[s].primary.toLowerCase())).size).toBe(slugs.length)
    expect(new Set(slugs.map(s=>seoTargets[s].seoTitle)).size).toBe(slugs.length)
  })
})

import {parseBudgetSol,readBudgetHandoff,budgetHandoffHref} from "../../lib/marketing/launch-budget"
describe("cost-calculator context",()=>{
  test("only bounded decimal strings and action-specific planning fields are accepted",()=>{
    for(const amount of ["1e5","-1","Infinity","5.0000001","9999999","https://evil.example","1 SOL",""])expect(parseBudgetSol(amount)).toBeUndefined()
    expect(parseBudgetSol("0")).toBe("0")
    expect(parseBudgetSol("0.125")).toBe("0.125")
    const invalid=new URLSearchParams("source=cost-calculator&action=launchlab&creatorBuy=11&buyers=3&liquidity=3")
    expect(readBudgetHandoff(invalid,"launchlab")).toEqual({creatorBuy:undefined,liquidity:undefined,buyers:undefined,buyerSol:undefined})
    expect(readBudgetHandoff(invalid,"pumpfun")).toBeUndefined()
    expect(readBudgetHandoff(new URLSearchParams("source=wrong&action=pumpfun"),"pumpfun")).toBeUndefined()
  })
  test("AMM V4 handoff preserves only supported numeric configuration",()=>{
    const href=budgetHandoffHref({id:"raydium-amm-v4",label:"Pool",platformFeeSol:0.1,href:"/dashboard/create-pool?mode=pool%2Bsnipe",buyers:"required-variable",liquidity:true},{buy:"99",liquidity:"1.25",wallets:2,buyerSol:"0.3"})
    const url=new URL(href,"https://solanalaunchtools.com")
    expect(url.searchParams.get("mode")).toBe("pool+snipe")
    expect(readBudgetHandoff(url.searchParams,"raydium-amm-v4")).toEqual({creatorBuy:undefined,liquidity:"1.25",buyers:2,buyerSol:"0.3"})
    expect(url.searchParams.get("creatorBuy")).toBeNull()
  })
})
