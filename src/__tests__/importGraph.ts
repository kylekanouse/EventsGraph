import fs from 'fs'
import path from 'path'
import { builtinModules } from 'module'

export interface ImportGraph {
  root: string
  files: string[]
  imports: Map<string, Set<string>>
  packages: Map<string, Set<string>>
  // Relative specifiers that resolve only because the filesystem ignores case; they fail on Linux.
  caseMismatches: Array<{ from: string, specifier: string, actual: string }>
}

const SOURCE = /\.(ts|tsx|js|mjs)$/
const EXTENSIONS = ['.ts', '.tsx', '.d.ts', '.js', '.mjs']
const SPECIFIER = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]|reference\s+path=['"]([^'"]+)['"]/g
const BUILTINS = new Set(builtinModules)

export const toPosix = (file: string): string => file.split(path.sep).join('/')

const listSources = (dir: string, skip: (rel: string) => boolean, root: string, out: string[] = []): string[] => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const rel = toPosix(path.relative(root, full))
    if (skip(rel)) { continue }
    if (entry.isDirectory()) { listSources(full, skip, root, out) } else if (SOURCE.test(entry.name)) { out.push(rel) }
  }
  return out
}

export const specifiersOf = (text: string): string[] => {
  const found: string[] = []
  let match: RegExpExecArray | null
  SPECIFIER.lastIndex = 0
  while ((match = SPECIFIER.exec(text))) { found.push((match[1] || match[2] || match[3] || match[4] || match[5]) as string) }
  return found
}

export const packageOf = (specifier: string): string | undefined => {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:')) { return undefined }
  const parts = specifier.split('/')
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  return BUILTINS.has(name) ? undefined : name
}

// realpath gives the on-disk spelling, so a case-only difference from the requested path is visible on macOS too.
const resolveRelative = (root: string, from: string, specifier: string): { files: string[], requested?: string, actual?: string } => {
  const bare = specifier.replace(/\?.*$/, '')
  const base = path.resolve(root, path.dirname(from), bare)
  const candidates = [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => path.join(base, 'index' + ext))]
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) { continue }
    const actual = fs.realpathSync.native(candidate)
    const files = [toPosix(path.relative(root, actual))]
    // A .d.ts beside a .js is a type shim for the .js the bundler loads.
    if (actual.endsWith('.d.ts')) {
      const js = actual.slice(0, -'.d.ts'.length) + '.js'
      if (fs.existsSync(js)) { files.push(toPosix(path.relative(root, js))) }
    }
    return { files, requested: toPosix(path.relative(root, candidate)), actual: files[0] }
  }
  return { files: [] }
}

export const buildImportGraph = (root: string, dirs: string[] = ['src'], skip: (rel: string) => boolean = (rel) => rel.includes('/assets/')): ImportGraph => {

  const files = dirs.flatMap((dir) => listSources(path.join(root, dir), skip, root))
  const imports = new Map<string, Set<string>>()
  const packages = new Map<string, Set<string>>()
  const caseMismatches: ImportGraph['caseMismatches'] = []

  for (const file of files) {
    const local = new Set<string>(), external = new Set<string>()
    for (const specifier of specifiersOf(fs.readFileSync(path.join(root, file), 'utf8'))) {
      const pkg = packageOf(specifier)
      if (pkg) { external.add(pkg); continue }
      if (!specifier.startsWith('.')) { continue }
      const resolved = resolveRelative(root, file, specifier)
      resolved.files.forEach((target) => local.add(target))
      if (resolved.requested && resolved.actual && resolved.requested !== resolved.actual && resolved.requested.toLowerCase() === resolved.actual.toLowerCase()) {
        caseMismatches.push({ from: file, specifier, actual: resolved.actual })
      }
    }
    imports.set(file, local)
    packages.set(file, external)
  }

  return { root, files, imports, packages, caseMismatches }
}

export const reachableFrom = (graph: ImportGraph, entries: string[]): Set<string> => {
  const seen = new Set<string>(), stack = [...entries]
  while (stack.length) {
    const file = stack.pop() as string
    if (seen.has(file)) { continue }
    seen.add(file)
    graph.imports.get(file)?.forEach((next) => stack.push(next))
  }
  return seen
}

export const isTestFile = (file: string): boolean => file.includes('/__tests__/') || /\.(test|spec)\.ts$/.test(file)

// Every import from a non-test file under `from` to a file under `to`, as "importer -> imported". Tests may span contexts.
export const crossings = (graph: ImportGraph, from: string, to: string): string[] => {
  const out: string[] = []
  graph.imports.forEach((targets, file) => {
    if (!file.startsWith(from) || isTestFile(file)) { return }
    targets.forEach((target) => { if (target.startsWith(to)) { out.push(`${file} -> ${target}`) } })
  })
  return out.sort()
}
