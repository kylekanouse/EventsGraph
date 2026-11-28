import { describe, it, expect } from 'vitest'
import EventsGraphDataRepo from '../../repos/EventsGraphDataRepo'

// The repo is exported as a singleton with BasicNetwork and DummyData pre-registered.

describe('EventsGraphDataRepo', () => {

  // ── getCollectionIDs ──────────────────────────────────────────

  describe('getCollectionIDs', () => {
    it('returns all registered collection IDs', () => {
      const ids = EventsGraphDataRepo.getCollectionIDs()
      expect(Array.isArray(ids)).toBe(true)
      expect(ids.length).toBeGreaterThanOrEqual(2)
      expect(ids).toContain('basicnetwork')
      expect(ids).toContain('dummydata')
    })
  })

  // ── getCollectionContextIDs ───────────────────────────────────

  describe('getCollectionContextIDs', () => {
    it('returns the context IDs of a known collection', () => {
      expect(EventsGraphDataRepo.getCollectionContextIDs('dummydata')).toEqual(['dummydata-basic'])
      expect(EventsGraphDataRepo.getCollectionContextIDs('basicnetwork')).toEqual(['basicnetwork-live'])
    })

    it('returns undefined for an unknown collection', () => {
      expect(EventsGraphDataRepo.getCollectionContextIDs('nonexistent')).toBeUndefined()
    })
  })

  // ── findCollectionByID ────────────────────────────────────────

  describe('findCollectionByID', () => {
    it('returns correct oracle for known ID', () => {
      const collection = EventsGraphDataRepo.findCollectionByID('dummydata')
      expect(collection).toBeDefined()
      expect(collection!.getID()).toBe('dummydata')
    })

    it('returns correct oracle for basicnetwork', () => {
      const collection = EventsGraphDataRepo.findCollectionByID('basicnetwork')
      expect(collection).toBeDefined()
      expect(collection!.getID()).toBe('basicnetwork')
    })

    it('returns correct oracle for dummydata', () => {
      const collection = EventsGraphDataRepo.findCollectionByID('dummydata')
      expect(collection).toBeDefined()
      expect(collection!.getID()).toBe('dummydata')
    })

    it('returns undefined for unknown ID', () => {
      const collection = EventsGraphDataRepo.findCollectionByID('nonexistent')
      expect(collection).toBeUndefined()
    })
  })

  // ── openFeed ──────────────────────────────────────────────

  describe('openFeed', () => {
    it('throws when the collection is not found', () => {
      expect(() => EventsGraphDataRepo.openFeed({ collection: 'nonexistent', context: 'ctx', isStream: true, params: {} }, () => {})).toThrow('Unable to find collection')
    })

    it('throws when the context is not found', () => {
      expect(() => EventsGraphDataRepo.openFeed({ collection: 'dummydata', context: 'nonexistent', isStream: false, params: {} }, () => {})).toThrow('Unable to find context')
    })
  })
})
