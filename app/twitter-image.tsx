import { ImageResponse } from 'next/og'

export const runtime = 'edge'
export const alt = 'Solana Launch Tools — Solana Token Creation & Management'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function TwitterImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 1200,
          height: 630,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0a0a0a',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Subtle radial glow */}
        <div
          style={{
            position: 'absolute',
            top: -200,
            left: 300,
            width: 600,
            height: 600,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(0,255,255,0.08) 0%, transparent 70%)',
          }}
        />

        {/* Brand mark */}
        <div style={{width:126,height:126,display:"flex",alignItems:"center",justifyContent:"center",borderRadius:28,background:"#00d9c7",marginBottom:32}}>
          <svg width="94" height="94" viewBox="0 0 48 48" fill="none"><path d="m4 14 20-11 20 11-20 11Z" fill="#0b1117"/><path d="m4 25 20 11 20-11M4 36l20 11 20-11" stroke="#0b1117" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </div>


        {/* Title */}
        <div
          style={{
            fontSize: 66,
            fontWeight: 800,
            color: '#ffffff',
            letterSpacing: '-2px',
            lineHeight: 1,
            marginBottom: 16,
          }}
        >
          Solana Launch Tools
        </div>

        {/* Subtitle */}
        <div
          style={{
            fontSize: 28,
            fontWeight: 500,
            color: '#00ffff',
            letterSpacing: '0.5px',
            marginBottom: 32,
          }}
        >
          Solana Token Creation & Management
        </div>

        {/* Feature pills */}
        <div
          style={{
            display: 'flex',
            gap: 16,
          }}
        >
          {['Classic SPL', 'Token-2022', 'Token management'].map(
            (label) => (
              <div
                key={label}
                style={{
                  fontSize: 18,
                  fontWeight: 500,
                  color: 'rgba(255,255,255,0.6)',
                  padding: '10px 24px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.04)',
                }}
              >
                {label}
              </div>
            ),
          )}
        </div>

        {/* Domain */}
        <div
          style={{
            position: 'absolute',
            bottom: 32,
            fontSize: 18,
            fontWeight: 600,
            color: 'rgba(255,255,255,0.3)',
            letterSpacing: '2px',
          }}
        >
          solanalaunchtools.com
        </div>
      </div>
    ),
    { ...size },
  )
}
