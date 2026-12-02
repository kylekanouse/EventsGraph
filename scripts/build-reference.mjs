// Builds Events Graph's own reference assets under public/assets/foundation/: curves sampled as pairs of axis values,
// and landmark labels placed by `at`. Every value is computed here; nothing is read from elsewhere.
// Usage: node scripts/build-reference.mjs
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const OUT = path.resolve('public/assets/foundation')

const LICENCE = 'Apache-2.0'

const round = (n) => Number(n.toPrecision(8))

// Spaced evenly on a log axis and on a linear one, so a curve reads smoothly on either.
const samples = (from, to, count) => {
  const out = new Set()
  for (let i = 0; i <= count; i++) {
    out.add(round(from * Math.pow(to / from, i / count)))
    out.add(round(from + (to - from) * i / count))
  }
  return [...out].sort((a, b) => a - b)
}

const curve = (xs, f) => xs.flatMap((x) => [x, round(f(x))])

const write = async (name, credit, body) => {
  await writeFile(path.join(OUT, name), JSON.stringify({ credit, licence: LICENCE, ...body }))
  const [key, items] = Object.entries(body)[0]
  console.log(`${name}: ${items.length} ${key}`)
}

const POWERS = [[1, 'ten'], [2, 'a hundred'], [3, 'a thousand'], [4, 'ten thousand'], [5, 'a hundred thousand'], [6, 'a million'], [9, 'a billion'], [12, 'a trillion']]

const SUPERSCRIPT = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }

const power = (exponent) => `10${String(exponent).split('').map((c) => SUPERSCRIPT[c]).join('')}`

await mkdir(OUT, { recursive: true })
await write('curve-x-over-ln-x.json', 'Reference curve x / ln x: Events Graph (computed)', { lines: [curve(samples(2, 20000, 200), (x) => x / Math.log(x))] })
await write('curve-identity.json', 'Reference curve y = x: Events Graph (computed)', { lines: [[0, 0, ...curve(samples(1, 20000, 200), (x) => x)]] })
await write('landmarks-powers-of-ten.json', 'Landmarks: Events Graph', { labels: POWERS.map(([e, text]) => ({ text, at: [Math.pow(10, e), 0] })) })
// Placed at the far end of the other axis, so on an axis over exponents they stand clear of its tick labels.
await write('landmarks-power-exponents.json', 'Landmarks: Events Graph', {
  labels: [[6, 'a million'], [12, 'a trillion'], [100, 'a googol']].map(([e, text]) => ({ text: `${text} (${power(e)})`, at: [e, 100] })),
})
