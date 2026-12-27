const REMEMBERED_KEYS = 1000

const inOrderOfNeed = (services) => {
  const byName = new Map(services.map((service) => [service.name, service]))
  if (byName.size !== services.length) { throw new Error('two services have the same name') }
  const placed = new Set(), order = []
  const place = (service, path) => {
    if (placed.has(service.name)) { return }
    if (path.includes(service.name)) { throw new Error(`services need each other in a loop: ${[...path, service.name].join(', ')}`) }
    service.needs.forEach((name) => {
      const needed = byName.get(name)
      if (!needed) { throw new Error(`${service.name} needs ${name}, which does not exist`) }
      place(needed, [...path, service.name])
    })
    placed.add(service.name)
    order.push(service)
  }
  services.forEach((service) => place(service, []))
  return order
}

/**
 * The shop's services and what they need of one another. Every change goes through here and is returned as events.
 *
 * A service's process (running, starting or crashed) is kept. Its condition (healthy, impaired or down) follows from
 * its process and from what it needs, so it is worked out each time and cannot go stale.
 *
 * Time and chance are given to it, never read, so its behaviour can be tested exactly.
 */
export class Fleet {

  #services
  #startMs
  #revision = 0
  #answers = new Map()

  constructor(services, { startMs = 5000 } = {}) {
    this.#services = new Map(inOrderOfNeed(services).map((service) => [service.name, { ...service, needs: [...service.needs], process: 'running', restarts: 0 }]))
    this.#startMs = startMs
  }

  has(name) { return this.#services.has(name) }

  get healthy() { return [...this.#conditions().values()].every((condition) => condition === 'healthy') }

  snapshot() {
    const conditions = this.#conditions()
    return { revision: this.#revision, services: [...this.#services.values()].map((service) => this.#view(service, conditions)) }
  }

  crash(name, reason) {
    const service = this.#services.get(name)
    if (service.process !== 'running') { return { ok: false, reason: `${name} is not running`, events: [] } }
    return { ok: true, events: this.#change(service, 'ServiceCrashed', () => { service.process = 'crashed' }, { reason }) }
  }

  restart(name, key, now) {
    const asked = key === undefined ? undefined : `${name} ${key}`
    if (asked !== undefined && this.#answers.has(asked)) { return { ...this.#answers.get(asked), events: [] } }
    const { events, ...answer } = this.#restart(this.#services.get(name), now)
    if (asked !== undefined) {
      this.#answers.set(asked, answer)
      if (this.#answers.size > REMEMBERED_KEYS) { this.#answers.delete(this.#answers.keys().next().value) }
    }
    return { ...answer, events }
  }

  advance(now) {
    return [...this.#services.values()]
      .filter((service) => service.process === 'starting' && service.startsAt <= now)
      .flatMap((service) => this.#change(service, 'ServiceStarted', () => { service.process = 'running'; delete service.startsAt }))
  }

  observeCalls(random) {
    const conditions = this.#conditions()
    return [...this.#services.values()].flatMap((service) => service.process !== 'running' ? [] : service.needs.filter(() => random() < 0.25).map((to) => {
      const condition = conditions.get(to)
      return { type: 'CallObserved', revision: this.#revision, from: service.name, to, ok: condition === 'healthy' || (condition === 'impaired' && random() < 0.6), ms: Math.round(20 + random() * 200) }
    }))
  }

  causes() {
    const conditions = this.#conditions()
    const named = (process) => [...this.#services.values()].filter((service) => service.process === process).map((service) => service.name)
    return {
      causes: named('crashed').map((service) => ({ service, impaired: [...conditions].filter(([name, condition]) => condition === 'impaired' && this.#relyOn(name, service)).map(([name]) => name) })),
      starting: named('starting'),
    }
  }

  #restart(service, now) {
    if (service.process !== 'crashed') { return { ok: false, reason: `${service.name} is already ${service.process}`, events: [] } }
    return { ok: true, events: this.#change(service, 'RestartRequested', () => { service.process = 'starting'; service.startsAt = now + this.#startMs; service.restarts++ }) }
  }

  #relyOn(name, other) {
    return this.#services.get(name).needs.some((needed) => needed === other || this.#relyOn(needed, other))
  }

  // Services are held with what they need before them, so one pass settles every condition.
  #conditions() {
    const conditions = new Map()
    this.#services.forEach((service) => {
      conditions.set(service.name, service.process !== 'running' ? 'down' : service.needs.some((name) => conditions.get(name) !== 'healthy') ? 'impaired' : 'healthy')
    })
    return conditions
  }

  #view({ name, team, build, needs, process, restarts }, conditions) {
    return { name, team, build, needs: [...needs], process, condition: conditions.get(name), restarts }
  }

  #change(service, type, apply, more = {}) {
    const before = this.#conditions()
    apply()
    const after = this.#conditions()
    const event = (kind, changed, extra = {}) => ({ type: kind, revision: ++this.#revision, service: this.#view(changed, after), ...extra })
    const affected = [...this.#services.values()].filter((other) => other !== service && before.get(other.name) !== after.get(other.name))
    return [event(type, service, more), ...affected.map((other) => event('ConditionChanged', other))]
  }
}
