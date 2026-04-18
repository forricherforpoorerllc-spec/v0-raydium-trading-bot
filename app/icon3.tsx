import { ImageResponse } from 'next/og'

// 512×512 — required for PWA splash screens and "Add to Home Screen" on Android
export const size = { width: 512, height: 512 }
export const contentType = 'image/png'

export default function Icon3() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 512,
          height: 512,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 38,
          padding: '80px 86px 72px',
          background: '#0a0a0a',
          borderRadius: 108,
        }}
      >
        <div style={{ width: 74, height: 112, background: '#00ffff', borderRadius: 16 }} />
        <div style={{ width: 74, height: 206, background: '#00ffff', borderRadius: 16 }} />
        <div style={{ width: 74, height: 300, background: '#00ffff', borderRadius: 16 }} />
      </div>
    ),
    { ...size },
  )
}
