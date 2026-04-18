import { ImageResponse } from 'next/og'

export const runtime = 'edge'
export const alt = 'RaydiumPump — Free Solana Volume Bot & Token Launcher'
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

        {/* 3-bar logo icon */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            gap: 18,
            marginBottom: 40,
          }}
        >
          <div style={{ width: 36, height: 54, background: '#00ffff', borderRadius: 8 }} />
          <div style={{ width: 36, height: 100, background: '#00ffff', borderRadius: 8 }} />
          <div style={{ width: 36, height: 146, background: '#00ffff', borderRadius: 8 }} />
        </div>

        {/* Title */}
        <div
          style={{
            fontSize: 72,
            fontWeight: 800,
            color: '#ffffff',
            letterSpacing: '-2px',
            lineHeight: 1,
            marginBottom: 16,
          }}
        >
          RaydiumPump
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
          Free Solana Volume Bot & Token Launcher
        </div>

        {/* Feature pills */}
        <div
          style={{
            display: 'flex',
            gap: 16,
          }}
        >
          {['Raydium AMM · CLMM · CPMM', 'pump.fun · PumpSwap', 'Freeze Authority'].map(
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
          raydiumPump.com
        </div>
      </div>
    ),
    { ...size },
  )
}
