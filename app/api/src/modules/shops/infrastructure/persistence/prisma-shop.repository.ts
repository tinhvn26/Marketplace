import { Injectable } from '@nestjs/common';
import { isWriteConflict } from '../../../../platform/database/write-conflict.js';
import type { Prisma } from '../../../../platform/database/generated/client.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import {
  activeAccountWhere,
  findActiveAccount,
  lockAccount,
} from '../../../identity/contracts/identity.persistence.js';
import type { ShopActor } from '../../contracts/shops.api.js';
import type {
  AdminShopQuery,
  ShopRepository,
  ShopStore,
  ShopWithOwnerState,
} from '../../application/ports/shop.repository.js';
import type { Shop } from '../../domain/entities/shop.js';
import type { ShopAccount } from '../../domain/policies/shop-access.policy.js';
import {
  ShopAccessDeniedError,
  ShopConflictError,
  ShopVersionConflictError,
} from '../../domain/errors/shop.errors.js';
import { findShopsWithOwnerState, toShop } from './shop.persistence.js';

type Database = Prisma.TransactionClient;

class PrismaShopStore implements ShopStore {
  constructor(private readonly db: Database) {}

  findActiveAccount(actor: ShopActor): Promise<ShopAccount | null> {
    return findActiveAccount(this.db, actor);
  }

  async findById(id: string): Promise<Shop | null> {
    const shop = await this.db.shop.findUnique({ where: { id } });
    return shop ? toShop(shop) : null;
  }

  async findWithOwnerState(id: string): Promise<ShopWithOwnerState | null> {
    return (await findShopsWithOwnerState(this.db, [id]))[0] ?? null;
  }

  findManyWithOwnerState(ids: readonly string[]): Promise<ShopWithOwnerState[]> {
    return findShopsWithOwnerState(this.db, ids);
  }

  async listByOwner(ownerId: string): Promise<Shop[]> {
    const shops = await this.db.shop.findMany({
      where: { ownerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return shops.map(toShop);
  }

  async insert(shop: Shop): Promise<Shop> {
    return toShop(await this.db.shop.create({ data: shop }));
  }

  save(shop: Shop, expectedVersion: number): Promise<Shop> {
    return this.compareAndSet(shop.id, expectedVersion, {
      name: shop.name,
      slug: shop.slug,
      updatedAt: shop.updatedAt,
    });
  }

  saveStatus(shop: Shop, expectedVersion: number): Promise<Shop> {
    return this.compareAndSet(shop.id, expectedVersion, {
      status: shop.status,
      updatedAt: shop.updatedAt,
    });
  }

  private async compareAndSet(
    id: string,
    expectedVersion: number,
    data: Prisma.ShopUpdateManyMutationInput,
  ): Promise<Shop> {
    const updated = await this.db.shop.updateMany({
      where: { id, version: expectedVersion },
      data: { ...data, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ShopVersionConflictError();
    return toShop(await this.db.shop.findUniqueOrThrow({ where: { id } }));
  }
}

@Injectable()
export class PrismaShopRepository extends PrismaShopStore implements ShopRepository {
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }

  async listForAdmin(query: AdminShopQuery) {
    const where: Prisma.ShopWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.q && {
        OR: [
          { name: { contains: query.q, mode: 'insensitive' } },
          { slug: { contains: query.q.toLowerCase() } },
        ],
      }),
    };
    const [shops, total] = await this.prisma.$transaction([
      this.prisma.shop.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.shop.count({ where }),
    ]);
    const ids = [...new Set(shops.map((shop) => shop.ownerId))];
    const [owners, active] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, fullName: true, emailNormalized: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: ids }, ...activeAccountWhere },
        select: { id: true },
      }),
    ]);
    const activeIds = new Set(active.map((owner) => owner.id));
    const byId = new Map(owners.map((owner) => [owner.id, owner]));
    return {
      items: shops.map((shop) => {
        const owner = byId.get(shop.ownerId);
        return {
          shop: toShop(shop),
          owner: owner
            ? {
                fullName: owner.fullName,
                email: owner.emailNormalized,
                active: activeIds.has(owner.id),
              }
            : null,
        };
      }),
      total,
    };
  }

  async transaction<T>(actorId: string, work: (store: ShopStore) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockAccount(tx, actorId);
        return work(new PrismaShopStore(tx));
      });
    } catch (error) {
      if (isWriteConflict(error))
        throw new ShopConflictError('Hệ thống cửa hàng đang bận; hãy thử lại');
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'P2002')
        throw new ShopConflictError('Slug cửa hàng đã được sử dụng');
      if (code === 'P2003')
        throw new ShopAccessDeniedError('Cần chủ cửa hàng đang hoạt động');
      throw error;
    }
  }
}
