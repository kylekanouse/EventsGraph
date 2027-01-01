// Stands in for node:crypto. The only hash the demo's code takes is for the server's audit log, which it has not got.
export const randomUUID = (): string => globalThis.crypto.randomUUID()

export const createHash = () => {
  const hash = { update: (_text: string) => hash, digest: (_encoding?: string): string => '' }
  return hash
}
