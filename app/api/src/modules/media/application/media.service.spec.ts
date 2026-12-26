import { describe, expect, it, vi } from 'vitest';
import type { MediaActor } from '../contracts/media.api.js';
import type { MediaAsset } from '../domain/entities/media-asset.js';
import {
  MediaForbiddenError,
  MediaInUseError,
} from '../domain/errors/media.errors.js';
import {
  ShopNotFoundError,
  ShopUnavailableError,
} from '../../shops/contracts/shops.api.js';
import type {
  MediaImageProcessor,
  MediaRepository,
  MediaShopAccess,
  MediaStorage,
  MediaTransaction,
} from './ports/media.ports.js';
import { MediaService } from './media.service.js';

const id = '44444444-4444-4444-8444-444444444444';
const userId = '11111111-1111-4111-8111-111111111111';
const shopId = '33333333-3333-4333-8333-333333333333';
const actor: MediaActor = { userId, role: 'CUSTOMER' };
const row = (scope: string | null = shopId): MediaAsset => ({
  id,
  shopId: scope,
  ownerId: userId,
  status: 'READY',
  storageKey: `${id}.png`,
  mimeType: 'image/png',
  byteSize: 3,
  width: 2,
  height: 2,
  createdAt: new Date(),
});

function fixture() {
  const insert = vi.fn<MediaTransaction['insert']>().mockResolvedValue(row());
  const findById = vi
    .fn<MediaRepository['findById']>()
    .mockResolvedValue(row());
  const findByIds = vi
    .fn<MediaRepository['findByIds']>()
    .mockResolvedValue([row()]);
  const markDeleted = vi
    .fn<MediaTransaction['markDeleted']>()
    .mockResolvedValue(true);
  const isActiveAccount = vi
    .fn<MediaTransaction['access']['isActiveAccount']>()
    .mockResolvedValue(true);
  const findShopState = vi
    .fn<MediaTransaction['access']['findShopState']>()
    .mockResolvedValue({ ownerId: userId, sellable: true });
  const lockAccount = vi
    .fn<MediaTransaction['lockAccount']>()
    .mockResolvedValue();
  const tx: MediaTransaction = {
    access: { isActiveAccount, findShopState },
    lockAccount,
    findById,
    insert,
    markDeleted,
  };
  const write = vi.fn<MediaStorage['write']>().mockResolvedValue();
  const remove = vi.fn<MediaStorage['remove']>().mockResolvedValue();
  const storage: MediaStorage = { write, read: vi.fn(), remove };
  const process = vi.fn<MediaImageProcessor['process']>().mockResolvedValue({
    original: new Uint8Array([1, 2, 3]),
    thumbnail: new Uint8Array([4]),
    extension: 'png',
    mimeType: 'image/png',
    width: 2,
    height: 2,
  });
  const images: MediaImageProcessor = { process };
  const requireManageable = vi
    .fn<MediaShopAccess['requireManageable']>()
    .mockResolvedValue(undefined);
  const shops: MediaShopAccess = { requireManageable };
  const service = new MediaService(
    { findById, findByIds, run: (work) => work(tx) },
    storage,
    images,
    shops,
    { nextId: () => id, now: () => new Date() },
    'https://assets.example.test',
  );
  return {
    service,
    insert,
    findById,
    findByIds,
    markDeleted,
    isActiveAccount,
    findShopState,
    lockAccount,
    storage,
    images,
    shops,
    write,
    remove,
    process,
    requireManageable,
  };
}

describe('MediaService ownership and persistence boundaries', () => {
  it('resolves only ready assets belonging to exactly the target shop', async () => {
    const test = fixture();
    await expect(
      test.service.resolveForShop(shopId, actor, [id]),
    ).resolves.toEqual([
      {
        id,
        url: `https://assets.example.test/media/assets/${id}/original`,
        thumbnailUrl: `https://assets.example.test/media/assets/${id}/thumbnail`,
      },
    ]);
    expect(test.requireManageable).toHaveBeenCalledWith(shopId, actor);
    test.findByIds.mockResolvedValue([
      row('55555555-5555-4555-8555-555555555555'),
    ]);
    await expect(
      test.service.resolveForShop(shopId, actor, [id]),
    ).rejects.toBeInstanceOf(MediaForbiddenError);
  });

  it('does not reuse platform assets in a shop even for an administrator', async () => {
    const test = fixture();
    test.findByIds.mockResolvedValue([row(null)]);
    const admin: MediaActor = { userId, role: 'ADMIN' };
    await expect(
      test.service.resolveForShop(shopId, admin, [id]),
    ).rejects.toBeInstanceOf(MediaForbiddenError);
    await expect(
      test.service.resolveForShop(null, admin, [id]),
    ).resolves.toHaveLength(1);
  });

  it('rejects unauthorized platform uploads before decoding or writing a file', async () => {
    const test = fixture();
    await expect(
      test.service.upload(null, actor, new Uint8Array([1])),
    ).rejects.toBeInstanceOf(MediaForbiddenError);
    expect(test.process).not.toHaveBeenCalled();
    expect(test.write).not.toHaveBeenCalled();
    expect(test.insert).not.toHaveBeenCalled();
  });

  it('stores the asset for its uploader', async () => {
    const test = fixture();
    await test.service.upload(shopId, actor, new Uint8Array([1]));
    expect(test.lockAccount).toHaveBeenCalledWith(userId);
    expect(test.insert).toHaveBeenCalledWith(
      expect.objectContaining({ id, shopId, ownerId: userId }),
    );
    expect(test.remove).not.toHaveBeenCalled();
  });

  it('removes written files if saving the asset fails', async () => {
    const test = fixture();
    test.insert.mockRejectedValue(new Error('storage failed'));
    await expect(
      test.service.upload(shopId, actor, new Uint8Array([1])),
    ).rejects.toThrow('storage failed');
    expect(test.remove).toHaveBeenCalledWith(`${id}.png`);
  });

  it.each([
    ['the account was locked', { active: false }, MediaForbiddenError],
    ['the shop has a new owner', { ownerId: 'other' }, MediaForbiddenError],
    ['the shop was closed', { sellable: false }, ShopUnavailableError],
    ['the shop is gone', { gone: true }, ShopNotFoundError],
  ] as const)(
    'neither stores nor deletes media when %s after the first check',
    async (_case, change, error) => {
      const test = fixture();
      const facts = { active: true, ownerId: userId, sellable: true, gone: false, ...change };
      test.isActiveAccount.mockResolvedValue(facts.active);
      test.findShopState.mockResolvedValue(
        facts.gone ? null : { ownerId: facts.ownerId, sellable: facts.sellable },
      );
      await expect(
        test.service.upload(shopId, actor, new Uint8Array([1])),
      ).rejects.toBeInstanceOf(error);
      expect(test.insert).not.toHaveBeenCalled();
      expect(test.remove).toHaveBeenCalledTimes(1);
      await expect(test.service.delete(id, actor)).rejects.toBeInstanceOf(
        error,
      );
      expect(test.markDeleted).not.toHaveBeenCalled();
      expect(test.remove).toHaveBeenCalledTimes(1);
    },
  );

  it('retains the files when a reference prevents deletion', async () => {
    const test = fixture();
    test.markDeleted.mockResolvedValue(false);
    await expect(test.service.delete(id, actor)).rejects.toBeInstanceOf(
      MediaInUseError,
    );
    expect(test.markDeleted).toHaveBeenCalledWith(id);
    expect(test.remove).not.toHaveBeenCalled();
  });
});
