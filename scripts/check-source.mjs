// Checks a remote source against the contract the way Events Graph reads it.
// Usage: npm run check-source -- <baseUrl> [--token-env NAME] [--seconds 5] [--json]
// Exit code: 0 conforms, 1 something was refused, 2 the manifest could not be fetched.
import { createServer } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const option = (name) => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? undefined : args[at + 1]
}
const VALUED = ['--token-env', '--seconds']
const [baseUrl] = args.filter((arg, i) => !arg.startsWith('--') && !VALUED.includes(args[i - 1]))
if (!baseUrl) {
  console.error('Usage: npm run check-source -- <baseUrl> [--token-env NAME] [--seconds 5] [--json]')
  process.exit(2)
}

process.env.LOG_LEVEL ??= 'silent'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
let exit = 2
try {
  const { checkSource, formatCheck } = await server.ssrLoadModule('/src/server/check/checkSource.ts')
  const seconds = Number(option('seconds') ?? 5)
  const check = await checkSource({ baseUrl, tokenEnv: option('token-env'), seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 5 })
  console.log(args.includes('--json') ? JSON.stringify(check, null, 2) : formatCheck(check))
  exit = check.exit
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
} finally {
  await server.close()
}
process.exit(exit)
