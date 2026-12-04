import assert from 'node:assert/strict';
import test from 'node:test';
import type { DataStore } from '../../backend/repositories/interfaces.ts';
import { listProducts } from '../../backend/services/product.service.ts';

test('product list delegates to workspace-scoped persistence and applies filters', async () => {
  const products = [
    { id: 'p_a', workspaceId: 'ws_a', name: 'Oats', sku: 'OAT', category: 'Grocery', unit: 'bag', status: 'active' as const, createdAt: '' },
    { id: 'p_b', workspaceId: 'ws_b', name: 'Oats B', sku: 'OAT-B', category: 'Grocery', unit: 'bag', status: 'active' as const, createdAt: '' },
  ];
  const store = {
    products: {
      listByWorkspace: async (workspaceId: string) => products.filter((product) => product.workspaceId === workspaceId),
    },
  } as unknown as DataStore;
  const result = await listProducts(store, 'ws_a', { search: 'oat', status: 'active' });
  assert.deepEqual(result.map((product) => product.id), ['p_a']);
});
