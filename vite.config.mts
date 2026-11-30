import { Plugin, defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

// A-Frame's bundled layout-bmfont-text builds property getters with new Function, which a Content Security Policy
// without 'unsafe-eval' refuses; the same getters without eval. The build fails if A-Frame stops matching.
const BMFONT_GETTER = /function (\w)\((\w)\)\{return new Function\(\["return function "\+\2\+"\(\) \{","  return this\._"\+\2,"\}"\]\.join\("\\n"\)\)\(\)\}/

const aframeWithoutEval = (): Plugin => ({
  name: 'aframe-without-eval',
  transform(code, id) {
    if (!/[\\/]aframe[\\/]dist[\\/]aframe-[^\\/]*\.js$/.test(id)) { return null }
    if (!BMFONT_GETTER.test(code)) { this.error(`A-Frame no longer matches the getter this build rewrites (${id}); check it for new Function`) }
    return { code: code.replace(BMFONT_GETTER, 'function $1($2){return function(){return this["_"+$2]}}'), map: null }
  },
})

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, resolve(import.meta.dirname, 'src/server'), '')

  return {
    plugins: [react(), aframeWithoutEval()],
    root: 'src/client',
    publicDir: resolve(import.meta.dirname, 'public'),
    css: {
      // The bundled Semantic UI stylesheet has rules browsers drop as invalid; Lightning CSS fails the build on them.
      lightningcss: { errorRecovery: true },
    },
    build: {
      outDir: resolve(import.meta.dirname, 'dist'),
      emptyOutDir: true,
    },
    resolve: {
      alias: {
        // Force ALL 'three' imports to resolve to A-Frame's super-three.
        // This eliminates the "Multiple instances of Three.js" problem.
        'three/addons': resolve(import.meta.dirname, 'node_modules/aframe/node_modules/three/examples/jsm'),
        'three': resolve(import.meta.dirname, 'node_modules/aframe/node_modules/three'),
      }
    },
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://localhost:8050',
          changeOrigin: true,
        },
        '/socket.io': {
          target: 'http://localhost:8050',
          ws: true,
        },
      },
    },
    define: {
      // From src/server/.env
      __ENABLE_STATS__: env.ENABLE_STATS === 'true',
      __ENABLE_ASSISTANT__: env.ENABLE_ASSISTANT === 'true',
      __WS_SERVICE_URL__: JSON.stringify(env.WS_URL || ''),
      __INIT_SOUND_LOAD_URL__: JSON.stringify(env.INIT_GRAPH_LOAD_SOUND_URL || ''),

      // Observer channel IDs (static strings)
      __OBSERVER_GRAPH_LOADED_CHANNEL_ID__: JSON.stringify('graphLoaded'),
      __OBSERVER_ENTITY_CLICKED_CHANNEL_ID__: JSON.stringify('entityClicked'),
      __OBSERVER_ENTITY_ACTIVE_CHANNEL_ID__: JSON.stringify('entityActive'),
      __OBSERVER_ENTITY_FOCUSED_CHANNEL_ID__: JSON.stringify('entityFocused'),
      __OBSERVER_ENTITY_HOVER_CHANNEL_ID__: JSON.stringify('entityHover'),
      __OBSERVER_ENTITY_ON_STAGE_CHANNEL_ID__: JSON.stringify('entityOnStage'),
      __OBSERVER_ENTITIES_ON_STAGE_CHANNEL_ID__: JSON.stringify('entitiesOnStage'),
      __OBSERVER_VRCONTROLS_CLICKED_CHANNEL_ID__: JSON.stringify('vrClickedControls'),
      __OBSERVER_COMMANDS_CHANNEL_ID__: JSON.stringify('commands'),
      __OBSERVER_NODE_CLICKED_CHANNEL_ID__: JSON.stringify('nodeClicked'),
      __OBSERVER_NODE_FOCUSED_CHANNEL_ID__: JSON.stringify('nodeFocused'),
      __OBSERVER_NODE_ACTIVE_CHANNEL_ID__: JSON.stringify('nodeActive'),
      __OBSERVER_NODES_ACTIVE_CHANNEL_ID__: JSON.stringify('nodesActive'),
      __OBSERVER_NODES_ON_STAGE_CHANNEL_ID__: JSON.stringify('nodesOnStage'),
      __OBSERVER_KEYS_CONTROLS_CHANNEL_ID__: JSON.stringify('keysControls'),
      __OBSERVER_INTERACTIVE_ENTITY_ON_STAGE_CHANNEL_ID__: JSON.stringify('interactiveEntityOnStage'),
      __OBSERVER_INTERACTIVE_ENTITIES_ON_STAGE_CHANNEL_ID__: JSON.stringify('interactiveEntitiesOnStage'),
      __OBSERVER_NAV_SELECTED_TYPES_CHANNEL_ID__: JSON.stringify('navSelectedTypes'),
      __OBSERVER_NAVIGATION_CHANNEL_ID__: JSON.stringify('nav'),
    },
  }
})
