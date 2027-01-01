export const SERVICES = [
  { name: 'web', team: 'shop', build: 41, needs: ['checkout', 'catalog'] },
  { name: 'checkout', team: 'shop', build: 18, needs: ['payments', 'stock'] },
  { name: 'catalog', team: 'shop', build: 77, needs: ['search', 'stock'] },
  { name: 'payments', team: 'money', build: 9, needs: ['ledger'] },
  { name: 'stock', team: 'supply', build: 30, needs: ['warehouse'] },
  { name: 'search', team: 'shop', build: 12, needs: [] },
  { name: 'ledger', team: 'money', build: 5, needs: [] },
  { name: 'warehouse', team: 'supply', build: 22, needs: [] },
]
