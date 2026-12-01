export interface ViewOption {
  id: string
  label: string
}

export interface ScaleTick {
  label: string
  // 0 at the top of the scale, 1 at its bottom.
  at: number
}

// A key to an axis the view maps, such as depth below a map.
export interface AxisKey {
  label: string
  ticks: ScaleTick[]
}

export interface ViewsState {
  options: ViewOption[]
  current?: string
  // A compass is offered where north means something.
  compass: boolean
  scale?: AxisKey
  // The desktop camera orbits a target instead of flying freely.
  locked?: boolean
}

export const NO_VIEWS: ViewsState = { options: [], compass: false }
