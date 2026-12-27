import { spawn } from 'child_process'

export interface Program {
  url: string
  stop(): Promise<void>
}

// Runs one of the examples as its own process, and resolves with its address once it says it is listening.
export const program = async (file: string, args: string[] = [], env: Record<string, string> = {}): Promise<Program> => {
  const child = spawn(process.execPath, [file, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
  const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  let said = ''
  const url = await new Promise<string>((resolve, reject) => {
    const hear = (chunk: Buffer): void => {
      said += chunk.toString()
      const at = said.match(/listening on (\S+)/)
      if (at) { resolve(at[1]) }
    }
    child.stdout.on('data', hear)
    child.stderr.on('data', hear)
    child.once('exit', () => reject(new Error(`${file} ended before it listened: ${said}`)))
  })
  return { url, stop: () => { child.kill(); return ended } }
}
