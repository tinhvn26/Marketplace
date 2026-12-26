import { CatalogNotFoundError } from '../../domain/errors/catalog.errors.js';
import type { CatalogAccessReader } from '../ports/catalog-access.reader.js';
import type { CatalogMutationContext } from '../ports/catalog-actor.js';

/** Checked inside the writing transaction: the account or shop may have changed since the guard ran. */
export async function requireCatalogWrite(
  access: CatalogAccessReader,
  context: CatalogMutationContext,
  shopId?: string | null,
): Promise<void> {
  const { actor } = context;
  if (!(await access.isActiveAccount(actor)))
    throw new CatalogNotFoundError('Tài khoản thực hiện không khả dụng');
  if (context.shopId !== undefined && context.shopId !== shopId)
    throw new CatalogNotFoundError('Không tìm thấy sản phẩm trong cửa hàng này');
  if (actor.role !== 'ADMIN' && !context.shopId)
    throw new CatalogNotFoundError('Cần chỉ định cửa hàng');
  if (!shopId) return;
  const shop = await access.findShopState(shopId);
  if (
    !shop?.sellable ||
    (actor.role !== 'ADMIN' && shop.ownerId !== actor.userId)
  )
    throw new CatalogNotFoundError('Cửa hàng không khả dụng');
}
