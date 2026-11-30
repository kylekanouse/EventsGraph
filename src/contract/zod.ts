import { z } from 'zod'

// zod decides whether to compile a schema's parser, with new Function, when the schema is built; a Content Security
// Policy without 'unsafe-eval' refuses that, so this runs before any schema exists. Import z from here, never 'zod'.
z.config({ jitless: true })

export { z }
