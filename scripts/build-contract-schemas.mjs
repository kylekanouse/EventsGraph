// Writes the port contract as JSON Schema under public/contract/v<version>/, which a running Events Graph serves.
// A test fails when these files differ from the contract, so run this after changing a published schema.
// Usage: npm run build:contract-schemas
import { createServer } from 'vite'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
try {
  const { contractSchemas, CONTRACT_SCHEMA_PATH } = await server.ssrLoadModule('/src/contract/jsonSchema.ts')
  const out = path.join(root, 'public', CONTRACT_SCHEMA_PATH)
  await mkdir(out, { recursive: true })
  const files = contractSchemas()
  for (const stale of (await readdir(out)).filter((name) => !(name in files))) { await rm(path.join(out, stale)) }
  for (const [name, schema] of Object.entries(files)) { await writeFile(path.join(out, name), JSON.stringify(schema, null, 2) + '\n') }
  console.log(`wrote ${Object.keys(files).length} schemas to ${path.relative(root, out)}`)
} finally {
  await server.close()
}
