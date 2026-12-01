export interface PlacementInput {
  slots: number[]
  positions: Float32Array
  isPlaced(slot: number): boolean
  neighbours(slot: number): Iterable<number>
  randomFor(slot: number): () => number
}

const JITTER: number = 5,
      SPIRAL_RADIUS: number = 10,
      ROLL: number = Math.PI * (3 - Math.sqrt(5)),
      YAW: number = Math.PI * 20 / (9 + Math.sqrt(221))

// New nodes start near the centroid of their already-placed neighbours, in the order given; nodes with none start on
// d3-force's initial spiral around the origin. Returns one [x, y, z] per slot.
export const placeNodes = (input: PlacementInput): Array<[number, number, number]> => {

  const placed = new Map<number, number>(),
        out: Array<[number, number, number]> = []

  let spiral = 0

  input.slots.forEach((slot: number): void => {

    let x = 0, y = 0, z = 0, count = 0

    for (const other of input.neighbours(slot)) {
      if (other === slot) { continue }
      let p: [number, number, number] | undefined
      if (placed.has(other)) {
        p = out[placed.get(other) as number]
      } else if (input.isPlaced(other)) {
        p = [input.positions[other * 3], input.positions[other * 3 + 1], input.positions[other * 3 + 2]]
      }
      if (p) { x += p[0]; y += p[1]; z += p[2]; count++ }
    }

    if (count) {
      const random = input.randomFor(slot), jitter = (): number => (random() * 2 - 1) * JITTER
      out.push([x / count + jitter(), y / count + jitter(), z / count + jitter()])
    } else {
      const i = spiral++,
            radius = SPIRAL_RADIUS * Math.cbrt(0.5 + i),
            roll = i * ROLL,
            yaw = i * YAW
      out.push([radius * Math.sin(roll) * Math.cos(yaw), radius * Math.cos(roll), radius * Math.sin(roll) * Math.sin(yaw)])
    }

    placed.set(slot, out.length - 1)
  })

  return out
}
