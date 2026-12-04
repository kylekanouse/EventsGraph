import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { CONTRACT_SCHEMA_PATH, contractSchemas } from '../jsonSchema'

const published = path.resolve(__dirname, '../../../public', CONTRACT_SCHEMA_PATH)

describe('the published port contract', () => {

  it('matches the contract; run npm run build:contract-schemas after changing a published schema', () => {
    const files = contractSchemas()
    expect(fs.readdirSync(published).sort()).toEqual(Object.keys(files).sort())
    Object.entries(files).forEach(([name, schema]) => {
      expect(JSON.parse(fs.readFileSync(path.join(published, name), 'utf8')), name).toEqual(schema)
    })
  })

  it('says what a source may send, and points to check-source for the rules it cannot express', () => {
    const files = contractSchemas() as Record<string, { $schema: string, $comment: string, required?: string[], properties?: Record<string, unknown> }>
    Object.values(files).forEach((schema) => {
      expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema')
      expect(schema.$comment).toContain('check-source')
    })
    expect(files['manifest.schema.json'].required).toEqual(['contractVersion', 'oracle', 'contexts'])
    expect(files['intent-request.schema.json'].required).toEqual(['target', 'params'])
  })
})
