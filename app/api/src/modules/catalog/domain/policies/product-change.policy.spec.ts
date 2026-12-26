import { describe, expect, it } from 'vitest';
import { Product, type ProductSnapshot } from '../entities/product.js';
import { CatalogConflictError } from '../errors/catalog.errors.js';
import {
  assertSameProduct,
  assertSellerMaySave,
} from './product-change.policy.js';

const now = new Date('2026-11-03T00:00:00.000Z');
function stored(): ProductSnapshot {
  const aggregate = Product.create({
    id: 'product',
    shopId: 'shop',
    categoryId: 'category',
    name: 'Áo thun',
    slug: 'ao-thun',
    now,
  });
  for (const id of ['black', 'white'])
    aggregate.addVariant(
      { id, sku: id.toUpperCase(), name: id, priceAmount: 1000, attributes: { color: id } },
      now,
    );
  return aggregate.toSnapshot();
}

describe('Product change rules', () => {
  it('keeps the shop, every variant and every SKU of a stored product', () => {
    const before = stored();
    const [black, white] = before.variants;
    expect(() =>
      assertSameProduct(before, {
        ...before,
        name: 'Tên mới',
        variants: [white, black, { ...black, id: 'red', sku: 'RED' }],
      }),
    ).not.toThrow();
    for (const next of [
      { ...before, shopId: 'other' },
      { ...before, shopId: null },
      { ...before, variants: [black] },
      { ...before, variants: [black, white, white] },
      { ...before, variants: [black, { ...white, sku: 'OTHER' }] },
    ])
      expect(() => assertSameProduct(before, next)).toThrow(
        CatalogConflictError,
      );
  });

  it('sends a seller edit of a product on sale through review', () => {
    const live = { ...stored(), status: 'PUBLISHED' as const };
    expect(() =>
      assertSellerMaySave(live, 'SELLER_EDIT_PRODUCT', false),
    ).toThrow('Chỉnh sửa sản phẩm đang bán cần được duyệt');
    expect(() =>
      assertSellerMaySave(stored(), 'SELLER_EDIT_PRODUCT', false),
    ).not.toThrow();
  });

  it.each(['SELLER_ARCHIVE_PRODUCT', 'SELLER_UNPUBLISH_PRODUCT'])(
    'lets a seller take a product off sale with %s, unless a review is pending',
    (action) => {
      const live = { ...stored(), status: 'PUBLISHED' as const };
      expect(() => assertSellerMaySave(live, action, false)).not.toThrow();
      expect(() => assertSellerMaySave(live, action, true)).toThrow(
        'Hãy rút yêu cầu duyệt đang chờ',
      );
    },
  );
});
