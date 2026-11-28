// Maps val from [min, max] onto [0, 1], clamped.
export const normalize = (val: number, max: number, min: number): number => Math.max(0, Math.min(1, (val - min) / (max - min)))
