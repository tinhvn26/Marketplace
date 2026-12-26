import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { Prisma } from '../../../../platform/database/generated/client.js';
import type {
  MediaRepository,
  MediaTransaction,
} from '../../application/ports/media.ports.js';
import type { MediaAsset } from '../../domain/entities/media-asset.js';
import {
  findActiveAccount,
  lockAccount,
} from '../../../identity/contracts/identity.persistence.js';
import { findShopState } from '../../../shops/contracts/shops.persistence.js';

@Injectable()
export class PrismaMediaRepository implements MediaRepository {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(work: (tx: MediaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) =>
      work({
        access: {
          isActiveAccount: async (actor) =>
            (await findActiveAccount(tx, actor)) !== null,
          findShopState: (shopId) => findShopState(tx, shopId),
        },
        lockAccount: (userId) => lockAccount(tx, userId),
        findById: (id) => findAsset(tx, id),
        insert: async (asset) =>
          toAsset(await tx.mediaAsset.create({ data: asset })),
        markDeleted: async (id) => {
          const { count } = await tx.mediaAsset.updateMany({
            where: { id, status: 'READY', usages: { none: {} } },
            data: { status: 'DELETED' },
          });
          return count === 1;
        },
      }),
    );
  }

  findById(id: string): Promise<MediaAsset | null> {
    return findAsset(this.prisma, id);
  }

  async findByIds(ids: readonly string[]): Promise<MediaAsset[]> {
    if (ids.length === 0) return [];
    return (
      await this.prisma.mediaAsset.findMany({ where: { id: { in: [...ids] } } })
    ).map(toAsset);
  }
}

async function findAsset(
  db: Prisma.TransactionClient,
  id: string,
): Promise<MediaAsset | null> {
  const asset = await db.mediaAsset.findUnique({ where: { id } });
  return asset && toAsset(asset);
}

function toAsset(
  asset: Omit<MediaAsset, 'status'> & { status: string },
): MediaAsset {
  if (asset.status !== 'READY' && asset.status !== 'DELETED')
    throw new Error('Unsupported persisted media status');
  return { ...asset, status: asset.status };
}
