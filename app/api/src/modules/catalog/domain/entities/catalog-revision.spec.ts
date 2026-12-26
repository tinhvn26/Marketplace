import { describe, expect, it } from 'vitest';
import {
  CatalogConflictError,
  CatalogVersionConflictError,
} from '../errors/catalog.errors.js';
import {
  decideRevision,
  draftRevision,
  submitRevision,
  withdrawRevision,
  type CatalogRevision,
} from './catalog-revision.js';
import { Product, type ProductSnapshot } from './product.js';

const created = new Date('2026-11-03T00:00:00.000Z');
const now = new Date('2026-11-04T00:00:00.000Z');

function product(status: ProductSnapshot['status'] = 'DRAFT') {
  const aggregate = Product.create({
    id: 'product',
    shopId: 'shop',
    categoryId: 'category',
    name: 'Áo thun',
    slug: 'ao-thun',
    now: created,
  });
  aggregate.addVariant(
    { id: 'variant', sku: 'AO-1', name: 'Đen', priceAmount: 1000 },
    created,
  );
  if (status === 'PUBLISHED') aggregate.publish(created);
  if (status === 'ARCHIVED') aggregate.archive(created);
  return { ...aggregate.toSnapshot(), version: 3 };
}
function revision(changes: Partial<CatalogRevision> = {}): CatalogRevision {
  return {
    id: 'revision',
    productId: 'product',
    baseVersion: 3,
    version: 2,
    status: 'DRAFT',
    snapshot: product(),
    submittedBy: null,
    reviewedBy: null,
    note: null,
    createdAt: created,
    updatedAt: created,
    ...changes,
  };
}
const change = (live = product(), revisionVersion: number | undefined = 2) => ({
  live,
  revisionVersion,
  id: 'new',
  now,
});

describe('Catalog revision rules', () => {
  it('starts a draft from the live product, then edits that same draft', () => {
    const edited = { ...product('PUBLISHED'), name: 'Áo mới' };
    const first = draftRevision(null, edited, {
      ...change(product('PUBLISHED')),
      revisionVersion: undefined,
    });
    expect(first).toEqual({
      id: 'new',
      productId: 'product',
      baseVersion: 3,
      version: 0,
      status: 'DRAFT',
      snapshot: edited,
      submittedBy: null,
      reviewedBy: null,
      note: null,
      createdAt: now,
      updatedAt: now,
    });
    expect(
      draftRevision(revision({ note: 'WITHDRAWN' }), edited, change()),
    ).toEqual({
      ...revision({ note: 'WITHDRAWN' }),
      version: 3,
      snapshot: edited,
      updatedAt: now,
    });
  });

  it('refuses to edit or submit a revision that is waiting for review', () => {
    const pending = revision({ status: 'PENDING' });
    expect(() => draftRevision(pending, product(), change())).toThrow(
      'Hãy rút yêu cầu duyệt đang chờ trước khi sửa',
    );
    expect(() => submitRevision(pending, 'seller', change())).toThrow(
      'Sản phẩm đang chờ duyệt',
    );
  });

  it.each([
    ['a stale version', revision(), 1],
    ['a missing version', revision(), undefined],
    ['a version without an open revision', null, 0],
  ] as const)('rejects %s', (_case, current, revisionVersion) => {
    const input = { ...change(), revisionVersion };
    expect(() => draftRevision(current, product(), input)).toThrow(
      CatalogVersionConflictError,
    );
    expect(() => submitRevision(current, 'seller', input)).toThrow(
      CatalogVersionConflictError,
    );
  });

  it('proposes publication when a draft product is submitted', () => {
    const submitted = submitRevision(null, 'seller', {
      ...change(),
      revisionVersion: undefined,
    });
    expect(submitted).toMatchObject({
      id: 'new',
      status: 'PENDING',
      version: 0,
      baseVersion: 3,
      submittedBy: 'seller',
      snapshot: { status: 'PUBLISHED', publishedAt: now },
    });
  });

  it('does not submit an archived product', () => {
    expect(() =>
      submitRevision(null, 'seller', {
        ...change(product('ARCHIVED')),
        revisionVersion: undefined,
      }),
    ).toThrow('Không thể gửi duyệt sản phẩm đã lưu trữ');
  });

  it('withdraws only a pending revision and takes back an unapproved publication', () => {
    const pending = revision({
      status: 'PENDING',
      snapshot: product('PUBLISHED'),
    });
    expect(withdrawRevision(pending, change())).toMatchObject({
      status: 'DRAFT',
      version: 3,
      note: 'WITHDRAWN',
      snapshot: { status: 'DRAFT', publishedAt: null },
    });
    // The live product is on sale, so its proposal keeps being one for a product on sale.
    expect(
      withdrawRevision(pending, change(product('PUBLISHED'))).snapshot.status,
    ).toBe('PUBLISHED');
    expect(() => withdrawRevision(revision(), change())).toThrow(
      CatalogConflictError,
    );
    expect(() => withdrawRevision(null, change())).toThrow(
      CatalogVersionConflictError,
    );
  });

  it('decides a pending revision once, at the version the administrator read', () => {
    const pending = revision({ status: 'PENDING', submittedBy: 'seller' });
    const decision = { approve: true, note: '  ', reviewerId: 'admin', now };
    const approved = decideRevision(pending, 2, decision);
    expect(approved).toEqual({
      ...pending,
      status: 'APPROVED',
      version: 3,
      reviewedBy: 'admin',
      note: null,
      updatedAt: now,
    });
    expect(
      decideRevision(pending, 2, {
        ...decision,
        approve: false,
        note: ' Ảnh mờ ',
      }),
    ).toMatchObject({ status: 'REJECTED', note: 'Ảnh mờ' });
    for (const [current, version] of [
      [approved, 3],
      [pending, 1],
      [null, 2],
    ] as const)
      expect(() => decideRevision(current, version, decision)).toThrow(
        'Yêu cầu duyệt đã thay đổi hoặc đã được xử lý',
      );
  });
});
