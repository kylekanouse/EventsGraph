import { Ontology, OntologySchema, Translation, TranslationSchema } from '../../contract'

const issues = (error: { issues: Array<{ path: PropertyKey[], message: string }> }): string => error.issues.slice(0, 2).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')

// Bindings alone, or `{ translation, ontology }`: the bindings and the types they produce, with what each field means.
export const parseBindings = (text: string | undefined): { translation: Translation, ontology?: Ontology } => {
  let json: unknown
  try { json = JSON.parse(text ?? '') } catch { throw new Error('the bindings are not JSON') }
  const wrapped = typeof json === 'object' && json !== null && 'translation' in json
  const checked = TranslationSchema.safeParse(wrapped ? (json as { translation: unknown }).translation : json)
  if (!checked.success) { throw new Error(`the bindings are not a translation: ${issues(checked.error)}`) }
  if (!wrapped || (json as { ontology?: unknown }).ontology === undefined) { return { translation: checked.data } }
  const ontology = OntologySchema.safeParse((json as { ontology: unknown }).ontology)
  if (!ontology.success) { throw new Error(`the types are not an ontology: ${issues(ontology.error)}`) }
  return { translation: checked.data, ontology: ontology.data }
}
