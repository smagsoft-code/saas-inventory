import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema';
import { appPlatformIntegrationTestsEnabled } from '../database/helpers';
import { buildMultipartUpload } from '../import/multipart';
import { makeClient, setIntegrationEnv, type Session } from '../sales/sales-harness';
import { expectDenied, expectNoLeak, uniq, withDb } from './iso-helpers';

/**
 * FASE 19 — GAP-F19-RLS-IDOR-DEPTH: HTTP tenant isolation of PRODUCT IMAGES
 * (`/products/:productId/images[/:imageId]`, product-images.controller.ts).
 *
 * The static audit found no IDOR; this file proves it over the real guard chain and real PostgreSQL with two real tenants.
 * The one substitution is object storage: the app is built with `buildImportTestApp()` (ObjectStorageService -> in-memory), because
 * no S3/MinIO is reachable from the tests. After every cross-tenant attempt the state of tenant B is read back from three independent
 * places — the HTTP API, the `product_images` rows (migrator connection, RLS-free read) and the in-memory object store — and compared
 * with a fingerprint taken before.
 */

/** A 1x1 PNG. The service checks size and declared MIME type, not the bytes, so a marker is appended to make each tenant's bytes distinct. */
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const imageBytes = (marker: string): Buffer => Buffer.concat([PNG_1X1, Buffer.from(`|${marker}`)]);

