import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { Prisma } from '../../../../platform/database/generated/client.js';
import type {
  ProductSnapshot,
  ProductVariant,
} from '../../domain/entities/product.js';
import {
  CatalogConflictError,
  CatalogVersionConflictError,
} from '../../domain/errors/catalog.errors.js';
import { normalizeCatalogSearch } from '../../domain/policies/catalog-search.policy.js';
import type {
  AdminProductListQuery,
  ProductListQuery,
  ProductPage,
  ProductSummary,
  ProductSummaryPage,
  CatalogBrowseQuery,
  CatalogBrowsePage,
} from '../../application/ports/catalog.repository.js';
import {
  decodeCatalogCursor,
  encodeCatalogCursor,
  normalizeCatalogBrowseQuery,
} from '../../application/query/catalog-cursor.js';
import { normalizeProductQuery } from '../../application/shared/catalog-query.policy.js';
import {
  catalogJson,
  syncCatalogMedia,
} from '../integrations/catalog-integrity.js';
import {
  sellableShopIdsSql,
  sellableShopWhere,
} from '../../../shops/contracts/shops.persistence.js';
import { releaseMediaUsages } from '../../../media/contracts/media.persistence.js';
import {
  persistedImages,
  toProductSnapshot,
} from './catalog-persistence.shared.js';

type SummaryRow = {
  id: string;
  categoryId: string;
  shopId: string | null;
  brandId: string | null;
  name: string;
  slug: string;
  coverImage: unknown;
  minPriceAmount: number | null;
  createdAt: Date | number | string;
  updatedAt: Date | number | string;
  publishedAt: Date | number | string | null;
};

const variantOrder = [
  { position: 'asc' },
  { id: 'asc' },
] satisfies Prisma.CatalogVariantOrderByWithRelationInput[];

