import { describe, expect, it } from 'vitest';
import { fakeCatalogStore } from '../../../../../test/support/fake-catalog-store.js';
import { Product } from '../../domain/entities/product.js';
import type { CatalogMutationContext } from '../ports/catalog-actor.js';
import { createProduct, saveProduct } from './product-writes.js';

const now = new Date('2026-12-26T00:00:00.000Z');
const admin: CatalogMutationContext = {
  actor: { userId: 'admin', role: 'ADMIN' },
  action: 'UPDATE_PRODUCT',
};
const seller: CatalogMutationContext = {
  actor: { userId: 'seller', role: 'CUSTOMER' },
  shopId: 'shop',
  action: 'SELLER_EDIT_PRODUCT',
};

function setup(published = false) {
  const aggregate = Product.create({
    id: 'product',
    shopId: 'shop',
    categoryId: 'category',
    name: 'Áo thun',
    slug: 'ao-thun',
    now,
  });
  aggregate.addVariant(
    {
      id: 'variant',
      sku: 'AO-M',
      name: 'M',
      priceAmount: 1000,
      attributes: { size: 'M' },
    },
    now,
  );
  if (published) aggregate.publish(now);
  const product = aggregate.toSnapshot();
  const category = {
    id: 'category',
    name: 'Áo',
    slug: 'ao',
    version: 0,
    createdAt: now,
  };
  return {
    product,
    category,
    store: fakeCatalogStore({ categories: [category], product }),
  };
}

describe('Product writes', () => {
  it('saves a draft for its seller, voids the open proposal and records the change', async () => {
    const { store, product } = setup();
    const next = { ...product, name: 'Áo mới' };
    const saved = await saveProduct(store, next, 0, seller);
    expect(saved).toMatchObject({ name: 'Áo mới', version: 1 });
    expect(store.voidOpenRevisions).toHaveBeenCalledExactlyOnceWith(
      'product',
      'PRODUCT_CHANGED',
    );
    expect(store.recordChange).toHaveBeenCalledExactlyOnceWith(
      seller,
      'PRODUCT',
      'product',
      product,
      saved,
      'shop',
    );
  });

  it('keeps a seller from changing a product that is on sale or waiting for review', async () => {
    const live = setup(true);
    await expect(
      saveProduct(live.store, live.product, 0, seller),
    ).rejects.toMatchObject({ code: 'CATALOG_CONFLICT' });
    const waiting = setup();
    waiting.store.hasPendingRevision.mockResolvedValue(true);
    await expect(
      saveProduct(waiting.store, waiting.product, 0, seller),
    ).rejects.toMatchObject({ code: 'CATALOG_CONFLICT' });
    expect(live.store.updateProduct).not.toHaveBeenCalled();
    expect(waiting.store.updateProduct).not.toHaveBeenCalled();
  });

  it('lets an administrator change both', async () => {
    const { store, product } = setup(true);
    store.hasPendingRevision.mockResolvedValue(true);
    await expect(saveProduct(store, product, 0, admin)).resolves.toMatchObject({
      version: 1,
    });
  });

  it('refuses a missing product, a stale version and a lost variant', async () => {
    const { store, product } = setup();
    await expect(saveProduct(store, product, 1, admin)).rejects.toMatchObject({
      code: 'CATALOG_VERSION_CONFLICT',
    });
    await expect(
      saveProduct(store, { ...product, variants: [] }, 0, admin),
    ).rejects.toMatchObject({ code: 'CATALOG_CONFLICT' });
    store.lockProduct.mockResolvedValue(null);
    await expect(saveProduct(store, product, 0, admin)).rejects.toMatchObject({
      code: 'CATALOG_NOT_FOUND',
    });
    expect(store.updateProduct).not.toHaveBeenCalled();
  });

  it('refuses variants the category does not allow, and a category that is gone', async () => {
    const { store, product, category } = setup();
    const strict = {
      ...category,
      attributeDefinitions: [{ key: 'size', values: ['L'], required: true }],
    };
    store.lockCategory.mockResolvedValue(strict);
    store.findCategory.mockResolvedValue(strict);
    await expect(createProduct(store, product, admin)).rejects.toMatchObject({
      code: 'INVALID_CATALOG_INPUT',
    });
    await expect(saveProduct(store, product, 0, admin)).rejects.toMatchObject({
      code: 'INVALID_CATALOG_INPUT',
    });
    store.lockCategory.mockResolvedValue(null);
    await expect(createProduct(store, product, admin)).rejects.toMatchObject({
      code: 'CATALOG_NOT_FOUND',
    });
    expect(store.insertProduct).not.toHaveBeenCalled();
    expect(store.updateProduct).not.toHaveBeenCalled();
  });

  it('refuses a seller whose shop is closed', async () => {
    const { store, product } = setup();
    store.access.findShopState.mockResolvedValue({
      ownerId: 'seller',
      sellable: false,
    });
    await expect(createProduct(store, product, seller)).rejects.toMatchObject({
      code: 'CATALOG_NOT_FOUND',
    });
    await expect(saveProduct(store, product, 0, seller)).rejects.toMatchObject({
      code: 'CATALOG_NOT_FOUND',
    });
    expect(store.insertProduct).not.toHaveBeenCalled();
    expect(store.updateProduct).not.toHaveBeenCalled();
  });
});