describe.skipIf(!appPlatformIntegrationTestsEnabled)('product images — tenant isolation over HTTP (integration, FASE 19)', () => {
  let app: NestFastifyApplication;
  let c: ReturnType<typeof makeClient>;
  let store: Map<string, Buffer>;

  const stamp = () => uniq().replace(/[^a-z0-9]/gi, '');
  const json = <T>(res: LightMyRequestResponse): T => JSON.parse(res.body) as T;

  interface ImageDto {
    id: string;
    productId: string;
    productVariantId?: string;
    url: string;
  }
  interface Tenant {
    admin: Session;
    tenantId: string;
    productId: string;
    variantId: string;
    /** product-wide image */
    imageId: string;
    imageBytes: Buffer;
    /** image scoped to the product's variant */
    variantImageId: string;
    variantImageBytes: Buffer;
  }
  let A: Tenant;
  let B: Tenant;
  let viewOnly: Session; // tenant A, products.view only
  let manageOnly: Session; // tenant A, products.manage only
  let noPerm: Session; // tenant A, no permission at all

  const imagesUrl = (productId: string, imageId?: string) => `/api/v1/products/${productId}/images${imageId ? `/${imageId}` : ''}`;

  const list = (s: Session | undefined, productId: string) => c.inject({ method: 'GET', url: imagesUrl(productId), headers: s ? c.readHeaders(s) : {} });
  const download = (s: Session | undefined, productId: string, imageId: string) =>
    c.inject({ method: 'GET', url: imagesUrl(productId, imageId), headers: s ? c.readHeaders(s) : {} });
  const remove = (s: Session, productId: string, imageId: string) => c.inject({ method: 'DELETE', url: imagesUrl(productId, imageId), headers: c.writeHeaders(s) });
  const upload = (s: Session, productId: string, bytes: Buffer, fields?: Record<string, string>) => {
    const { body, contentType } = buildMultipartUpload({ filename: 'photo.png', contentType: 'image/png', fileContent: bytes, ...(fields ? { fields } : {}) });
    return c.inject({ method: 'POST', url: imagesUrl(productId), headers: c.writeHeaders(s, { 'content-type': contentType }), payload: body });
  };

  async function seedTenant(label: string): Promise<Tenant> {
    const admin = await c.registerTenant(`Iso Img ${label} ${stamp()}`, `iso-img-${label.toLowerCase()}-${stamp()}@example.com`);
    const { productId, variantId } = await c.createProductVariant(admin, { sku: `ISOIMG${label}-${stamp()}`.toUpperCase() });
    const bytes = imageBytes(`tenant-${label}-product-wide-${stamp()}`);
    const variantBytes = imageBytes(`tenant-${label}-variant-${stamp()}`);
    const first = await upload(admin, productId, bytes);
    expect(first.statusCode, first.body).toBe(201);
    const second = await upload(admin, productId, variantBytes, { productVariantId: variantId });
    expect(second.statusCode, second.body).toBe(201);
    return {
      admin,
      tenantId: admin.user.tenantId,
      productId,
      variantId,
      imageId: json<ImageDto>(first).id,
      imageBytes: bytes,
      variantImageId: json<ImageDto>(second).id,
      variantImageBytes: variantBytes,
    };
  }

  beforeAll(async () => {
    setIntegrationEnv();
    const { buildImportTestApp } = await import('../import/import-test-app');
    app = await buildImportTestApp();
    await app.init();
    c = makeClient(app);

    // the in-memory stand-in keeps its objects in a private Map; reading it (never writing) is how storage side effects are proven
    const { ObjectStorageService } = await import('../../src/common/storage/object-storage.service');
    store = (app.get(ObjectStorageService, { strict: false }) as unknown as { store: Map<string, Buffer> }).store;

    A = await seedTenant('A');
    B = await seedTenant('B');

    const user = async (name: string, codes: string[]): Promise<Session> => {
      await c.createRole(A.admin, name, codes);
      return c.createAndLoginAs(A.admin, `${stamp()}-${name.toLowerCase().replace(/\W+/g, '')}@example.com`, name);
    };
    viewOnly = await user('Imagenes solo ver', ['products.view']);
    manageOnly = await user('Imagenes solo gestionar', ['products.manage']);
    noPerm = await user('Imagenes sin permisos', []);
  }, 300_000);

  afterAll(async () => {
    if (app) await app.close();
  });

  // ---- state read-back -----------------------------------------------------------------------------------------------------------

  const md5 = (value: Buffer | string): string => createHash('md5').update(value).digest('hex');

  /** Everything observable about a tenant's images: the HTTP list, the DB rows (RLS-free read) and the object store (keys + content hashes). */
  async function stateOf(t: Tenant): Promise<{ http: unknown; rows: unknown; objects: unknown }> {
    const httpList = await list(t.admin, t.productId);
    expect(httpList.statusCode, httpList.body).toBe(200);
    const rows = await withDb((db) => db.select().from(schema.productImages).where(eq(schema.productImages.tenantId, t.tenantId)));
    const prefix = `products/${t.tenantId}/`;
    const objects = [...store.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => `${key}:${md5(value)}`)
      .sort();
    return { http: json<ImageDto[]>(httpList), rows: [...rows].sort((x, y) => x.id.localeCompare(y.id)), objects };
  }

  /** The whole store, every tenant — an upload that was refused must not have written anything anywhere. */
  const wholeStore = (): string[] => [...store.entries()].map(([key, value]) => `${key}:${md5(value)}`).sort();

  /** B's images are still served, byte for byte. */
  async function expectBIntact(label: string): Promise<void> {
    for (const [imageId, bytes] of [[B.imageId, B.imageBytes], [B.variantImageId, B.variantImageBytes]] as const) {
      const res = await download(B.admin, B.productId, imageId);
      expect(res.statusCode, `${label}: B can still download ${imageId}`).toBe(200);
      expect(res.rawPayload.equals(bytes), `${label}: B's bytes unchanged`).toBe(true);
    }
  }

  // ---- 1. positive control ---------------------------------------------------------------------------------------------------------

  it('1. CONTROL — A uploads, lists and downloads its own images, and the fixture of B is real (otherwise nothing below proves anything)', async () => {
    const listed = await list(A.admin, A.productId);
    expect(listed.statusCode, listed.body).toBe(200);
    const items = json<ImageDto[]>(listed);
    expect(items.map((i) => i.id).sort()).toEqual([A.imageId, A.variantImageId].sort());
    expect(items.find((i) => i.id === A.variantImageId)?.productVariantId).toBe(A.variantId);
    expectNoLeak(listed.body, [B.tenantId, B.productId, B.imageId, 'storageKey', `products/${A.tenantId}`], 'A list (no foreign ids, no storage key)');

    const own = await download(A.admin, A.productId, A.imageId);
    expect(own.statusCode).toBe(200);
    expect(own.headers['content-type']).toContain('image/png');
    expect(own.rawPayload.equals(A.imageBytes), 'A downloads exactly its own bytes').toBe(true);
    const ownVariant = await download(A.admin, A.productId, A.variantImageId);
    expect(ownVariant.statusCode).toBe(200);
    expect(ownVariant.rawPayload.equals(A.variantImageBytes)).toBe(true);

    // B has data of its own, in the DB and in storage, of a different tenant than A
    const b = await stateOf(B);
    expect((b.rows as unknown[]).length).toBe(2);
    expect((b.objects as string[]).length).toBe(2);
    expect(A.imageBytes.equals(B.imageBytes)).toBe(false);
    await expectBIntact('control');
  });

  // ---- 2..8 cross-tenant attempts (A attacks B) ------------------------------------------------------------------------------------

  describe('A attacks the images of B — every attempt is a 404 and changes nothing', () => {
    let beforeB: Awaited<ReturnType<typeof stateOf>>;
    let beforeA: Awaited<ReturnType<typeof stateOf>>;
    let beforeStore: string[];

    beforeAll(async () => {
      beforeB = await stateOf(B);
      beforeA = await stateOf(A);
      beforeStore = wholeStore();
    });

    const foreignImages = () => [B.imageId, B.variantImageId];

    it('2. A lists the images of a product of B -> 404, without a hint of B', async () => {
      const res = await list(A.admin, B.productId);
      expectDenied(res, [404], 'A lists B product images');
      expectNoLeak(res.body, [B.imageId, B.variantImageId, B.tenantId, `products/${B.tenantId}`], 'list B product');
    });

    it('3. A uploads an image to a product of B -> 404, nothing is written to the database or to storage', async () => {
      const plain = await upload(A.admin, B.productId, imageBytes('A-attacks-B'));
      expectDenied(plain, [404], 'A uploads to B product');
      const withBVariant = await upload(A.admin, B.productId, imageBytes('A-attacks-B-variant'), { productVariantId: B.variantId });
      expectDenied(withBVariant, [404], 'A uploads to B product with B variant');
      expect(wholeStore(), 'no object was written anywhere').toEqual(beforeStore);
    });

    it('4. A downloads an image of B through the product of B -> 404, no bytes', async () => {
      for (const imageId of foreignImages()) {
        const res = await download(A.admin, B.productId, imageId);
        expectDenied(res, [404], `A downloads B image ${imageId} via B product`);
        expect(res.headers['content-type'] ?? '').not.toContain('image/');
        expect(res.rawPayload.includes(Buffer.from('tenant-B')), 'B bytes must not be in the response').toBe(false);
      }
    });

    it('5. A downloads an image of B through a product of its own -> 404, no bytes', async () => {
      for (const imageId of foreignImages()) {
        const res = await download(A.admin, A.productId, imageId);
        expectDenied(res, [404], `A downloads B image ${imageId} via A product`);
        expect(res.rawPayload.includes(Buffer.from('tenant-B')), 'B bytes must not be in the response').toBe(false);
      }
    });

    it('6. A deletes an image of B with both product/image combinations -> 404, B keeps the row and the object', async () => {
      for (const imageId of foreignImages()) {
        expectDenied(await remove(A.admin, B.productId, imageId), [404], `A deletes B image ${imageId} via B product`);
        expectDenied(await remove(A.admin, A.productId, imageId), [404], `A deletes B image ${imageId} via A product`);
      }
    });

    it('7. A uploads to a product of its own naming a variant of B -> 404, nothing is written', async () => {
      const res = await upload(A.admin, A.productId, imageBytes('A-uses-B-variant'), { productVariantId: B.variantId });
      expectDenied(res, [404], 'A uploads to A product with B variant');
      expectNoLeak(res.body, [B.tenantId, B.variantId], 'error body (variant)');
      expect(wholeStore(), 'no object was written anywhere').toEqual(beforeStore);
    });

    it('7b. a foreign id is indistinguishable from a non-existent one (no existence oracle)', async () => {
      const unknown = '00000000-0000-4000-8000-000000000000';
      const message = (res: LightMyRequestResponse): unknown => (json<{ message?: unknown }>(res)).message;
      const pairs: Array<[string, LightMyRequestResponse, LightMyRequestResponse]> = [
        ['list', await list(A.admin, B.productId), await list(A.admin, unknown)],
        ['download via B product', await download(A.admin, B.productId, B.imageId), await download(A.admin, unknown, unknown)],
        ['download via A product', await download(A.admin, A.productId, B.imageId), await download(A.admin, A.productId, unknown)],
        ['delete via A product', await remove(A.admin, A.productId, B.imageId), await remove(A.admin, A.productId, unknown)],
        ['upload with foreign variant', await upload(A.admin, A.productId, imageBytes('x'), { productVariantId: B.variantId }), await upload(A.admin, A.productId, imageBytes('x'), { productVariantId: unknown })],
      ];
      for (const [label, foreign, missing] of pairs) {
        expect({ label, status: foreign.statusCode, message: message(foreign) }).toEqual({ label, status: missing.statusCode, message: message(missing) });
      }
    });

    it('8. after all the attempts the images of B (HTTP, database rows, stored objects) and of A are exactly as before', async () => {
      expect(await stateOf(B)).toEqual(beforeB);
      expect(await stateOf(A)).toEqual(beforeA);
      expect(wholeStore()).toEqual(beforeStore);
      await expectBIntact('after the attack');
    });
  });

  // ---- 9. RBAC -----------------------------------------------------------------------------------------------------------------------

  describe('9. RBAC (tenant A)', () => {
    it('without products.manage, POST and DELETE are 403 (even with valid own ids) and nothing changes', async () => {
      const before = await stateOf(A);
      const storeBefore = wholeStore();
      for (const [name, who] of [['products.view only', viewOnly], ['no permission', noPerm]] as Array<[string, Session]>) {
        expectDenied(await upload(who, A.productId, imageBytes('rbac')), [403], `${name}: POST`);
        expectDenied(await remove(who, A.productId, A.imageId), [403], `${name}: DELETE`);
      }
      expect(await stateOf(A)).toEqual(before);
      expect(wholeStore()).toEqual(storeBefore);
      const still = await download(A.admin, A.productId, A.imageId);
      expect(still.statusCode).toBe(200);
      expect(still.rawPayload.equals(A.imageBytes)).toBe(true);
    });

    it('without products.view, GET (list and download) is 403 and returns no bytes', async () => {
      for (const [name, who] of [['products.manage only', manageOnly], ['no permission', noPerm]] as Array<[string, Session]>) {
        expectDenied(await list(who, A.productId), [403], `${name}: GET list`);
        const res = await download(who, A.productId, A.imageId);
        expectDenied(res, [403], `${name}: GET image`);
        expect(res.rawPayload.includes(Buffer.from('tenant-A')), 'no bytes in a 403').toBe(false);
      }
    });

    it('anonymous requests are 401 on every route', async () => {
      expectDenied(await list(undefined, A.productId), [401], 'anonymous list');
      expectDenied(await download(undefined, A.productId, A.imageId), [401], 'anonymous download');
    });

    it('CONTROL — the permissions are what the 403s above hinge on: view-only can read, manage-only can upload and delete its own upload', async () => {
      const list200 = await list(viewOnly, A.productId);
      expect(list200.statusCode, list200.body).toBe(200);
      const read = await download(viewOnly, A.productId, A.imageId);
      expect(read.statusCode).toBe(200);
      expect(read.rawPayload.equals(A.imageBytes)).toBe(true);

      const created = await upload(manageOnly, A.productId, imageBytes(`manage-only-${stamp()}`));
      expect(created.statusCode, created.body).toBe(201);
      const createdId = json<ImageDto>(created).id;
      const deleted = await remove(manageOnly, A.productId, createdId);
      expect(deleted.statusCode, deleted.body).toBe(204);
      expect((await download(A.admin, A.productId, createdId)).statusCode, 'deleted image is gone').toBe(404);
    });

    it('CONTROL — A can delete its own image (and only then it disappears from the database and from storage); B is untouched', async () => {
      const bBefore = await stateOf(B);
      const uploaded = await upload(A.admin, A.productId, imageBytes(`a-own-delete-${stamp()}`));
      expect(uploaded.statusCode, uploaded.body).toBe(201);
      const id = json<ImageDto>(uploaded).id;
      const keysBefore = wholeStore().length;
      expect((await remove(A.admin, A.productId, id)).statusCode).toBe(204);
      expect(wholeStore().length, 'the object is removed with the row').toBe(keysBefore - 1);
      expect((await download(A.admin, A.productId, id)).statusCode).toBe(404);
      expect(await stateOf(B)).toEqual(bBefore);
    });
  });
});
