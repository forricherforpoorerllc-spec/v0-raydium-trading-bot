import { ImageResponse } from 'next/og'

// 192×192 — multiple of 48, satisfies Google Search favicon requirements
// Also used for Android Chrome and PWA home-screen icons
export const size = { width: 192, height: 192 }
export const contentType = 'image/png'

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 192,
          height: 192,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 14,
          padding: '30px 32px 28px',
          background: '#0a0a0a',
          borderRadius: 40,
        }}
      >
        <div style={{ width: 28, height: 42,  background: '#00ffff', borderRadius: 6 }} />
        <div style={{ width: 28, height: 77,  background: '#00ffff', borderRadius: 6 }} />
        <div style={{ width: 28, height: 112, background: '#00ffff', borderRadius: 6 }} />
      </div>
    ),
    { ...size },
  )
}
