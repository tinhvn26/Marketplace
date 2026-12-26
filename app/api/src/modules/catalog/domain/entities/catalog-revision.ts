import {
  CatalogConflictError,
  CatalogVersionConflictError,
} from '../errors/catalog.errors.js';
import { Product } from './product.js';
import type { ProductSnapshot } from './product.js';

export interface CatalogRevision {
  id: string;
  productId: string;
  baseVersion: number;
  version: number;
  status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
  snapshot: ProductSnapshot;
  submittedBy: string | null;
  reviewedBy: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RevisionChange {
  live: ProductSnapshot;
  revisionVersion: number | undefined;
  id: string;
  now: Date;
}

export function draftRevision(
  current: CatalogRevision | null,
  snapshot: ProductSnapshot,
  change: RevisionChange,
): CatalogRevision {
  if (current?.status === 'PENDING')
    throw new CatalogConflictError(
      'Hãy rút yêu cầu duyệt đang chờ trước khi sửa',
    );
  assertRevisionVersion(current, change.revisionVersion);
  return advance(current, change, { snapshot });
}

export function submitRevision(
  current: CatalogRevision | null,
  submittedBy: string,
  change: RevisionChange,
): CatalogRevision {
  if (current?.status === 'PENDING')
    throw new CatalogConflictError('Sản phẩm đang chờ duyệt');
  assertRevisionVersion(current, change.revisionVersion);
  if (change.live.status === 'ARCHIVED')
    throw new CatalogConflictError('Không thể gửi duyệt sản phẩm đã lưu trữ');
  const proposal = Product.restore(current?.snapshot ?? change.live);
  if (proposal.toSnapshot().status === 'DRAFT') proposal.publish(change.now);
  return advance(current, change, {
    status: 'PENDING',
    snapshot: proposal.toSnapshot(),
    submittedBy,
  });
}

export function withdrawRevision(
  current: CatalogRevision | null,
  change: Omit<RevisionChange, 'id'>,
): CatalogRevision {
  assertRevisionVersion(current, change.revisionVersion);
  if (current?.status !== 'PENDING')
    throw new CatalogConflictError('Chỉ có thể rút yêu cầu duyệt đang chờ');
  const proposal = Product.restore(current.snapshot);
  if (
    change.live.status === 'DRAFT' &&
    proposal.toSnapshot().status === 'PUBLISHED'
  )
    proposal.unpublish(change.now);
  return {
    ...current,
    status: 'DRAFT',
    version: current.version + 1,
    snapshot: proposal.toSnapshot(),
    note: 'WITHDRAWN',
    updatedAt: change.now,
  };
}

export function decideRevision(
  current: CatalogRevision | null,
  version: number,
  decision: {
    approve: boolean;
    note: string | undefined;
    reviewerId: string;
    now: Date;
  },
): CatalogRevision {
  if (current?.status !== 'PENDING' || current.version !== version)
    throw new CatalogVersionConflictError(
      'Yêu cầu duyệt đã thay đổi hoặc đã được xử lý',
    );
  return {
    ...current,
    status: decision.approve ? 'APPROVED' : 'REJECTED',
    version: current.version + 1,
    reviewedBy: decision.reviewerId,
    note: decision.note?.trim() || null,
    updatedAt: decision.now,
  };
}

function assertRevisionVersion(
  current: CatalogRevision | null,
  version: number | undefined,
): void {
  if (current?.version !== version)
    throw new CatalogVersionConflictError(
      'Bản chỉnh sửa đã thay đổi; hãy tải lại trước khi sửa',
    );
}

function advance(
  current: CatalogRevision | null,
  { live, id, now }: RevisionChange,
  changes: Partial<CatalogRevision> & { snapshot: ProductSnapshot },
): CatalogRevision {
  if (current)
    return {
      ...current,
      ...changes,
      version: current.version + 1,
      updatedAt: now,
    };
  return {
    id,
    productId: live.id,
    baseVersion: live.version,
    version: 0,
    status: 'DRAFT',
    submittedBy: null,
    reviewedBy: null,
    note: null,
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
}
