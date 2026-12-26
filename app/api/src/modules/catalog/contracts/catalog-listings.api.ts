export const CATALOG_LISTINGS = Symbol('CATALOG_LISTINGS');

export interface VariantListing {
  variantId: string;
  productSlug: string;
  productName: string;
  variantName: string;
  imageUrl: string | null;
  shopId: string | null;
  shopName: string | null;
  unitPriceAmount: number;
  available: boolean;
}

export interface CatalogListings {
  findListings(variantIds: readonly string[]): Promise<VariantListing[]>;
}
