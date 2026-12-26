import type { MediaActor } from '../../contracts/media.api.js';
import type { MediaAsset } from '../../domain/entities/media-asset.js';

export interface MediaAccessReader {
  isActiveAccount(actor: MediaActor): Promise<boolean>;
  findShopState(
    shopId: string,
  ): Promise<{ ownerId: string; sellable: boolean } | null>;
}

export interface MediaTransaction {
  access: MediaAccessReader;
  lockAccount(userId: string): Promise<void>;
  findById(id: string): Promise<MediaAsset | null>;
  insert(asset: MediaAsset): Promise<MediaAsset>;
  markDeleted(id: string): Promise<boolean>;
}

export interface MediaRepository {
  findById(id: string): Promise<MediaAsset | null>;
  findByIds(ids: readonly string[]): Promise<MediaAsset[]>;
  run<T>(work: (tx: MediaTransaction) => Promise<T>): Promise<T>;
}

export interface MediaStorage {
  write(key: string, original: Uint8Array, thumbnail: Uint8Array): Promise<void>;
  read(key: string, thumbnail: boolean): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

export interface ProcessedMediaImage {
  original: Uint8Array;
  thumbnail: Uint8Array;
  extension: 'png' | 'jpg' | 'webp';
  mimeType: string;
  width: number;
  height: number;
}

export interface MediaImageProcessor {
  process(bytes: Uint8Array): Promise<ProcessedMediaImage>;
}

export interface MediaShopAccess {
  requireManageable(shopId: string, actor: MediaActor): Promise<unknown>;
}

export interface MediaRuntime {
  nextId(): string;
  now(): Date;
}
