import { ImageResponse } from 'next/og'

export const size = { width: 180, height: 180 }
export const contentType = 'image/png'

// Same 3-bar design scaled to 180×180 for Apple touch icon
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 180,
          height: 180,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 14,
          padding: '28px 30px 24px',
          background: '#0a0a0a',
        }}
      >
        <div style={{ width: 26, height: 38,  background: '#00ffff', borderRadius: 5 }} />
        <div style={{ width: 26, height: 72,  background: '#00ffff', borderRadius: 5 }} />
        <div style={{ width: 26, height: 106, background: '#00ffff', borderRadius: 5 }} />
      </div>
    ),
    { ...size },
  )
}
