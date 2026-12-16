/** Draft inventory only. These entries do not create routes or enter the live sitemap. */
export type MarketingTool = {
  slug: string
  label: string
  category: "create" | "launch" | "liquidity" | "management" | "wallets" | "education"
  dashboardPath?: string
  note: string
  publication: "draft"
}
export const marketingTools: readonly MarketingTool[] = [
  {slug:"solana-token-creator",label:"Solana Token Creator",category:"create",dashboardPath:"/dashboard/create-token",note:"Classic SPL creation; validate supported metadata and authority settings.",publication:"draft"},
  {slug:"solana-meme-coin-creator",label:"Solana Meme Coin Creator",category:"create",dashboardPath:"/dashboard/create-token",note:"Consolidate with token creator if intent overlaps.",publication:"draft"},
  {slug:"token-2022-creator",label:"Token-2022 Creator",category:"create",dashboardPath:"/dashboard/create-token",note:"On-mint metadata and supported fee extension; pool compatibility requires verification.",publication:"draft"},
  {slug:"pump-fun-token-creator",label:"Pump.fun Token Creator",category:"launch",dashboardPath:"/dashboard/pumpfun",note:"Verify production launch and image upload.",publication:"draft"},
  {slug:"raydium-launchlab",label:"Raydium LaunchLab",category:"launch",dashboardPath:"/dashboard/launchlab",note:"Standard curve; verify deployment evidence.",publication:"draft"},
  {slug:"solana-liquidity-pool",label:"Solana Liquidity Pools",category:"liquidity",note:"Compatibility directory; link to verified venue tools.",publication:"draft"},
  {slug:"raydium-pool-creator",label:"Raydium Pool Creator",category:"liquidity",dashboardPath:"/dashboard/create-pool",note:"Explain verified pool-only functionality and exact costs.",publication:"draft"},
  {slug:"pumpswap-pool-creator",label:"PumpSwap Pool Creator",category:"liquidity",dashboardPath:"/dashboard/pumpswap",note:"Compatible existing SPL mint; confirm venue requirements.",publication:"draft"},
  {slug:"solana-volume-bot",label:"Solana Volume Bot Information",category:"education",note:"Factual documentation about automated activity, volume metrics, limitations and market-integrity risks; no artificial demand claims.",publication:"draft"},
  {slug:"solana-token-burn",label:"Solana Token Burn",category:"management",dashboardPath:"/dashboard/burn",note:"Authorized burn of owned tokens; irreversible.",publication:"draft"},
  {slug:"solana-freeze-authority",label:"Solana Freeze Authority",category:"management",dashboardPath:"/dashboard/freeze",note:"Explain authority requirements and account freeze/thaw; no misleading revocation claims.",publication:"draft"},
  {slug:"solana-token-metadata",label:"Token-2022 Metadata Authority",category:"management",dashboardPath:"/dashboard/token2022/metadata",note:"Scope to supported on-mint metadata; not general SPL updates.",publication:"draft"},
  {slug:"token-2022-transfer-fees",label:"Token-2022 Transfer Fees",category:"management",dashboardPath:"/dashboard/token2022/fees",note:"Authorized withheld-fee operations only.",publication:"draft"},
  {slug:"solana-wallet-tools",label:"Solana Wallet Tools",category:"wallets",dashboardPath:"/dashboard/wallets",note:"Accurate explanation of owned and temporary wallet handling.",publication:"draft"},
  {slug:"wallet-recovery",label:"Wallet Recovery",category:"wallets",dashboardPath:"/dashboard/recover",note:"Document access and user-owned fund claims accurately.",publication:"draft"},
] as const
