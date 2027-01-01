import { Plugin, defineConfig, mergeConfig } from 'vite'
import { resolve } from 'path'
import base from './vite.config.mts'

const at = (path: string): string => resolve(import.meta.dirname, path)

// The shell's environment wins over src/server/.env, so a developer's own settings never reach the published page.
Object.assign(process.env, { ENABLE_STATS: 'false', ENABLE_ASSISTANT: 'false', WS_URL: '', INIT_GRAPH_LOAD_SOUND_URL: '' })

const workerForServer = (): Plugin => ({
  name: 'worker-for-server',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!importer || !source.endsWith('/server')) { return null }
    const found = await this.resolve(source, importer, { ...options, skipSelf: true })
    return found?.id === at('src/client/lib/server.ts') ? at('src/demo/server.ts') : null
  },
})

// A file host sends no policy of its own, so the page carries it. Nothing here needs another address.
const POLICY = [
  "default-src 'self'", "script-src 'self'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "media-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self' data: blob:", "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ')

const ownPage = (): Plugin => ({
  name: 'demo-page',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'description', content: 'A live 3D interface to complex systems. Find what failed in a small shop\'s services and fix it.' }, injectTo: 'head' },
    { tag: 'style', children: '#small-screen{display:none}@media(max-width:900px){#small-screen{display:block;position:fixed;inset:auto 0 0;z-index:2000;padding:12px 72px 12px 16px;background:#1b1d22;color:#fff;font:14px/1.4 sans-serif}}', injectTo: 'head' },
    { tag: 'div', attrs: { id: 'small-screen', role: 'note' }, children: 'Best on a desktop: on a small screen the panels cover the scene.', injectTo: 'body' },
  ],
})

export default defineConfig((env) => mergeConfig(typeof base === 'function' ? base(env) as object : base, {
  plugins: [workerForServer(), ownPage()],
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  resolve: { alias: { crypto: at('src/demo/node/crypto.ts'), fs: at('src/demo/node/fs.ts'), pino: at('src/demo/node/pino.ts') } },
  worker: { format: 'es' },
  build: { outDir: at('dist-demo') },
}))
