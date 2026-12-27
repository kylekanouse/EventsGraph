const ONE_FAILURE = ['ledger']

// Restarting payments alone leaves it impaired: ledger has to be running first.
const TWO_FAILURES = ['payments', 'ledger']

/**
 * What breaks, and when: one failure soon after someone starts watching, then another each time the shop has been
 * healthy for a while. Nothing new breaks while no one is watching.
 */
export class Incidents {

  #firstMs
  #nextMs
  #plan
  #count = 0
  #watchedSince
  #recoveredAt
  #trouble = false

  constructor({ firstMs = 5000, nextMs = 45000, plan = [ONE_FAILURE, TWO_FAILURES] } = {}) {
    this.#firstMs = firstMs
    this.#nextMs = nextMs
    this.#plan = plan
  }

  // The services to crash now.
  due({ now, watched, healthy }) {
    if (!healthy) { this.#trouble = true } else if (this.#trouble) { this.#trouble = false; this.#recoveredAt = now }
    if (!watched) { this.#watchedSince = undefined; return [] }
    this.#watchedSince ??= now
    if (!healthy || now - this.#watchedSince < this.#firstMs) { return [] }
    if (this.#recoveredAt !== undefined && now - this.#recoveredAt < this.#nextMs) { return [] }
    return this.#plan[this.#count++ % this.#plan.length]
  }
}
