import type { Category } from '../../domain/entities/category.js';
import type { ProductSnapshot } from '../../domain/entities/product.js';
import {
  CatalogNotFoundError,
  CatalogVersionConflictError,
} from '../../domain/errors/catalog.errors.js';
import { validateVariantsForCategory } from '../../domain/policies/category-attributes.policy.js';
import {
  assertSameProduct,
  assertSellerMaySave,
} from '../../domain/policies/product-change.policy.js';
import type { CatalogMutationContext } from '../ports/catalog-actor.js';
import type { ProductStore } from '../ports/catalog-store.js';
import { requireCatalogWrite } from './catalog-access.js';

/** The rules every product write goes through, whether an administrator, a seller or a review makes it. */
export async function createProduct(
  store: ProductStore,
  product: ProductSnapshot,
  context: CatalogMutationContext,
): Promise<ProductSnapshot> {
  // Locked so that the category cannot be deleted or redefined meanwhile.
  const category = await store.lockCategory(product.categoryId);
  await requireCatalogWrite(store.access, context, product.shopId ?? null);
  assertFitsCategory(product, category);
  const created = await store.insertProduct(product);
  await store.recordChange(
    context,
    'PRODUCT',
    created.id,
    null,
    created,
    created.shopId,
  );
  return created;
}

export async function saveProduct(
  store: ProductStore,
  product: ProductSnapshot,
  expectedVersion: number,
  context: CatalogMutationContext,
): Promise<ProductSnapshot> {
  const before = await store.lockProduct(product.id);
  if (!before) throw new CatalogNotFoundError('Không tìm thấy sản phẩm');
  if (before.version !== expectedVersion)
    throw new CatalogVersionConflictError();
  await requireCatalogWrite(store.access, context, before.shopId);
  assertSameProduct(before, product);
  if (context.actor.role !== 'ADMIN')
    assertSellerMaySave(
      before,
      context.action,
      await store.hasPendingRevision(product.id),
    );
  assertFitsCategory(product, await store.findCategory(product.categoryId));
  const saved = await store.updateProduct(product, expectedVersion);
  // An open proposal was written against the version that was just replaced.
  await store.voidOpenRevisions(product.id, 'PRODUCT_CHANGED');
  await store.recordChange(
    context,
    'PRODUCT',
    product.id,
    before,
    saved,
    before.shopId,
  );
  return saved;
}

function assertFitsCategory(
  product: ProductSnapshot,
  category: Category | null,
): void {
  if (!category) throw new CatalogNotFoundError('Không tìm thấy danh mục');
  validateVariantsForCategory(category, product.variants);
}
