import { realpathSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

const cli = pathToFileURL(realpathSync(new URL('../../node_modules/@runeditrun/rer/cli', import.meta.url)) + '/')
const adopted = new URL('../../src/modules/agent-door/conformance/', import.meta.url)

// Keep the packaged installer and hosted verifier, and run the conformance
// assertions from the same Base revision as Plinth's agent-door implementation.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === new URL('agent-door.mjs', cli).href && specifier === '../modules/agent-door/conformance/index.mjs') {
      return { url: new URL('index.mjs', adopted).href, shortCircuit: true }
    }
    if (['agent-door.mjs', 'agent-surface.mjs'].some(file => context.parentURL === new URL(file, cli).href) && specifier === '../modules/agent-door/conformance/surface.mjs') {
      return { url: new URL('surface.mjs', adopted).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
