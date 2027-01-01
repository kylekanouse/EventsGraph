// Stands in for node:fs: the demo has no configuration files to find.
export default {
  existsSync: (_path: string): boolean => false,
  readFileSync: (path: string): string => { throw new Error(`no file ${path}`) },
}
