export default function DashboardLoading() {
  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 animate-pulse">
      {/* Top bar skeleton */}
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-4 w-32 rounded bg-secondary" />
          <div className="h-3 w-48 rounded bg-secondary/60" />
        </div>
        <div className="h-8 w-24 rounded-md bg-secondary" />
      </div>

      {/* Stat cards skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="p-4 rounded-lg border border-border bg-card space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-3 w-20 rounded bg-secondary" />
              <div className="w-7 h-7 rounded bg-secondary" />
            </div>
            <div className="h-7 w-24 rounded bg-secondary" />
            <div className="h-3 w-32 rounded bg-secondary/60" />
          </div>
        ))}
      </div>

      {/* Content area skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-lg border border-border bg-card p-4 space-y-3">
          <div className="h-4 w-32 rounded bg-secondary" />
          <div className="space-y-2">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="h-8 w-8 rounded-full bg-secondary shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 rounded bg-secondary" style={{ width: `${55 + i * 7}%` }} />
                  <div className="h-2.5 rounded bg-secondary/60" style={{ width: `${35 + i * 5}%` }} />
                </div>
                <div className="h-6 w-16 rounded-full bg-secondary shrink-0" />
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <div className="h-4 w-24 rounded bg-secondary" />
          <div className="space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-3 rounded bg-secondary/60" style={{ width: `${40 + i * 8}%` }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
