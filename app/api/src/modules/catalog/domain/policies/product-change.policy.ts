import type { ProductSnapshot } from '../entities/product.js';
import { CatalogConflictError } from '../errors/catalog.errors.js';

/** Orders and stock refer to variants, so a stored product keeps its shop, variants and SKUs. */
export function assertSameProduct(
  before: ProductSnapshot,
  next: ProductSnapshot,
): void {
  if ((next.shopId ?? null) !== (before.shopId ?? null))
    throw new CatalogConflictError('Không thể đổi cửa hàng của sản phẩm');
  const supplied = new Map(
    next.variants.map((variant) => [variant.id, variant]),
  );
  if (
    supplied.size !== next.variants.length ||
    before.variants.some((variant) => !supplied.has(variant.id))
  )
    throw new CatalogConflictError(
      'Hãy tắt biến thể thay vì bỏ mã định danh của chúng',
    );
  if (
    before.variants.some(
      (variant) => supplied.get(variant.id)!.sku !== variant.sku,
    )
  )
    throw new CatalogConflictError('Không thể đổi SKU của biến thể');
}

/** What a seller may save without an administrator: drafts, and taking a product off sale. */
export function assertSellerMaySave(
  before: ProductSnapshot,
  action: string,
  hasPendingRevision: boolean,
): void {
  if (hasPendingRevision)
    throw new CatalogConflictError(
      'Hãy rút yêu cầu duyệt đang chờ trước khi thay đổi sản phẩm này',
    );
  if (
    before.status === 'PUBLISHED' &&
    !['SELLER_ARCHIVE_PRODUCT', 'SELLER_UNPUBLISH_PRODUCT'].includes(action)
  )
    throw new CatalogConflictError('Chỉnh sửa sản phẩm đang bán cần được duyệt');
}
