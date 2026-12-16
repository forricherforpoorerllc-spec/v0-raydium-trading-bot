import { ImageResponse } from 'next/og'
export const size = { width: 180, height: 180 }
export const contentType = 'image/png'
export default function AppleIcon() {
  return new ImageResponse(
    <div style={{width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",background:"#00d9c7",borderRadius:40}}>
      <svg width="130" height="130" viewBox="0 0 48 48" fill="none"><path d="m4 14 20-11 20 11-20 11Z" fill="#0b1117"/><path d="m4 25 20 11 20-11M4 36l20 11 20-11" stroke="#0b1117" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </div>, {...size},
  )
}
