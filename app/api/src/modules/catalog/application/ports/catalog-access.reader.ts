import type { CatalogActor } from './catalog-actor.js';

export interface CatalogAccessReader {
  isActiveAccount(actor: CatalogActor): Promise<boolean>;
  findShopState(shopId: string): Promise<{ ownerId: string; sellable: boolean } | null>;
}
