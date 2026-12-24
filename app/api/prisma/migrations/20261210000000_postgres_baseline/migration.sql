-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "role" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "emailVerifiedAt" TIMESTAMP(3),
    "authVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "userId" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountAction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "emailNormalized" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdentityMail" (
    "id" TEXT NOT NULL,
    "actionId" TEXT,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "IdentityMail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" BIGINT NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "CatalogCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parentId" TEXT,
    "attributeDefinitions" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "CatalogCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogProduct" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "shopId" TEXT,
    "brandId" TEXT,
    "searchText" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "images" JSONB NOT NULL DEFAULT '[]',
    "minPriceAmount" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "CatalogProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogVariant" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceAmount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "images" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "CatalogVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shop" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL,
    "shopId" TEXT,
    "ownerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaUsage" (
    "assetId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CATALOG_PRODUCT',

    CONSTRAINT "MediaUsage_pkey" PRIMARY KEY ("assetId","kind","resourceId")
);

-- CreateTable
CREATE TABLE "CatalogBrand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogBrand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogReview" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "baseVersion" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "snapshot" JSONB NOT NULL,
    "submittedBy" TEXT,
    "reviewedBy" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogAudit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "shopId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryWarehouse" (
    "id" TEXT NOT NULL,
    "shopId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryWarehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryStock" (
    "id" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "onHand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryStock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "onHandDelta" INTEGER NOT NULL,
    "reservedDelta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "actorUserId" TEXT,
    "reservationId" TEXT,
    "transferId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryReservation" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryReservationLine" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "shippedAt" TIMESTAMP(3),

    CONSTRAINT "InventoryReservationLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderCheckout" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderCheckout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "checkoutId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "shopId" TEXT,
    "status" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "subtotalAmount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "recipientName" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "addressLine" TEXT NOT NULL,
    "note" TEXT,
    "cancelReason" TEXT,
    "cancelledBy" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "variantName" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "imageUrl" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPriceAmount" INTEGER NOT NULL,
    "lineTotalAmount" INTEGER NOT NULL,
    "productVersion" INTEGER NOT NULL,

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderReview" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_emailNormalized_key" ON "User"("emailNormalized");

-- CreateIndex
CREATE INDEX "User_deletedAt_idx" ON "User"("deletedAt");

-- CreateIndex
CREATE INDEX "User_role_status_deletedAt_idx" ON "User"("role", "status", "deletedAt");

-- CreateIndex
CREATE INDEX "AuthSession_userId_revokedAt_expiresAt_idx" ON "AuthSession"("userId", "revokedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AccountAction_tokenHash_key" ON "AccountAction"("tokenHash");

-- CreateIndex
CREATE INDEX "AccountAction_userId_purpose_createdAt_idx" ON "AccountAction"("userId", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "AccountAction_expiresAt_idx" ON "AccountAction"("expiresAt");

-- CreateIndex
CREATE INDEX "IdentityMail_sentAt_availableAt_idx" ON "IdentityMail"("sentAt", "availableAt");

-- CreateIndex
CREATE INDEX "IdentityMail_actionId_idx" ON "IdentityMail"("actionId");

-- CreateIndex
CREATE INDEX "RateLimitBucket_resetAt_idx" ON "RateLimitBucket"("resetAt");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogCategory_slug_key" ON "CatalogCategory"("slug");

-- CreateIndex
CREATE INDEX "CatalogCategory_parentId_idx" ON "CatalogCategory"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProduct_slug_key" ON "CatalogProduct"("slug");

-- CreateIndex
CREATE INDEX "CatalogProduct_status_createdAt_id_idx" ON "CatalogProduct"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "CatalogProduct_categoryId_status_idx" ON "CatalogProduct"("categoryId", "status");

-- CreateIndex
CREATE INDEX "CatalogProduct_status_minPriceAmount_createdAt_id_idx" ON "CatalogProduct"("status", "minPriceAmount", "createdAt", "id");

-- CreateIndex
CREATE INDEX "CatalogProduct_shopId_status_createdAt_id_idx" ON "CatalogProduct"("shopId", "status", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "CatalogProduct_category_status_createdAt_id_idx" ON "CatalogProduct"("categoryId", "status", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "CatalogProduct_brandId_status_idx" ON "CatalogProduct"("brandId", "status");

-- CreateIndex
CREATE INDEX "CatalogProduct_status_name_id_idx" ON "CatalogProduct"("status", "name", "id" DESC);

-- CreateIndex
CREATE INDEX "CatalogProduct_price_asc_idx" ON "CatalogProduct"("status", "minPriceAmount", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "CatalogProduct_brand_browse_idx" ON "CatalogProduct"("brandId", "status", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogVariant_sku_key" ON "CatalogVariant"("sku");

-- CreateIndex
CREATE INDEX "CatalogVariant_productId_isActive_idx" ON "CatalogVariant"("productId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Shop_slug_key" ON "Shop"("slug");

-- CreateIndex
CREATE INDEX "Shop_ownerId_status_idx" ON "Shop"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "MediaAsset_shopId_status_createdAt_idx" ON "MediaAsset"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "MediaUsage_kind_resourceId_idx" ON "MediaUsage"("kind", "resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogBrand_slug_key" ON "CatalogBrand"("slug");

-- CreateIndex
CREATE INDEX "CatalogReview_status_createdAt_id_idx" ON "CatalogReview"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "CatalogReview_productId_createdAt_idx" ON "CatalogReview"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "CatalogAudit_entityType_entityId_createdAt_id_idx" ON "CatalogAudit"("entityType", "entityId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "CatalogAudit_shopId_createdAt_id_idx" ON "CatalogAudit"("shopId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "InventoryWarehouse_shopId_isActive_idx" ON "InventoryWarehouse"("shopId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryWarehouse_shopId_code_key" ON "InventoryWarehouse"("shopId", "code");

-- CreateIndex
CREATE INDEX "InventoryStock_variantId_idx" ON "InventoryStock"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryStock_warehouseId_variantId_key" ON "InventoryStock"("warehouseId", "variantId");

-- CreateIndex
CREATE INDEX "InventoryMovement_stockId_createdAt_idx" ON "InventoryMovement"("stockId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryMovement_reservationId_idx" ON "InventoryMovement"("reservationId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryReservation_idempotencyKey_key" ON "InventoryReservation"("idempotencyKey");

-- CreateIndex
CREATE INDEX "InventoryReservation_status_expiresAt_idx" ON "InventoryReservation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "InventoryReservationLine_reservationId_idx" ON "InventoryReservationLine"("reservationId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderCheckout_buyerId_idempotencyKey_key" ON "OrderCheckout"("buyerId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Order_reservationId_key" ON "Order"("reservationId");

-- CreateIndex
CREATE INDEX "Order_buyerId_createdAt_idx" ON "Order"("buyerId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_shopId_status_createdAt_idx" ON "Order"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Order_checkoutId_idx" ON "Order"("checkoutId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderLine_orderId_variantId_key" ON "OrderLine"("orderId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderLine_orderId_position_key" ON "OrderLine"("orderId", "position");

-- CreateIndex
CREATE INDEX "OrderReview_productId_createdAt_idx" ON "OrderReview"("productId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderReview_orderId_variantId_key" ON "OrderReview"("orderId", "variantId");

-- AddForeignKey
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountAction" ADD CONSTRAINT "AccountAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdentityMail" ADD CONSTRAINT "IdentityMail_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "AccountAction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogCategory" ADD CONSTRAINT "CatalogCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CatalogCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "CatalogCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "CatalogBrand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogVariant" ADD CONSTRAINT "CatalogVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "CatalogProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaUsage" ADD CONSTRAINT "MediaUsage_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogReview" ADD CONSTRAINT "CatalogReview_productId_fkey" FOREIGN KEY ("productId") REFERENCES "CatalogProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryWarehouse" ADD CONSTRAINT "InventoryWarehouse_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStock" ADD CONSTRAINT "InventoryStock_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "InventoryWarehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStock" ADD CONSTRAINT "InventoryStock_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "CatalogVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "InventoryStock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservationLine" ADD CONSTRAINT "InventoryReservationLine_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "InventoryReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCheckout" ADD CONSTRAINT "OrderCheckout_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_checkoutId_fkey" FOREIGN KEY ("checkoutId") REFERENCES "OrderCheckout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "CatalogVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReview" ADD CONSTRAINT "OrderReview_orderId_variantId_fkey" FOREIGN KEY ("orderId", "variantId") REFERENCES "OrderLine"("orderId", "variantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReview" ADD CONSTRAINT "OrderReview_productId_fkey" FOREIGN KEY ("productId") REFERENCES "CatalogProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReview" ADD CONSTRAINT "OrderReview_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Invariants schema.prisma cannot express. Prisma does not diff CHECK constraints
-- or partial indexes, so `migrate diff` stays empty with them in place.

ALTER TABLE "CatalogBrand" ADD CHECK ("version" >= 0);
ALTER TABLE "CatalogCategory" ADD CHECK ("version" >= 0);
ALTER TABLE "CatalogCategory" ADD CHECK (jsonb_typeof("attributeDefinitions") = 'array');
ALTER TABLE "CatalogProduct" ADD CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'ARCHIVED'));
ALTER TABLE "CatalogProduct" ADD CHECK ("version" >= 0);
ALTER TABLE "CatalogProduct" ADD CHECK (jsonb_typeof("images") = 'array');
ALTER TABLE "CatalogProduct" ADD CHECK ("minPriceAmount" IS NULL OR ("minPriceAmount" >= 0 AND "minPriceAmount" <= 2147483647));
ALTER TABLE "CatalogReview" ADD CHECK ("baseVersion" >= 0);
ALTER TABLE "CatalogReview" ADD CHECK ("version" >= 0);
ALTER TABLE "CatalogReview" ADD CHECK ("status" IN ('DRAFT','PENDING','APPROVED','REJECTED'));
ALTER TABLE "CatalogVariant" ADD CHECK ("priceAmount" >= 0 AND "priceAmount" <= 2147483647);
ALTER TABLE "CatalogVariant" ADD CHECK ("currency" = 'VND');
ALTER TABLE "CatalogVariant" ADD CHECK (jsonb_typeof("attributes") = 'object');
ALTER TABLE "CatalogVariant" ADD CHECK (jsonb_typeof("images") = 'array');
ALTER TABLE "CatalogVariant" ADD CHECK ("position" >= 0);
ALTER TABLE "InventoryMovement" ADD CHECK ("type" IN ('RECEIPT','ADJUSTMENT','TRANSFER_OUT','TRANSFER_IN','RESERVE','RELEASE','EXPIRE','SHIP'));
ALTER TABLE "InventoryMovement" ADD CHECK (length("reason") BETWEEN 1 AND 200);
ALTER TABLE "InventoryMovement" ADD CHECK ("onHandDelta" <> 0 OR "reservedDelta" <> 0);
ALTER TABLE "InventoryReservation" ADD CHECK ("status" IN ('ACTIVE','ALLOCATED','SHIPPED','RELEASED','EXPIRED'));
ALTER TABLE "InventoryReservation" ADD CHECK ("version" >= 0);
ALTER TABLE "InventoryReservation" ADD CHECK ("status" <> 'ACTIVE' OR "expiresAt" IS NOT NULL);
ALTER TABLE "InventoryReservationLine" ADD CHECK ("position" >= 0);
ALTER TABLE "InventoryReservationLine" ADD CHECK ("quantity" > 0);
ALTER TABLE "InventoryStock" ADD CHECK ("version" >= 0);
ALTER TABLE "InventoryStock" ADD CHECK ("reserved" >= 0 AND "reserved" <= "onHand" AND "onHand" <= 1000000000);
ALTER TABLE "InventoryWarehouse" ADD CHECK (length(trim("name")) BETWEEN 1 AND 100);
ALTER TABLE "InventoryWarehouse" ADD CHECK (length("code") BETWEEN 1 AND 32);
ALTER TABLE "InventoryWarehouse" ADD CHECK ("priority" BETWEEN 0 AND 1000);
ALTER TABLE "InventoryWarehouse" ADD CHECK ("version" >= 0);
ALTER TABLE "MediaAsset" ADD CHECK ("status" IN ('READY','DELETED'));
ALTER TABLE "MediaAsset" ADD CHECK ("mimeType" IN ('image/png','image/jpeg','image/webp'));
ALTER TABLE "MediaAsset" ADD CHECK ("byteSize" BETWEEN 1 AND 5242880);
ALTER TABLE "MediaAsset" ADD CHECK ("width" BETWEEN 1 AND 12000);
ALTER TABLE "MediaAsset" ADD CHECK ("height" BETWEEN 1 AND 12000);
ALTER TABLE "MediaAsset" ADD CHECK ("width" * "height" <= 40000000);
ALTER TABLE "Order" ADD CHECK ("status" IN ('PLACED','CONFIRMED','SHIPPED','DELIVERED','CANCELLED'));
ALTER TABLE "Order" ADD CHECK ("subtotalAmount" >= 0);
ALTER TABLE "Order" ADD CHECK ("currency" = 'VND');
ALTER TABLE "Order" ADD CHECK (length(trim("recipientName")) BETWEEN 1 AND 100);
ALTER TABLE "Order" ADD CHECK (length(trim("addressLine")) BETWEEN 5 AND 300);
ALTER TABLE "Order" ADD CHECK ("note" IS NULL OR length("note") <= 500);
ALTER TABLE "Order" ADD CHECK ("cancelReason" IS NULL OR length("cancelReason") <= 200);
ALTER TABLE "Order" ADD CHECK ("cancelledBy" IS NULL OR "cancelledBy" IN ('BUYER','SELLER','ADMIN','SYSTEM'));
ALTER TABLE "Order" ADD CHECK ("version" >= 0);
ALTER TABLE "Order" ADD CHECK (("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL AND "cancelledBy" IS NOT NULL));
ALTER TABLE "OrderCheckout" ADD CHECK (length("idempotencyKey") BETWEEN 8 AND 100);
ALTER TABLE "OrderLine" ADD CHECK ("position" >= 0);
ALTER TABLE "OrderLine" ADD CHECK ("quantity" BETWEEN 1 AND 999);
ALTER TABLE "OrderLine" ADD CHECK ("unitPriceAmount" >= 0);
ALTER TABLE "OrderLine" ADD CHECK ("imageUrl" IS NULL OR length("imageUrl") BETWEEN 1 AND 2048);
ALTER TABLE "OrderLine" ADD CHECK ("lineTotalAmount" = "unitPriceAmount" * "quantity");
ALTER TABLE "OrderReview" ADD CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "OrderReview" ADD CHECK ("comment" IS NULL OR length(trim("comment")) BETWEEN 1 AND 1000);
ALTER TABLE "Shop" ADD CHECK ("status" IN ('ACTIVE','SUSPENDED'));
ALTER TABLE "Shop" ADD CHECK ("version" >= 0);

-- One open review per product, and platform warehouse codes unique among themselves
-- (shop warehouses are unique per shop through "InventoryWarehouse_shopId_code_key").
CREATE UNIQUE INDEX "CatalogReview_active_product_key" ON "CatalogReview"("productId") WHERE "status" IN ('DRAFT', 'PENDING');
CREATE UNIQUE INDEX "InventoryWarehouse_platform_code_key" ON "InventoryWarehouse"("code") WHERE "shopId" IS NULL;
