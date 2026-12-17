import { publicToolContent } from "./public-tool-content"
export const publicCategories = [
  {id:"create",title:"Create tokens",description:"Token programs, supply and metadata.",tags:["TOKEN CREATION","TOKEN STANDARDS"]},
  {id:"launch",title:"Launch and liquidity",description:"Understand venue differences, pool compatibility and costs.",tags:["LAUNCH INFORMATION","LIQUIDITY INFORMATION"]},
  {id:"manage",title:"Manage tokens",description:"Authorized supply, metadata and authority operations.",tags:["TOKEN MANAGEMENT"]},
  {id:"learn",title:"Wallets and market education",description:"Understand wallet access, recovery and market activity.",tags:["WALLET INFORMATION","MARKET EDUCATION"]},
] as const
export function categoryTools(category: typeof publicCategories[number]) { return publicToolContent.filter(tool => (category.tags as readonly string[]).includes(tool.tag)) }
