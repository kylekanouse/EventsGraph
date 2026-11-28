export interface FrameSummary {
  frames: number
  seconds: number
  fps: number
  p50Ms: number
  p95Ms: number
  maxMs: number
}

export const percentile = (sorted: number[], p: number): number => {
  if (!sorted.length) { return 0 }
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]
}

export const summarizeFrames = (frameTimesMs: number[]): FrameSummary => {

  const sorted = [...frameTimesMs].sort((a, b) => a - b),
        totalMs = frameTimesMs.reduce((sum, t) => sum + t, 0),
        seconds = totalMs / 1000

  return {
    frames: frameTimesMs.length,
    seconds: round(seconds),
    fps: (seconds > 0) ? round(frameTimesMs.length / seconds) : 0,
    p50Ms: round(percentile(sorted, 50)),
    p95Ms: round(percentile(sorted, 95)),
    maxMs: round(sorted.length ? sorted[sorted.length - 1] : 0),
  }
}

const round = (n: number): number => Math.round(n * 100) / 100