@Injectable()
export class PrismaProductRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findProductById(id: string): Promise<ProductSnapshot | null> {
    const row = await this.prisma.catalogProduct.findUnique({
      where: { id },
      include: { variants: { orderBy: variantOrder } },
    });
    return row ? toProductSnapshot(row) : null;
  }
  async findPublishedProductBySlug(
    slug: string,
  ): Promise<ProductSnapshot | null> {
    const row = await this.prisma.catalogProduct.findUnique({
      where: {
        slug,
        status: 'PUBLISHED',
        OR: [{ shopId: null }, { shop: sellableShopWhere }],
      },
      include: {
        variants: { where: { isActive: true }, orderBy: variantOrder },
      },
    });
    return row ? toProductSnapshot(row) : null;
  }
  async listPublishedProducts(
    input: ProductListQuery,
  ): Promise<ProductSummaryPage> {
    const query = normalizeProductQuery(input);
    const where = this.publicWhere(query);
    const [rows, totals] = await this.prisma.$transaction([
      this.prisma.$queryRaw<SummaryRow[]>(
        Prisma.sql`${this.summarySelect()} WHERE ${where} ORDER BY ${this.publicOrder(query)} LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`,
      ),
      this.prisma.$queryRaw<Array<{ total: bigint }>>(
        Prisma.sql`SELECT COUNT(*) AS "total" FROM "CatalogProduct" p WHERE ${where}`,
      ),
    ]);
    return {
      items: rows.map((row) => this.summary(row)),
      total: Number(totals[0].total),
    };
  }
  async browsePublishedProducts(
    input: CatalogBrowseQuery,
  ): Promise<CatalogBrowsePage> {
    const query = normalizeCatalogBrowseQuery(input);
    const where = [this.publicWhere({ ...query, page: 1 })];
    if (query.cursor) {
      const cursor = decodeCatalogCursor(query.cursor, query);
      where.push(
        Prisma.sql`(p."createdAt" < ${cursor.createdAt} OR (p."createdAt" = ${cursor.createdAt} AND p."id" < ${cursor.id}))`,
      );
    }
    const rows = await this.prisma.$queryRaw<SummaryRow[]>(
      Prisma.sql`${this.summarySelect()} WHERE ${Prisma.join(where, ' AND ')} ORDER BY p."createdAt" DESC, p."id" DESC LIMIT ${query.limit + 1}`,
    );
    const hasNext = rows.length > query.limit;
    const items = rows.slice(0, query.limit).map((row) => this.summary(row));
    const last = items.at(-1);
    return {
      items,
      hasNext,
      nextCursor: hasNext && last ? encodeCatalogCursor(last, query) : null,
    };
  }
  private summarySelect(): Prisma.Sql {
    return Prisma.sql`SELECT p."id", p."categoryId", p."shopId", p."brandId", p."name", p."slug", p."images"->0 AS "coverImage", p."minPriceAmount", p."createdAt", p."updatedAt", p."publishedAt" FROM "CatalogProduct" p`;
  }
  private publicOrder(query: ProductListQuery): Prisma.Sql {
    if (query.sort === 'price-asc')
      return Prisma.sql`p."minPriceAmount" ASC NULLS LAST, p."createdAt" DESC, p."id" DESC`;
    if (query.sort === 'price-desc')
      return Prisma.sql`p."minPriceAmount" DESC NULLS LAST, p."createdAt" DESC, p."id" DESC`;
    if (query.sort === 'name-asc') return Prisma.sql`p."name" ASC, p."id" DESC`;
    return Prisma.sql`p."createdAt" DESC, p."id" DESC`;
  }
  private publicWhere(query: ProductListQuery): Prisma.Sql {
    const clauses = [
      Prisma.sql`p."status" = 'PUBLISHED'`,
      Prisma.sql`(p."shopId" IS NULL OR p."shopId" IN (${sellableShopIdsSql()}))`,
    ];
    if (query.categoryId)
      clauses.push(Prisma.sql`p."categoryId" = ${query.categoryId}`);
    if (query.brandId) clauses.push(Prisma.sql`p."brandId" = ${query.brandId}`);
    if (query.shopId) clauses.push(Prisma.sql`p."shopId" = ${query.shopId}`);
    if (query.minPrice !== undefined)
      clauses.push(Prisma.sql`p."minPriceAmount" >= ${query.minPrice}`);
    if (query.maxPrice !== undefined)
      clauses.push(Prisma.sql`p."minPriceAmount" <= ${query.maxPrice}`);
    if (query.q) {
      const literal = normalizeCatalogSearch(query.q).replace(
        /[\\%_]/g,
        (char) => '\\' + char,
      );
      clauses.push(
        Prisma.sql`(' ' || replace(p."searchText", '-', ' ')) LIKE ${'% ' + literal + '%'} ESCAPE '\\'`,
      );
    }
    const attributes = Object.entries(query.attributes ?? {});
    if (attributes.length) {
      const tests = attributes.map(
        ([key, value]) => Prisma.sql`v."attributes"->>${key} = ${value}`,
      );
      clauses.push(
        Prisma.sql`EXISTS (SELECT 1 FROM "CatalogVariant" v WHERE v."productId" = p."id" AND v."isActive" = true AND ${Prisma.join(tests, ' AND ')})`,
      );
    }
    return Prisma.join(clauses, ' AND ');
  }
  private summary(row: SummaryRow): ProductSummary {
    const raw =
      typeof row.coverImage === 'string'
        ? (JSON.parse(row.coverImage) as Prisma.JsonValue)
        : row.coverImage;
    return {
      id: row.id,
      categoryId: row.categoryId,
      shopId: row.shopId,
      brandId: row.brandId,
      name: row.name,
      slug: row.slug,
      coverImage:
        raw == null ? null : persistedImages([raw] as Prisma.JsonValue)[0],
      priceFromAmount: row.minPriceAmount,
      currency: 'VND',
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
      publishedAt: row.publishedAt === null ? null : new Date(row.publishedAt),
    };
  }

  async listAdminProducts(input: AdminProductListQuery): Promise<ProductPage> {
    const query = normalizeProductQuery(input);
    const attributes = Object.entries(query.attributes ?? {});
    const where: Prisma.CatalogProductWhereInput = {
      categoryId: query.categoryId,
      brandId: query.brandId,
      shopId: query.shopId,
      status: query.status,
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? { minPriceAmount: { gte: query.minPrice, lte: query.maxPrice } }
        : {}),
      ...(query.q
        ? { OR: wordStartFilters(normalizeCatalogSearch(query.q)) }
        : {}),
      ...(attributes.length
        ? {
            variants: {
              some: {
                isActive: true,
                AND: attributes.map(([key, value]) => ({
                  attributes: {
                    path: [key],
                    equals: value,
                  },
                })),
              },
            },
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.catalogProduct.findMany({
        where,
        include: { variants: { orderBy: variantOrder } },
        orderBy: this.productOrder(query),
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.catalogProduct.count({ where }),
    ]);
    return { items: rows.map((row) => toProductSnapshot(row)), total };
  }
  store(tx: Prisma.TransactionClient) {
    return {
      lockProduct: async (id: string): Promise<ProductSnapshot | null> => {
        await tx.$executeRaw`UPDATE "CatalogProduct" SET "version" = "version" WHERE "id" = ${id}`;
        const row = await tx.catalogProduct.findUnique({
          where: { id },
          include: { variants: { orderBy: variantOrder } },
        });
        return row && toProductSnapshot(row);
      },
      hasPendingRevision: async (productId: string): Promise<boolean> =>
        (await tx.catalogReview.count({
          where: { productId, status: 'PENDING' },
        })) > 0,
      insertProduct: (product: ProductSnapshot) =>
        this.insertProduct(tx, product),
      updateProduct: (product: ProductSnapshot, expectedVersion: number) =>
        this.updateProduct(tx, product, expectedVersion),
      voidOpenRevisions: (productId: string, note: string) =>
        this.voidOpenRevisions(tx, productId, note),
    };
  }
  private async insertProduct(
    tx: Prisma.TransactionClient,
    product: ProductSnapshot,
  ): Promise<ProductSnapshot> {
    const { variants, images, ...details } = product;
    const row = await tx.catalogProduct.create({
      data: {
        ...details,
        shopId: product.shopId ?? null,
        brandId: product.brandId ?? null,
        searchText: this.searchText(product),
        images: catalogJson(images),
        minPriceAmount: this.startingPrice(variants),
        variants: {
          create: variants.map(
            ({ attributes, images: variantImages, ...variant }, position) => ({
              ...variant,
              position,
              attributes: catalogJson(attributes),
              images: catalogJson(variantImages ?? []),
            }),
          ),
        },
      },
      include: { variants: { orderBy: variantOrder } },
    });
    await syncCatalogMedia(tx, product);
    return toProductSnapshot(row);
  }
  private async updateProduct(
    tx: Prisma.TransactionClient,
    product: ProductSnapshot,
    expectedVersion: number,
  ): Promise<ProductSnapshot> {
    const changed = await tx.catalogProduct.updateMany({
      where: { id: product.id, version: expectedVersion },
      data: {
        categoryId: product.categoryId,
        brandId: product.brandId ?? null,
        name: product.name,
        slug: product.slug,
        description: product.description,
        images: catalogJson(product.images),
        searchText: this.searchText(product),
        minPriceAmount: this.startingPrice(product.variants),
        status: product.status,
        publishedAt: product.publishedAt,
        updatedAt: product.updatedAt,
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1) throw new CatalogVersionConflictError();
    await this.saveVariants(tx, product);
    await syncCatalogMedia(tx, product);
    return toProductSnapshot(
      await tx.catalogProduct.findUniqueOrThrow({
        where: { id: product.id },
        include: { variants: { orderBy: variantOrder } },
      }),
    );
  }
  private async saveVariants(
    tx: Prisma.TransactionClient,
    product: ProductSnapshot,
  ): Promise<void> {
    const rows = await tx.catalogVariant.findMany({
      where: { productId: product.id },
    });
    const existing = new Map(rows.map((variant) => [variant.id, variant]));
    const added = product.variants.filter(
      (variant) => !existing.has(variant.id),
    );
    if (
      added.length &&
      (await tx.catalogVariant.count({
        where: { id: { in: added.map((variant) => variant.id) } },
      }))
    )
      throw new CatalogConflictError('Biến thể thuộc sản phẩm khác');
    for (const [position, variant] of product.variants.entries()) {
      const previous = existing.get(variant.id);
      const next = {
        sku: variant.sku,
        name: variant.name,
        priceAmount: variant.priceAmount,
        currency: variant.currency,
        isActive: variant.isActive,
        attributes: catalogJson(variant.attributes),
        images: catalogJson(variant.images ?? []),
        position,
      };
      if (!previous)
        await tx.catalogVariant.create({
          data: { id: variant.id, productId: product.id, ...next },
        });
      else if (
        previous.name !== next.name ||
        previous.priceAmount !== next.priceAmount ||
        previous.isActive !== next.isActive ||
        previous.position !== next.position ||
        JSON.stringify(previous.attributes) !==
          JSON.stringify(next.attributes) ||
        JSON.stringify(previous.images) !== JSON.stringify(next.images)
      )
        await tx.catalogVariant.update({
          where: { id: variant.id, productId: product.id },
          data: next,
        });
    }
  }
  private async voidOpenRevisions(
    tx: Prisma.TransactionClient,
    productId: string,
    note: string,
  ): Promise<void> {
    const open = { in: ['DRAFT', 'PENDING'] };
    const revisions = await tx.catalogReview.findMany({
      where: { productId, status: open },
      select: { id: true },
    });
    if (!revisions.length) return;
    const ids = revisions.map((revision) => revision.id);
    await tx.catalogReview.updateMany({
      where: { id: { in: ids }, status: open },
      data: { status: 'REJECTED', note, version: { increment: 1 } },
    });
    await releaseMediaUsages(tx, 'CATALOG_REVIEW', ids);
  }
  private searchText(product: ProductSnapshot): string {
    return normalizeCatalogSearch(
      [product.name, product.slug, product.description].join(' '),
    );
  }
  private startingPrice(variants: ProductVariant[]): number | null {
    const prices = variants
      .filter((variant) => variant.isActive)
      .map((variant) => variant.priceAmount);
    return prices.length ? Math.min(...prices) : null;
  }
  private productOrder(
    query: AdminProductListQuery,
  ): Prisma.CatalogProductOrderByWithRelationInput[] {
    if (query.sort === 'price-asc' || query.sort === 'price-desc')
      return [
        {
          minPriceAmount: {
            sort: query.sort === 'price-asc' ? 'asc' : 'desc',
            nulls: 'last',
          },
        },
        { createdAt: 'desc' },
        { id: 'desc' },
      ];
    if (query.sort === 'name-asc') return [{ name: 'asc' }, { id: 'desc' }];
    return [{ createdAt: 'desc' }, { id: 'desc' }];
  }
}

function wordStartFilters(term: string): Prisma.CatalogProductWhereInput[] {
  return [
    { searchText: { startsWith: term } },
    { searchText: { contains: ' ' + term } },
    { searchText: { contains: '-' + term } },
  ];
}
