import { generateId } from '@saas-inventory/shared';
import type postgres from 'postgres';

/**
 * Shared twin-tenant SQL fixtures of the RLS integration suites (GAP-F19-RLS-IDOR-DEPTH).
 *
 * `insertRow` / `Seeded` / `seedTenant` are the fixtures of `rls-sweep.integration.test.ts`, moved here VERBATIM (the sweep now imports them; its
 * expectations and logic are unchanged). Everything below `seedTenant` is new and used only by `rls-insert-check.integration.test.ts`:
 * spare parents for the tables whose primary / unique keys would collide with the seeded rows, and bare tenants for the singleton tables.
 * All values are fictitious. Written against migrations 0000-0052; NOT executed when it was added.
 */

export type Tx = postgres.TransactionSql;
// ---- fixtures -------------------------------------------------------------------------------------------------------------------

/** Columns each seeded table must receive: verified against information_schema before the first INSERT into that table. */
const verifiedTables = new Set<string>();

export async function insertRow(tx: Tx, table: string, values: Record<string, unknown>): Promise<void> {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`fixture: unsafe table name ${table}`);
  if (!verifiedTables.has(table)) {
    const required = await tx.unsafe(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = $1 and is_nullable = 'NO' and column_default is null and is_generated = 'NEVER' and is_identity = 'NO'`,
      [table] as never[],
    );
    const missing = required.map((r) => String(r['column_name'])).filter((column) => !(column in values));
    if (missing.length > 0) throw new Error(`fixture is stale: ${table} requires column(s) ${missing.join(', ')} that the seed does not provide`);
    verifiedTables.add(table);
  }
  const columns = Object.keys(values);
  const params: unknown[] = [];
  const placeholders = columns.map((column, index) => {
    const value = values[column];
    if (typeof value === 'object' && value !== null) {
      params.push(JSON.stringify(value));
      return `$${String(index + 1)}::jsonb`;
    }
    params.push(value);
    return `$${String(index + 1)}`;
  });
  await tx.unsafe(`insert into ${table} (${columns.join(', ')}) values (${placeholders.join(', ')})`, params as never[]);
}

export interface Seeded {
  tenantId: string;
  ids: Record<string, string>;
  qrActive: string;
  qrRevoked: string;
  qrExpired: string;
}

/** One twin tenant, every remaining table populated with at least one row. All values are fictitious. */
export async function seedTenant(tx: Tx, label: 'a' | 'b', stamp: string, permissionCode: string): Promise<Seeded> {
  const T = generateId();
  const ids: Record<string, string> = {};
  const mk = (key: string): string => (ids[key] = generateId());
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const prices = { max_price: '100', base_price: '90', min_price: '80' };

  await tx.unsafe('insert into tenants (id, name, slug) values ($1, $2, $3)', [T, `RLS sweep ${label}`, `rls-sweep-${label}-${stamp}`] as never[]);

  // identity and RBAC
  await insertRow(tx, 'users', { id: mk('user'), tenant_id: T, email: `sweep-${label}-${stamp}@example.com`, password_hash: 'x', full_name: `Sweep ${label}` });
  await insertRow(tx, 'roles', { id: mk('role'), tenant_id: T, name: `Sweep role ${label}` });
  await insertRow(tx, 'role_permissions', { tenant_id: T, role_id: ids['role'], permission_code: permissionCode });
  await insertRow(tx, 'user_roles', { tenant_id: T, user_id: ids['user'], role_id: ids['role'] });
  await insertRow(tx, 'audit_log', { id: mk('audit'), tenant_id: T, actor_type: 'system', action_code: 'rls.sweep' });

  // physical structure
  await insertRow(tx, 'warehouses', { id: mk('warehouse'), tenant_id: T, name: `WH ${label}`, code: `WH-${label}` });
  await insertRow(tx, 'locations', { id: mk('loc1'), tenant_id: T, warehouse_id: ids['warehouse'], name: 'Loc 1', code: 'L1' });
  await insertRow(tx, 'locations', { id: mk('loc2'), tenant_id: T, warehouse_id: ids['warehouse'], name: 'Loc 2', code: 'L2' });
  await insertRow(tx, 'locations', { id: mk('locDeleted'), tenant_id: T, warehouse_id: ids['warehouse'], name: 'Loc deleted', code: 'L3', deleted_at: past });
  await insertRow(tx, 'user_location_assignments', { tenant_id: T, user_id: ids['user'], location_id: ids['loc1'] });

  // catalog
  await insertRow(tx, 'suppliers', { id: mk('supplier'), tenant_id: T, display_name: `Supplier ${label}` });
  await insertRow(tx, 'categories', { id: mk('category'), tenant_id: T, name: `Cat ${label}`, code: `SWEEP-${label.toUpperCase()}` });
  await insertRow(tx, 'attribute_definitions', { id: mk('attrDef'), tenant_id: T, code: 'color', name: 'Color', data_type: 'text', applies_to: 'product' });
  await insertRow(tx, 'attribute_options', { id: mk('attrOpt'), tenant_id: T, attribute_definition_id: ids['attrDef'], code: 'red', label: 'Red' });
  await insertRow(tx, 'category_attributes', { tenant_id: T, category_id: ids['category'], attribute_definition_id: ids['attrDef'] });
  await insertRow(tx, 'products', { id: mk('product'), tenant_id: T, name: `Product ${label}`, category_id: ids['category'], supplier_id: ids['supplier'] });
  await insertRow(tx, 'products', { id: mk('productDeleted'), tenant_id: T, name: `Product deleted ${label}`, deleted_at: past });
  await insertRow(tx, 'product_variants', { id: mk('variant'), tenant_id: T, product_id: ids['product'], sku: `SWEEP-${label}-${stamp}-1`, ...prices });
  await insertRow(tx, 'product_variants', { id: mk('variantDeleted'), tenant_id: T, product_id: ids['productDeleted'], sku: `SWEEP-${label}-${stamp}-2`, ...prices, deleted_at: past });
  await insertRow(tx, 'product_images', { id: mk('image'), tenant_id: T, product_id: ids['product'], storage_key: `sweep/${T}/image.png`, mime_type: 'image/png' });
  await insertRow(tx, 'product_serials', { id: mk('serial'), tenant_id: T, product_variant_id: ids['variant'], serial_number: `SN-${label}-${stamp}` });
  await insertRow(tx, 'product_lots', { id: mk('lot'), tenant_id: T, product_variant_id: ids['variant'], lot_number: `LOT-${label}-${stamp}` });
  await insertRow(tx, 'product_price_history', { id: mk('priceHistory'), tenant_id: T, product_variant_id: ids['variant'], ...prices });
  await insertRow(tx, 'tenant_price_policies', { id: mk('pricePolicy'), tenant_id: T });
  await insertRow(tx, 'qr_codes', { id: mk('qrA'), tenant_id: T, code: `rls-${label}-${stamp}-active`, target_type: 'product_variant', target_id: ids['variant'] });
  await insertRow(tx, 'qr_codes', { id: mk('qrR'), tenant_id: T, code: `rls-${label}-${stamp}-revoked`, target_type: 'product_variant', target_id: ids['variant'], status: 'revoked' });
  await insertRow(tx, 'qr_codes', { id: mk('qrE'), tenant_id: T, code: `rls-${label}-${stamp}-expired`, target_type: 'product_variant', target_id: ids['variant'], expires_at: past });

  // inventory
  await insertRow(tx, 'inventory_balances', { id: mk('balance'), tenant_id: T, product_variant_id: ids['variant'], location_id: ids['loc1'], quantity_physical: '10' });
  await insertRow(tx, 'inventory_movements', {
    id: mk('movement'), tenant_id: T, product_variant_id: ids['variant'], location_id: ids['loc1'], movement_type: 'RECEIPT', quantity: '10', balance_after: '10', actor_type: 'system',
  });
  await insertRow(tx, 'inventory_transfers', {
    id: mk('transfer'), tenant_id: T, code: `TR-${label}-${stamp}`, source_location_id: ids['loc1'], destination_location_id: ids['loc2'], status: 'received', requested_by: ids['user'],
  });
  await insertRow(tx, 'inventory_transfer_items', {
    id: mk('transferItem'), tenant_id: T, transfer_id: ids['transfer'], product_variant_id: ids['variant'], quantity_requested: '1', quantity_dispatched: '1', quantity_received: '1',
  });
  await insertRow(tx, 'inventory_transfer_receipts', { id: mk('receipt'), tenant_id: T, transfer_id: ids['transfer'], received_by: ids['user'] });
  await insertRow(tx, 'inventory_transfer_receipt_items', { id: mk('receiptItem'), tenant_id: T, receipt_id: ids['receipt'], transfer_item_id: ids['transferItem'], quantity_received: '1' });

  // sales
  await insertRow(tx, 'carts', { id: mk('cart'), tenant_id: T, location_id: ids['loc1'], user_id: ids['user'] });
  await insertRow(tx, 'cart_items', { id: mk('cartItem'), tenant_id: T, cart_id: ids['cart'], product_variant_id: ids['variant'], quantity: '1' });
  await insertRow(tx, 'orders', {
    id: mk('order'), tenant_id: T, location_id: ids['loc1'], customer_name_snapshot: `Customer ${label}`, order_number: `ORD-${label}-${stamp}`, document_type: 'sales_note', status: 'confirmed',
    subtotal: '90', total: '90', currency: 'USD', placed_by_user_id: ids['user'],
  });
  await insertRow(tx, 'order_items', {
    id: mk('orderItem'), tenant_id: T, order_id: ids['order'], product_variant_id: ids['variant'], sku_snapshot: `SWEEP-${label}-${stamp}-1`, product_name_snapshot: `Product ${label}`,
    max_price_snapshot: '100', base_price_snapshot: '90', min_price_snapshot: '80', unit_price_snapshot: '90', quantity: '1', line_total: '90',
  });
  await insertRow(tx, 'order_payments', { id: mk('payment'), tenant_id: T, order_id: ids['order'], payment_method: 'cash', amount: '90' });
  await insertRow(tx, 'price_approvals', {
    id: mk('approval'), tenant_id: T, order_id: ids['order'], order_item_id: ids['orderItem'], approval_number: `AP-${label}-${stamp}`, requested_price: '70', min_price_at_request: '80',
    base_price_at_request: '90', max_price_at_request: '100', discount_amount: '20', reason: 'rls sweep', requested_by: ids['user'],
  });
  await insertRow(tx, 'sales_returns', { id: mk('return'), tenant_id: T, return_number: `RET-${label}-${stamp}`, order_id: ids['order'], location_id: ids['loc1'], requested_by: ids['user'], reason: 'rls sweep' });
  await insertRow(tx, 'sales_return_items', {
    id: mk('returnItem'), tenant_id: T, return_id: ids['return'], order_item_id: ids['orderItem'], product_variant_id: ids['variant'], quantity_returned: '1',
  });
  await insertRow(tx, 'idempotency_keys', {
    id: mk('idem'), tenant_id: T, scope: 'rls.sweep', idempotency_key: `key-${label}-${stamp}`, request_hash: 'h', response_status: 201, response_body: {}, expires_at: future,
  });

  // import
  await insertRow(tx, 'import_mapping_templates', { id: mk('template'), tenant_id: T, name: `Template ${label}`, column_mapping: {}, created_by: ids['user'] });
  await insertRow(tx, 'import_jobs', {
    id: mk('job'), tenant_id: T, created_by: ids['user'], column_mapping: {}, storage_key: `sweep/${T}/file.xlsx`, original_filename: 'sweep.xlsx', status: 'completed',
  });
  await insertRow(tx, 'import_job_rows', { id: mk('jobRow'), tenant_id: T, import_job_id: ids['job'], row_number: 1, raw_data: {} });

  return { tenantId: T, ids, qrActive: `rls-${label}-${stamp}-active`, qrRevoked: `rls-${label}-${stamp}-revoked`, qrExpired: `rls-${label}-${stamp}-expired` };
}

// ---- additions for the INSERT WITH CHECK suite (rls-insert-check.integration.test.ts) ----------------------------------------------------

/** What a builder needs from a tenant: its id and the ids of the rows seeded for it. */
export type Target = Pick<Seeded, 'tenantId' | 'ids'>;

/**
 * A tenant with NO rows at all. The singleton tables (`tenant_settings`, `tenant_logos`, `tenant_price_policies`: UNIQUE (tenant_id)) cannot
 * receive a second row for a seeded tenant, so the INSERT suite uses two bare tenants for them: one inserts its own row, the other is the
 * foreign `tenant_id` of the negative case. Neither ever gets a committed row.
 */
export async function seedBareTenant(tx: Tx, label: string, stamp: string): Promise<Target> {
  const tenantId = generateId();
  await tx.unsafe('insert into tenants (id, name, slug) values ($1, $2, $3)', [tenantId, `RLS insert ${label}`, `rls-insert-${label}-${stamp}`] as never[]);
  return { tenantId, ids: {} };
}

/**
 * Spare parents on top of `seedTenant`, so that the rows of the INSERT suite never collide with a seeded primary / unique key:
 *   roleSpare          role_permissions (PK role_id, permission_code) and user_roles (PK user_id, role_id)
 *   categorySpare      category_attributes (PK category_id, attribute_definition_id)
 *   variantSpare       a second variant for the (parent, variant) pairs of cart_items / order_items / inventory_transfer_items
 *   transferSpare      transfer that owns transferItemSpare and receiptSpare (inventory_transfer_receipt_items)
 *   transferSpare2     a bare transfer for inventory_transfer_items / inventory_transfer_receipts
 *   orderSpare / orderItemSpare / returnSpare   price_approvals (one pending request per order line) and sales_return_items
 * The rows copy the shapes `seedTenant` already inserts successfully; only the unique values differ.
 */
export async function seedSpares(tx: Tx, t: Seeded, stamp: string): Promise<void> {
  const T = t.tenantId;
  const ids = t.ids;
  const mk = (key: string): string => (ids[key] = generateId());
  const ref = (key: string): string => {
    const value = ids[key];
    if (value === undefined) throw new Error(`fixture: seedSpares needs the seeded row "${key}"`);
    return value;
  };
  const tag = `${stamp}-${T.slice(0, 8)}`;
  const prices = { max_price: '100', base_price: '90', min_price: '80' };

  await insertRow(tx, 'roles', { id: mk('roleSpare'), tenant_id: T, name: `Spare role ${tag}` });
  await insertRow(tx, 'categories', { id: mk('categorySpare'), tenant_id: T, name: `Spare cat ${tag}`, code: `SPARE-${tag}`.toUpperCase() });
  await insertRow(tx, 'product_variants', { id: mk('variantSpare'), tenant_id: T, product_id: ref('product'), sku: `SPARE-${tag}`, ...prices });

  await insertRow(tx, 'inventory_transfers', {
    id: mk('transferSpare'), tenant_id: T, code: `TR-SP-${tag}`, source_location_id: ref('loc1'), destination_location_id: ref('loc2'), status: 'received', requested_by: ref('user'),
  });
  await insertRow(tx, 'inventory_transfers', {
    id: mk('transferSpare2'), tenant_id: T, code: `TR-SQ-${tag}`, source_location_id: ref('loc1'), destination_location_id: ref('loc2'), status: 'received', requested_by: ref('user'),
  });
  await insertRow(tx, 'inventory_transfer_items', {
    id: mk('transferItemSpare'), tenant_id: T, transfer_id: ref('transferSpare'), product_variant_id: ref('variant'), quantity_requested: '1', quantity_dispatched: '1', quantity_received: '1',
  });
  await insertRow(tx, 'inventory_transfer_receipts', { id: mk('receiptSpare'), tenant_id: T, transfer_id: ref('transferSpare'), received_by: ref('user') });

  await insertRow(tx, 'orders', {
    id: mk('orderSpare'), tenant_id: T, location_id: ref('loc1'), customer_name_snapshot: 'Customer spare', order_number: `ORD-SP-${tag}`, document_type: 'sales_note', status: 'confirmed',
    subtotal: '90', total: '90', currency: 'USD', placed_by_user_id: ref('user'),
  });
  await insertRow(tx, 'order_items', {
    id: mk('orderItemSpare'), tenant_id: T, order_id: ref('orderSpare'), product_variant_id: ref('variant'), sku_snapshot: `SPARE-${tag}-1`, product_name_snapshot: 'Product spare',
    max_price_snapshot: '100', base_price_snapshot: '90', min_price_snapshot: '80', unit_price_snapshot: '90', quantity: '1', line_total: '90',
  });
  await insertRow(tx, 'sales_returns', {
    id: mk('returnSpare'), tenant_id: T, return_number: `RET-SP-${tag}`, order_id: ref('orderSpare'), location_id: ref('loc1'), requested_by: ref('user'), reason: 'rls insert spare',
  });
}
