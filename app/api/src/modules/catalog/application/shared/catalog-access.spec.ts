import { describe, expect, it } from 'vitest';
import type { CatalogMutationContext } from '../ports/catalog-actor.js';
import { requireCatalogWrite } from './catalog-access.js';

const access = (
  active = true,
  shop: { ownerId: string; sellable: boolean } | null = {
    ownerId: 'seller',
    sellable: true,
  },
) => ({
  isActiveAccount: async () => active,
  findShopState: async () => shop,
});
const seller: CatalogMutationContext = {
  actor: { userId: 'seller', role: 'CUSTOMER' },
  shopId: 'shop',
  action: 'SELLER_EDIT_PRODUCT',
};
const admin: CatalogMutationContext = {
  actor: { userId: 'admin', role: 'ADMIN' },
  action: 'UPDATE_PRODUCT',
};

describe('Catalog write access', () => {
  it('lets the owner write to a shop that is open, and an administrator write anywhere', async () => {
    await expect(
      requireCatalogWrite(access(), seller, 'shop'),
    ).resolves.toBeUndefined();
    await expect(
      requireCatalogWrite(access(), admin, 'shop'),
    ).resolves.toBeUndefined();
    await expect(
      requireCatalogWrite(access(), admin, null),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['a locked account', access(false), seller, 'shop'],
    ['a product of another shop', access(), seller, 'other'],
    ['a seller without a shop', access(), { ...seller, shopId: undefined }, 'shop'],
    ['a missing shop', access(true, null), seller, 'shop'],
    ['a closed shop', access(true, { ownerId: 'seller', sellable: false }), admin, 'shop'],
    ['a shop with a new owner', access(true, { ownerId: 'new', sellable: true }), seller, 'shop'],
  ] as const)('hides the catalog from %s', async (_case, facts, context, shopId) => {
    await expect(
      requireCatalogWrite(facts, context, shopId),
    ).rejects.toMatchObject({ code: 'CATALOG_NOT_FOUND' });
  });
});
