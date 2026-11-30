import { Prisma } from '@prisma/client';

// Keystone ids are cuids (`c` + lowercase base36). Anything else can never
// match a row, so reject it before it reaches the database.
const ID_PATTERN = /^c[a-z0-9]{20,32}$/;
const MAX_LIMIT = 100;

function toSafeInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

interface GetProductsSortedByPriceArgs {
  countryCode: string;
  limit: number;
  offset: number;
  priceOrder: string;
  collectionId?: string;
  categoryId?: string;
}

export default async function getProductsSortedByPrice(
  root: any,
  { countryCode, limit, offset, priceOrder, collectionId, categoryId }: GetProductsSortedByPriceArgs,
  context: any
) {
  const prisma = context.prisma;

  if (
    (collectionId != null && (typeof collectionId !== 'string' || !ID_PATTERN.test(collectionId))) ||
    (categoryId != null && (typeof categoryId !== 'string' || !ID_PATTERN.test(categoryId)))
  ) {
    return { products: [], count: 0 };
  }
  const safeLimit = toSafeInt(limit, 12, 0, MAX_LIMIT);
  const safeOffset = toSafeInt(offset, 0, 0, 1_000_000);

  // Build the base where clause for products
  const productWhere: any = {
    status: 'published',
    productVariants: {
      some: {
        prices: {
          some: {
            region: {
              countries: {
                some: {
                  iso2: countryCode
                }
              }
            }
          }
        }
      }
    }
  };

  // Add collection filter
  if (collectionId) {
    productWhere.productCollections = {
      some: { id: collectionId }
    };
  }

  // Add category filter
  if (categoryId) {
    productWhere.productCategories = {
      some: { id: categoryId }
    };
  }

  // Get the region ID for this country code
  const region = await prisma.region.findFirst({
    where: {
      countries: {
        some: { iso2: countryCode }
      }
    },
    select: { id: true }
  });

  if (!region) {
    return {
      products: [],
      count: 0
    };
  }

  // Use raw SQL to properly sort products by their minimum variant price.
  // SECURITY: every value is a bound parameter (Prisma.sql tagged template);
  // nothing from the request is ever concatenated into the SQL text.
  // orderDirection is a whitelisted keyword, never user text.
  const orderDirection = priceOrder === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;

  const collectionFilter = collectionId
    ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "_Product_productCollections" ptpc
        WHERE ptpc."A" = p."id" AND ptpc."B" = ${collectionId}
      )`
    : Prisma.empty;

  const categoryFilter = categoryId
    ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "_Product_productCategories" ptpc
        WHERE ptpc."A" = p."id" AND ptpc."B" = ${categoryId}
      )`
    : Prisma.empty;

  const rawResult = await prisma.$queryRaw(Prisma.sql`
    SELECT p."id", MIN(ma."amount") as min_price
    FROM "Product" p
    INNER JOIN "ProductVariant" pv ON pv."product" = p."id"
    INNER JOIN "MoneyAmount" ma ON ma."productVariant" = pv."id"
    WHERE ma."region" = ${region.id}
      AND p."status" = 'published'
      ${collectionFilter}
      ${categoryFilter}
    GROUP BY p."id"
    ORDER BY min_price ${orderDirection}
    LIMIT ${safeLimit}
    OFFSET ${safeOffset}
  `);

  // Ensure we have an array
  const sortedProductIds: { id: string; min_price: number }[] = Array.isArray(rawResult) ? rawResult : [];

  // Get total count
  const countRaw = await prisma.$queryRaw(Prisma.sql`
    SELECT COUNT(DISTINCT p."id") as count
    FROM "Product" p
    INNER JOIN "ProductVariant" pv ON pv."product" = p."id"
    INNER JOIN "MoneyAmount" ma ON ma."productVariant" = pv."id"
    WHERE ma."region" = ${region.id}
      AND p."status" = 'published'
      ${collectionFilter}
      ${categoryFilter}
  `);

  const countResult: { count: bigint }[] = Array.isArray(countRaw) ? countRaw : [];
  const totalCount = Number(countResult[0]?.count || 0);

  if (sortedProductIds.length === 0) {
    return {
      products: [],
      count: totalCount
    };
  }

  // Fetch full product data for these IDs
  const productIds = sortedProductIds.map((p: { id: string }) => p.id);

  const products = await prisma.product.findMany({
    where: {
      id: { in: productIds }
    },
    include: {
      productVariants: {
        include: {
          prices: {
            where: {
              region: {
                countries: {
                  some: { iso2: countryCode }
                }
              }
            },
            include: {
              currency: true
            }
          }
        }
      }
    }
  });

  // Sort products to match the order from our raw query
  const productMap = new Map(products.map((p: any) => [p.id, p]));
  const sortedProducts = productIds.map((id: string) => productMap.get(id)).filter(Boolean);

  return {
    products: sortedProducts,
    count: totalCount
  };
}
