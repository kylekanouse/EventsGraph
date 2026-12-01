import { describe, it, expect } from 'vitest'
import { listenHost } from '../host'

describe('the viewer server\'s bind address', () => {

  it('is loopback unless the operator names another', () => {
    expect(listenHost({})).toEqual({ host: '127.0.0.1', loopback: true })
    expect(listenHost({ EVENTSGRAPH_HOST: '  ' })).toEqual({ host: '127.0.0.1', loopback: true })
    expect(listenHost({ EVENTSGRAPH_HOST: '0.0.0.0' })).toEqual({ host: '0.0.0.0', loopback: false })
    expect(listenHost({ EVENTSGRAPH_HOST: '192.168.1.20' })).toEqual({ host: '192.168.1.20', loopback: false })
  })

  it('counts every loopback spelling as loopback', () => {
    expect(['localhost', '::1', '127.0.0.1', '127.1.2.3'].map((host) => listenHost({ EVENTSGRAPH_HOST: host }).loopback)).toEqual([true, true, true, true])
    expect(listenHost({ EVENTSGRAPH_HOST: '::' }).loopback).toBe(false)
  })
})
