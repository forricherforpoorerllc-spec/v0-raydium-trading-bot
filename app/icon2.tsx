import { ImageResponse } from 'next/og'

// 48×48 — Google Search minimum PNG favicon size
export const size = { width: 48, height: 48 }
export const contentType = 'image/png'

export default function Icon2() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 48,
          height: 48,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 4,
          padding: '8px 9px 7px',
          background: '#0a0a0a',
          borderRadius: 10,
        }}
      >
        <div style={{ width: 7, height: 10, background: '#00ffff', borderRadius: 2 }} />
        <div style={{ width: 7, height: 19, background: '#00ffff', borderRadius: 2 }} />
        <div style={{ width: 7, height: 28, background: '#00ffff', borderRadius: 2 }} />
      </div>
    ),
    { ...size },
  )
}
