import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { ManifestSchema } from '../../../contract'
import { implicitOntology } from '../../../compose/ontology'
import { inProcessOracles } from '../inprocess'
import TranslatedOracle from '../translated/TranslatedOracle'
import { builtinSources } from '../builtin'
import { loadOperatorOntology } from '../ontology'

const scratch = (content: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eg-ontology-'))
  const file = path.join(dir, 'ontology.json')
  fs.writeFileSync(file, content)
  return file
}

describe('loadOperatorOntology', () => {

  it('loads the example, and treats a missing, malformed or invalid file as no operator ontology', () => {
    expect(loadOperatorOntology(path.resolve(__dirname, '../../ontology.example.json'))?.entities?.map((e) => e.type)).toEqual(['Quake', 'Region'])
    expect(loadOperatorOntology(path.join(os.tmpdir(), 'eg-no-such-ontology.json'))).toBeUndefined()
    expect(loadOperatorOntology(scratch('{not json'))).toBeUndefined()
    expect(loadOperatorOntology(scratch(JSON.stringify({ entities: [] })))).toBeUndefined()
  })
})

describe('implicit ontologies of the built-in sources', () => {

  it('names a type for every kind each in-process context declares or encodes', () => {
    inProcessOracles({ EVENTSGRAPH_ROUTING: 'on' }).forEach((adapter) => {
      const manifest = ManifestSchema.parse(adapter.manifest())
      manifest.contexts.forEach((context) => {
        const ontology = implicitOntology(context)
        const declared = context.kinds?.node?.map((k) => k.kind) ?? []
        expect(ontology.entities?.map((e) => e.type), `${adapter.id}/${context.id}`).toEqual(expect.arrayContaining(declared))
      })
    })
    const quakes = ManifestSchema.parse(new TranslatedOracle(builtinSources()[0]).manifest())
    expect(implicitOntology(quakes.contexts[0]).entities?.map((e) => e.type)).toEqual(['Quake', 'Region', 'Agency', 'Source'])
  })
})
