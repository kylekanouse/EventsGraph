// A need that no supplier meets, reported to the operator, who can close it (IDIOMATIC_ARCHITECTURE.md §6). Served
// on the operator API, not to viewers.
export type Gap =
  // A field with no description: the viewer guesses what it means and how prominent it is.
  | { kind: 'inferred', of: 'field', oracle: string, context: string, entity: 'node' | 'link' | 'activity', property: string }
  // An activity kind with no outcome: the viewer takes it as ok, whatever the kind is called.
  | { kind: 'inferred', of: 'outcome', oracle: string, context: string, occurrence: string }
  // Presentation an older manifest named, which contract 7 no longer reads: a profile channel, how many rules set it,
  // and what in the current contract says what it said.
  | { kind: 'dropped', of: 'presentation', oracle: string, context: string, channel: string, count: number, instead: string }
  // A facet the operator requires for a type that its declared fields cannot earn; contexts whose types declare that
  // role could supply it.
  | { kind: 'missing', of: 'ingredient', type: string, facet: string, role: string, couldSupply: Array<{ oracle: string, context: string, type: string }> }
  // Several of a type's fields share one role and nothing says which carries it: the viewer takes the first.
  | { kind: 'unpaired', of: 'role', type: string, role: string, properties: string[] }
  // Types one context shows that draw in the same identity colour; the slots no type there or declared elsewhere
  // holds, and a slot for each type but one, for the operator to declare. Never applied: a slot follows only from a
  // type's declaration or name.
  | { kind: 'shared', of: 'identity', oracle: string, context: string, slot: number, types: string[], free: number[], proposal: Array<{ type: string, identity: number }> }
  // A type declares a slot past the palette's size, so it draws in the slot it wraps to.
  | { kind: 'wrapped', of: 'identity', type: string, declared: number, drawn: number }
