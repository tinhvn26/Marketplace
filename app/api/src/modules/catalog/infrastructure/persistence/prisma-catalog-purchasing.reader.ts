import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../platform/database/generated/client.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { CatalogPurchasingReader } from '../../application/ports/catalog-purchasing.reader.js';
import type {
  CatalogListings,
  VariantListing,
} from '../../contracts/catalog-listings.api.js';
import type { CatalogVariants } from '../../contracts/catalog-variants.api.js';
import {
  findShopNames,
  sellableShopWhere,
} from '../../../shops/contracts/shops.persistence.js';
import { coverImageUrl } from '../../domain/value-objects/product-image.js';
import { persistedImages } from './catalog-persistence.shared.js';

const purchasable = {
  isActive: true,
  priceAmount: { gt: 0 },
  currency: 'VND',
  product: {
    status: 'PUBLISHED',
    OR: [{ shopId: null }, { shop: sellableShopWhere }],
  },
} satisfies Prisma.CatalogVariantWhereInput;

@Injectable()
export class PrismaCatalogPurchasingReader
  implements CatalogPurchasingReader, CatalogVariants, CatalogListings
{
  constructor(private readonly prisma: PrismaService) {}

  async findVariantShops(ids: readonly string[]) {
    const rows = await this.prisma.catalogVariant.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, product: { select: { shopId: true } } },
    });
    return rows.map((row) => ({
      variantId: row.id,
      shopId: row.product.shopId,
    }));
  }

  async findListings(ids: readonly string[]): Promise<VariantListing[]> {
    const id = { in: [...ids] };
    const [rows, sold] = await this.prisma.$transaction([
      this.prisma.catalogVariant.findMany({
        where: { id },
        select: {
          id: true,
          name: true,
          priceAmount: true,
          images: true,
          product: {
            select: { slug: true, name: true, shopId: true, images: true },
          },
        },
      }),
      this.prisma.catalogVariant.findMany({
        where: { id, ...purchasable },
        select: { id: true },
      }),
    ]);
    const available = new Set(sold.map((variant) => variant.id));
    const shopNames = await findShopNames(
      this.prisma,
      rows.flatMap(({ product }) => product.shopId ?? []),
    );
    return rows.map(({ product, ...variant }) => ({
      variantId: variant.id,
      productSlug: product.slug,
      productName: product.name,
      variantName: variant.name,
      imageUrl: coverImageUrl(
        persistedImages(variant.images),
        persistedImages(product.images),
      ),
      shopId: product.shopId,
      shopName: product.shopId && (shopNames.get(product.shopId) ?? null),
      unitPriceAmount: variant.priceAmount,
      available: available.has(variant.id),
    }));
  }

  async findPurchasableVariants(ids: readonly string[]) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.catalogVariant.findMany({
        where: { id: { in: [...ids] }, ...purchasable },
        select: {
          id: true,
          name: true,
          sku: true,
          priceAmount: true,
          images: true,
          product: {
            select: {
              id: true,
              name: true,
              shopId: true,
              version: true,
              images: true,
            },
          },
        },
      });
      return rows.map((row) => ({
        variantId: row.id,
        productId: row.product.id,
        shopId: row.product.shopId,
        productName: row.product.name,
        variantName: row.name,
        sku: row.sku,
        imageUrl: coverImageUrl(
          persistedImages(row.images),
          persistedImages(row.product.images),
        ),
        unitPriceAmount: row.priceAmount,
        currency: 'VND' as const,
        productVersion: row.product.version,
      }));
    });
  }
}
