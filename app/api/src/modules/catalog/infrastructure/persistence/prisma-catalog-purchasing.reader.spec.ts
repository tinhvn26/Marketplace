import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '../../../../../test/support/database.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { PrismaCatalogPurchasingReader } from './prisma-catalog-purchasing.reader.js';

const image = (name: string) => ({
  url: `https://cdn.test/${name}.webp`,
  thumbnailUrl: `https://cdn.test/${name}-small.webp`,
  alt: '',
  position: 0,
});

describe('findListings', () => {
  let database: TestDatabase;
  let prisma: PrismaService;
  let reader: PrismaCatalogPurchasingReader;

  beforeAll(async () => {
    database = await createTestDatabase();
    vi.stubEnv('DATABASE_URL', database.url);
    prisma = new PrismaService();
    await prisma.$connect();
    reader = new PrismaCatalogPurchasingReader(prisma);
    await prisma.user.create({
      data: {
        id: 'owner',
        fullName: 'Owner',
        emailNormalized: 'owner@example.com',
        passwordHash: 'hash',
      },
    });
    await prisma.catalogCategory.create({
      data: { id: 'cat', name: 'Cat', slug: 'cat' },
    });
  });
  beforeEach(async () => {
    await prisma.catalogVariant.deleteMany();
    await prisma.catalogProduct.deleteMany();
    await prisma.shop.deleteMany();
    await prisma.shop.create({
      data: { id: 'shop', ownerId: 'owner', name: 'Shop An', slug: 'shop-an' },
    });
    for (const [id, shopId] of [
      ['shirt', 'shop'],
      ['mug', null],
    ] as const)
      await prisma.catalogProduct.create({
        data: {
          id,
          categoryId: 'cat',
          shopId,
          name: `Product ${id}`,
          slug: id,
          searchText: id,
          status: 'PUBLISHED',
          images: [image(id)],
          variants: {
            create: {
              id: `${id}-1`,
              sku: `${id}-1`,
              name: 'Red',
              priceAmount: 150,
              images: id === 'shirt' ? [image('red')] : [],
            },
          },
        },
      });
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    vi.unstubAllEnvs();
    await database?.drop();
  });

  it('describes what a buyer sees, with the shop when there is one', async () => {
    const [mug, shirt] = (await reader.findListings(['shirt-1', 'mug-1'])).sort(
      (a, b) => a.variantId.localeCompare(b.variantId),
    );
    expect(shirt).toEqual({
      variantId: 'shirt-1',
      productSlug: 'shirt',
      productName: 'Product shirt',
      variantName: 'Red',
      imageUrl: 'https://cdn.test/red-small.webp',
      shopId: 'shop',
      shopName: 'Shop An',
      unitPriceAmount: 150,
      available: true,
    });
    expect(mug).toMatchObject({
      imageUrl: 'https://cdn.test/mug-small.webp',
      shopId: null,
      shopName: null,
      available: true,
    });
  });

  it('still describes a variant that is no longer sold, and says so', async () => {
    const available = async () =>
      (await reader.findListings(['shirt-1'])).map((l) => l.available);
    const variant = (data: object) =>
      prisma.catalogVariant.update({ where: { id: 'shirt-1' }, data });
    const product = (status: string) =>
      prisma.catalogProduct.update({ where: { id: 'shirt' }, data: { status } });

    await variant({ isActive: false });
    expect(await available()).toEqual([false]);
    await variant({ isActive: true });
    await product('ARCHIVED');
    expect(await available()).toEqual([false]);
    await product('PUBLISHED');
    expect(await available()).toEqual([true]);
    await prisma.shop.update({
      where: { id: 'shop' },
      data: { status: 'SUSPENDED' },
    });
    expect(await available()).toEqual([false]);
  });

  it('leaves out ids it does not know', async () => {
    expect(await reader.findListings(['nope'])).toEqual([]);
    expect(await reader.findListings([])).toEqual([]);
  });
});
