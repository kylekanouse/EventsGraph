import { spawn } from 'child_process'
import http from 'http'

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

// A request as written, where fetch would tidy the path or refuse the headers. Resolves with its status.
export const raw = (url: string, method: string, address: string, headers: Record<string, string> = {}, body?: string): Promise<number | undefined> => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(url)
  const req = http.request({ hostname, port, method, path: address, headers }, (res) => { res.resume(); resolve(res.statusCode) })
  req.on('error', reject)
  req.end(body)
})
