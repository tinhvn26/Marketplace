import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InventoryHttpModule } from '../src/modules/inventory/inventory.http.module.js';
import { OrdersModule } from '../src/modules/orders/orders.module.js';
import {
  createIdentityTestApp,
  TEST_PASSWORD,
  type IdentityTestApp,
} from './support/identity-app.js';

// PostgreSQL cannot store U+0000, so it must be refused before it reaches a query.
describe('NUL characters in requests', () => {
  let context: IdentityTestApp;
  let token: string;

  beforeAll(async () => {
    context = await createIdentityTestApp([OrdersModule, InventoryHttpModule]);
    await context.register('nul@example.com');
    token = (await context.login('nul@example.com')).accessToken;
  });
  afterAll(() => context?.close());

  it.each([
    '/catalog/products?q=a%00b',
    '/catalog/products/a%00b',
    '/reviews?productId=a%00b',
  ])('refuses GET %s', async (path) => {
    const response = await context.http().get(path).expect(400);
    expect(response.body.message).toEqual(['Dữ liệu không được chứa ký tự NUL']);
  });

  it('refuses them in a body, however deep, in values and in keys', async () => {
    const register = (fields: object) =>
      context
        .http()
        .post('/auth/register')
        .send({ email: 'x@example.com', fullName: 'X', password: TEST_PASSWORD, ...fields });
    await register({ fullName: 'a\0b' }).expect(400);
    const order = (extra: object) =>
      context
        .http()
        .post('/orders')
        .auth(token, { type: 'bearer' })
        .send({
          idempotencyKey: 'nul-key-1',
          lines: [{ variantId: 'v1', quantity: 1 }],
          shippingAddress: {
            recipientName: 'A',
            phoneNumber: '0901234567',
            addressLine: '1 Le Loi',
          },
          ...extra,
        });
    for (const extra of [
      { note: 'a\0b' },
      { lines: [{ variantId: 'v\0', quantity: 1 }] },
      { lines: [{ variantId: 'v1', quantity: 1, 'k\0': 1 }] },
    ])
      expect((await order(extra).expect(400)).body.message).toEqual([
        'Dữ liệu không được chứa ký tự NUL',
      ]);
  });

  it('leaves the text \\u0000 written out in letters alone', async () => {
    await context.http().get('/catalog/products?q=%5Cu0000').expect(200);
  });
});
