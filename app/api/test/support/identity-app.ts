import 'reflect-metadata';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { IdentityModule } from '../../src/modules/identity/identity.module.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { globalPipes } from '../../src/platform/http/global-pipes.js';
import { createTestDatabase } from './database.js';

export const TEST_PASSWORD = 'IdentityTestPassword123!';
export const TEST_ACCESS_SECRET =
  'identity-test-access-secret-at-least-32-bytes';

export async function createIdentityTestApp(imports: Type<unknown>[] = []) {
  const database = await createTestDatabase();
  vi.stubEnv('DATABASE_URL', database.url);
  vi.stubEnv('JWT_ACCESS_SECRET', TEST_ACCESS_SECRET);
  vi.stubEnv(
    'JWT_REFRESH_SECRET',
    'identity-test-refresh-secret-at-least-32-bytes',
  );
  vi.stubEnv('IDENTITY_MAIL_TRANSPORT', 'outbox');
  vi.stubEnv('IDENTITY_PUBLIC_APP_URL', '');
  vi.stubEnv('NODE_ENV', 'test');

  const module = await Test.createTestingModule({
    imports: [IdentityModule, ...imports],
  }).compile();
  const app = module.createNestApplication();
  app.useGlobalPipes(...globalPipes());
  await app.init();
  const prisma = app.get(PrismaService);
  const http = () => request(app.getHttpServer());

  return {
    app,
    prisma,
    database,
    http,
    async register(email: string, fullName = 'Identity User') {
      const response = await http()
        .post('/auth/register')
        .send({ email, fullName, password: TEST_PASSWORD })
        .expect(201);
      return response.body as {
        id: string;
        email: string;
        role: string;
        phoneNumber: string | null;
        avatarUrl: string | null;
        emailVerifiedAt: string | null;
        isEmailVerified: boolean;
      };
    },
    async login(email: string, password = TEST_PASSWORD) {
      const response = await http()
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      return response.body as {
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
      };
    },
    async reset() {
      await prisma.cartItem.deleteMany();
      await prisma.orderReview.deleteMany();
      await prisma.orderLine.deleteMany();
      await prisma.order.deleteMany();
      await prisma.orderCheckout.deleteMany();
      await prisma.inventoryReservation.deleteMany();
      await prisma.inventoryMovement.deleteMany();
      await prisma.inventoryStock.deleteMany();
      await prisma.inventoryWarehouse.deleteMany();
      await prisma.mediaUsage.deleteMany();
      await prisma.catalogReview.deleteMany();
      await prisma.catalogAudit.deleteMany();
      await prisma.catalogVariant.deleteMany();
      await prisma.catalogProduct.deleteMany();
      await prisma.catalogBrand.deleteMany();
      await prisma.catalogCategory.updateMany({ data: { parentId: null } });
      await prisma.catalogCategory.deleteMany();
      await prisma.mediaAsset.deleteMany();
      await prisma.shop.deleteMany();
      await prisma.identityMail.deleteMany();
      await prisma.accountAction.deleteMany();
      await prisma.authSession.deleteMany();
      await prisma.user.deleteMany();
      await prisma.rateLimitBucket.deleteMany();
    },
    async close() {
      await app.close();
      vi.unstubAllEnvs();
      await database.drop();
    },
  };
}

export type IdentityTestApp = Awaited<ReturnType<typeof createIdentityTestApp>>;
