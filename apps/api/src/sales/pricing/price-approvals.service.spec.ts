import { ConflictException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PriceApprovalsService } from './price-approvals.service';
import { SalesPricingService } from './sales-pricing.service';

vi.mock('../../database/tenant-context', () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) => fn({ execute: vi.fn() })),
}));

const TENANT = 'tenant-1';
const REQUESTER = 'user-req';
const APPROVER = 'user-appr';
const META = { correlationId: undefined, ipAddress: undefined };
const REQUEST_PERMS = ['pricing.discount.request'];
const APPROVE_PERMS = ['pricing.discount.approve'];

const ORDER_ITEM = {
  id: 'oi-1',
  tenantId: TENANT,
  orderId: 'order-1',
  productVariantId: 'v-1',
  skuSnapshot: 'SKU-1',
  productNameSnapshot: 'TV',
  maxPriceSnapshot: '120',
  basePriceSnapshot: '100',
  minPriceSnapshot: '80',
  unitPriceSnapshot: '70',
  unitCostSnapshot: null,
  quantity: '2',
  discountAmount: '100',
  isExceptionalDiscount: true,
  lineTotal: '140',
  createdAt: new Date(),
};

const PENDING_ROW = {
  id: 'pa-1',
  tenantId: TENANT,
  orderId: 'order-1',
  orderItemId: 'oi-1',
  approvalNumber: 'APR-001',
  requestedPrice: '70.00',
  minPriceAtRequest: '80.00',
  basePriceAtRequest: '100.00',
  maxPriceAtRequest: '120.00',
  discountAmount: '100.00',
  reason: 'loyal customer',
  requestedBy: REQUESTER,
  approvedBy: null,
  status: 'pending',
  requestedAt: new Date(),
  resolvedAt: null,
};

function build() {
  const priceApprovalsRepository = {
    create: vi.fn().mockResolvedValue(PENDING_ROW),
    nextApprovalNumber: vi.fn().mockResolvedValue('APR-001'),
    // the unlocked probe `resolve` reads first, only to learn the parent order (F6-H2); tests override it where the read matters
    findById: vi.fn().mockResolvedValue(PENDING_ROW),
    lockById: vi.fn(),
    lockByOrder: vi.fn(),
    listByTenant: vi.fn(),
    findPendingByOrderItem: vi.fn().mockResolvedValue(undefined),
    cancelPendingByOrder: vi.fn(),
    resolveIfPending: vi.fn(),
  };
  const ordersRepository = {
    lockById: vi.fn().mockResolvedValue({ id: 'order-1', status: 'pending', tenantId: TENANT, placedByUserId: REQUESTER }),
    findById: vi.fn().mockResolvedValue({ id: 'order-1', orderNumber: 'ORD-000001', tenantId: TENANT, locationId: 'loc-1' }),
    updateTotals: vi.fn().mockResolvedValue(undefined),
  };
  const orderItemsRepository = {
    findById: vi.fn().mockResolvedValue(ORDER_ITEM),
    updatePriceWhilePending: vi.fn((_tx: unknown, _tenantId: string, _id: string, values: Record<string, unknown>) =>
      Promise.resolve({ ...ORDER_ITEM, ...values }),
    ),
    listByOrder: vi.fn().mockResolvedValue([ORDER_ITEM]),
    findLabelsByIds: vi.fn().mockResolvedValue(new Map([['oi-1', { sku: 'SKU-1', productName: 'Refrigerator' }]])),
  };
  const locationAuthorizationService = {
    resolveReadScope: vi.fn((_tx: unknown, _t: string, _u: string, loc?: string) => Promise.resolve(loc ? { locationId: loc } : {})),
    canAccess: vi.fn().mockResolvedValue(true),
  };
  const tenantSettingsRepository = { find: vi.fn().mockResolvedValue({ timezone: 'America/Guayaquil' }) };
  const usersRepository = {
    findById: vi.fn((_tx: unknown, _tenantId: string, userId: string) =>
      Promise.resolve(userId === REQUESTER ? { id: REQUESTER, fullName: 'Jane Requester' } : { id: APPROVER, fullName: 'Alex Approver' }),
    ),
  };
  const pricePoliciesRepository = {
    getEffective: vi.fn().mockResolvedValue({ exceptionalDiscountRequiresApproval: true, maxDiscountBelowMinPercent: null }),
  };
  const auditLogService = { record: vi.fn() };
  const domainEventPublisher = { append: vi.fn() };
  const service = new PriceApprovalsService(
    priceApprovalsRepository as never,
    ordersRepository as never,
    orderItemsRepository as never,
    usersRepository as never,
    pricePoliciesRepository as never,
    new SalesPricingService(),
    auditLogService as never,
    domainEventPublisher as never,
    tenantSettingsRepository as never,
    locationAuthorizationService as never,
  );
  return {
    service,
    priceApprovalsRepository,
    ordersRepository,
    orderItemsRepository,
    usersRepository,
    pricePoliciesRepository,
    domainEventPublisher,
    locationAuthorizationService,
    auditLogService,
  };
}

describe('PriceApprovalsService.request', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a pending approval derived server-side from the frozen order line (§50)', async () => {
    const { service, priceApprovalsRepository } = build();
    await service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'loyal customer' }, META);
    const values = priceApprovalsRepository.create.mock.calls[0]![1] as Record<string, unknown>;
    expect(values.requestedPrice).toBe('70.00');
    expect(values.minPriceAtRequest).toBe('80.00');
    expect(values.basePriceAtRequest).toBe('100.00');
    expect(values.maxPriceAtRequest).toBe('120.00');
    // discountAmount is computed against max_price, not min_price (does not leak the floor).
    expect(values.discountAmount).toBe('100.00');
    expect(values.requestedBy).toBe(REQUESTER);
  });

  it('rejects when the parent order is not pending', async () => {
    const { service, ordersRepository } = build();
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'confirmed', tenantId: TENANT, placedByUserId: REQUESTER });
    await expect(
      service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'x reason' }, META),
    ).rejects.toThrow(ConflictException);
  });

  it('FINDING-APR-REQUEST-LOCATION-SCOPE: an order outside the requester\'s locations is a 404 before any status answer, writing nothing', async () => {
    const { service, ordersRepository, priceApprovalsRepository, locationAuthorizationService } = build();
    locationAuthorizationService.canAccess.mockResolvedValue(false);
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'confirmed', tenantId: TENANT, placedByUserId: REQUESTER, locationId: 'loc-x' });
    await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'x reason', newPrice: 85 }, META)).rejects.toThrow(NotFoundException);
    expect(priceApprovalsRepository.create).not.toHaveBeenCalled();
  });

  it('rejects when the line is not an exceptional discount', async () => {
    const { service, orderItemsRepository } = build();
    orderItemsRepository.findById.mockResolvedValue({ ...ORDER_ITEM, isExceptionalDiscount: false });
    await expect(
      service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'x reason' }, META),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('rejects a client requestedPrice that does not match the order line (§92 / P10)', async () => {
    const { service } = build();
    await expect(
      service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'x reason', requestedPrice: 60 }, META),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('rejects a second pending request for the same line (409)', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.findPendingByOrderItem.mockResolvedValue(PENDING_ROW);
    await expect(
      service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'x reason' }, META),
    ).rejects.toThrow(ConflictException);
  });

  it('owner redesign: a resubmission can propose a new price for the line before filing', async () => {
    const { service, orderItemsRepository, ordersRepository, priceApprovalsRepository } = build();
    await service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'new price', newPrice: 85 }, META);
    expect(orderItemsRepository.updatePriceWhilePending).toHaveBeenCalledWith(expect.anything(), TENANT, 'oi-1', {
      unitPriceSnapshot: '85.00',
      lineTotal: '170.00',
      discountAmount: '70.00',
      isExceptionalDiscount: true,
    });
    expect(ordersRepository.updateTotals).toHaveBeenCalled();
    const values = priceApprovalsRepository.create.mock.calls[0]![1] as Record<string, unknown>;
    expect(values.requestedPrice).toBe('85.00');
  });

  const raise = { orderItemId: 'oi-1', reason: 'raised price', newPrice: 100 };

  it('saves a newPrice that takes an exceptional line out of the band, filing nothing and publishing nothing', async () => {
    const { service, orderItemsRepository, ordersRepository, priceApprovalsRepository, domainEventPublisher, auditLogService } = build();
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'pending', tenantId: TENANT, placedByUserId: REQUESTER, total: '140.00' });
    orderItemsRepository.listByOrder.mockResolvedValue([{ ...ORDER_ITEM, lineTotal: '200.00', discountAmount: '40.00' }]);
    const result = await service.request(TENANT, REQUESTER, REQUEST_PERMS, raise, META);
    expect(result).toEqual({ outcome: 'price_updated', orderId: 'order-1', orderItemId: 'oi-1', unitPrice: 100, lineTotal: 200, orderTotal: 200 });
    expect(orderItemsRepository.updatePriceWhilePending).toHaveBeenCalledWith(expect.anything(), TENANT, 'oi-1', {
      unitPriceSnapshot: '100.00',
      lineTotal: '200.00',
      discountAmount: '40.00',
      isExceptionalDiscount: false,
    });
    expect(ordersRepository.updateTotals).toHaveBeenCalled();
    expect(priceApprovalsRepository.create).not.toHaveBeenCalled();
    expect(domainEventPublisher.append).not.toHaveBeenCalled();
    expect(auditLogService.record).toHaveBeenCalledTimes(1);
    expect(auditLogService.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actionCode: 'order.line_price_changed',
        entityType: 'order',
        entityId: 'order-1',
        beforeState: expect.objectContaining({ unitPrice: '70', orderTotal: '140.00', isExceptionalDiscount: true }),
        afterState: expect.objectContaining({ unitPrice: '100.00', orderTotal: '200.00', isExceptionalDiscount: false }),
      }),
    );
  });

  it('does not swallow a failure of the price-change audit, so the transaction fails', async () => {
    const { service, auditLogService } = build();
    auditLogService.record.mockRejectedValue(new Error('audit down'));
    await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, raise, META)).rejects.toThrow('audit down');
  });

  it('audits the price change too when the newPrice is still exceptional', async () => {
    const { service, auditLogService } = build();
    await service.request(TENANT, REQUESTER, REQUEST_PERMS, { ...raise, newPrice: 85 }, META);
    expect(auditLogService.record.mock.calls.map((call) => (call[1] as { actionCode: string }).actionCode)).toEqual([
      'order.line_price_changed',
      'price_approval.requested',
    ]);
  });

  it('409s a newPrice while a request for the line is pending, writing nothing', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository, auditLogService } = build();
    priceApprovalsRepository.findPendingByOrderItem.mockResolvedValue(PENDING_ROW);
    for (const newPrice of [100, 85]) {
      await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { ...raise, newPrice }, META)).rejects.toThrow(ConflictException);
    }
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it('refuses to reprice a line that was never exceptional to another regular price (422), writing nothing', async () => {
    const { service, orderItemsRepository, auditLogService } = build();
    orderItemsRepository.findById.mockResolvedValue({ ...ORDER_ITEM, unitPriceSnapshot: '100', isExceptionalDiscount: false });
    await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { ...raise, newPrice: 110 }, META)).rejects.toThrow(
      UnprocessableEntityException,
    );
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it('rejects a requestedPrice that does not match the newPrice before writing anything', async () => {
    const { service, orderItemsRepository } = build();
    await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { ...raise, requestedPrice: 70 }, META)).rejects.toThrow(
      UnprocessableEntityException,
    );
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
  });

  it('decides on the line as re-read AFTER the order lock, not on the copy read before it', async () => {
    const { service, orderItemsRepository, ordersRepository, priceApprovalsRepository } = build();
    orderItemsRepository.findById
      .mockResolvedValueOnce(ORDER_ITEM)
      .mockResolvedValueOnce({ ...ORDER_ITEM, unitPriceSnapshot: '100', isExceptionalDiscount: false });
    await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'x reason' }, META)).rejects.toThrow(
      UnprocessableEntityException,
    );
    expect(orderItemsRepository.findById.mock.invocationCallOrder[1]!).toBeGreaterThan(ordersRepository.lockById.mock.invocationCallOrder[0]!);
    expect(priceApprovalsRepository.create).not.toHaveBeenCalled();
  });

  it('leaves the line untouched when newPrice equals the price already on it', async () => {
    const { service, orderItemsRepository } = build();
    await service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'same price', newPrice: 70 }, META);
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
  });
});

describe('PriceApprovalsService.approve / reject', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lets a requester holding pricing.discount.approve resolve their own request (ADR-0022 amendment, 2026-10-26)', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: REQUESTER });
    const result = await service.approve(TENANT, REQUESTER, APPROVE_PERMS, 'pa-1', META);
    expect(result.status).toBe('approved');
  });

  it('lets a requester holding pricing.discount.approve reject their own request', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'rejected', approvedBy: REQUESTER });
    const result = await service.reject(TENANT, REQUESTER, APPROVE_PERMS, 'pa-1', META);
    expect(result.status).toBe('rejected');
  });

  it('approves a pending request via the conditional update', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    const result = await service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META);
    expect(result.status).toBe('approved');
    expect(priceApprovalsRepository.resolveIfPending).toHaveBeenCalledWith(expect.anything(), TENANT, 'pa-1', {
      status: 'approved',
      approvedBy: APPROVER,
    });
  });

  it.each(['confirmed', 'cancelled'])('409s approving a pending request of a %s order, writing nothing', async (orderStatus) => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository, domainEventPublisher } = build();
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: orderStatus, tenantId: TENANT, placedByUserId: REQUESTER });
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    for (const price of [undefined, 90]) {
      await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META, price)).rejects.toThrow(ConflictException);
    }
    expect(priceApprovalsRepository.resolveIfPending).not.toHaveBeenCalled();
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
    expect(domainEventPublisher.append).not.toHaveBeenCalled();
  });

  it('still lets a pending request of a confirmed order be rejected, without touching the line or the totals', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository } = build();
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'confirmed', tenantId: TENANT, placedByUserId: REQUESTER });
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'rejected', approvedBy: APPROVER });
    const result = await service.reject(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META);
    expect(result.status).toBe('rejected');
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
  });

  it('keeps re-approving an already approved request idempotent after its order was confirmed', async () => {
    const { service, priceApprovalsRepository, ordersRepository } = build();
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'confirmed', tenantId: TENANT, placedByUserId: REQUESTER });
    priceApprovalsRepository.lockById.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    const result = await service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META);
    expect(result.status).toBe('approved');
    expect(priceApprovalsRepository.resolveIfPending).not.toHaveBeenCalled();
  });

  it('is idempotent when already resolved to the same status', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    const result = await service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META);
    expect(result.status).toBe('approved');
    expect(priceApprovalsRepository.resolveIfPending).not.toHaveBeenCalled();
  });

  it('409s when trying to approve an already-rejected request', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue({ ...PENDING_ROW, status: 'rejected', approvedBy: APPROVER });
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(ConflictException);
  });

  it('404s an unknown approval', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(undefined);
    await expect(service.reject(TENANT, APPROVER, APPROVE_PERMS, 'missing', META)).rejects.toThrow(NotFoundException);
  });

  it('owner redesign: editing = approving with that new price, atomically', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({
      ...PENDING_ROW,
      status: 'approved',
      approvedBy: APPROVER,
      requestedPrice: '90.00',
      discountAmount: '60.00',
    });
    const result = await service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META, 90);
    expect(result.status).toBe('approved');
    expect(priceApprovalsRepository.resolveIfPending).toHaveBeenCalledWith(expect.anything(), TENANT, 'pa-1', {
      status: 'approved',
      approvedBy: APPROVER,
      requestedPrice: '90.00',
      discountAmount: '60.00',
    });
    expect(orderItemsRepository.updatePriceWhilePending).toHaveBeenCalledWith(expect.anything(), TENANT, 'oi-1', {
      unitPriceSnapshot: '90.00',
      lineTotal: '180.00',
      discountAmount: '60.00',
      isExceptionalDiscount: true,
    });
    expect(ordersRepository.updateTotals).toHaveBeenCalled();
  });

  it('rejects an admin price edit that violates the tenant hard floor, writing nothing', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository, pricePoliciesRepository } = build();
    pricePoliciesRepository.getEffective.mockResolvedValue({ exceptionalDiscountRequiresApproval: true, maxDiscountBelowMinPercent: 10 });
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META, 50)).rejects.toThrow(UnprocessableEntityException);
    expect(priceApprovalsRepository.resolveIfPending).not.toHaveBeenCalled();
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
  });

  it('F6-H2: locks the parent ORDER before the approval row, and only then writes the line and the order totals (orders -> price_approvals -> order_items)', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER, requestedPrice: '90.00', discountAmount: '60.00' });
    await service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META, 90);
    const first = (mock: { mock: { invocationCallOrder: number[] } }) => mock.mock.invocationCallOrder[0]!;
    expect(ordersRepository.lockById).toHaveBeenCalledWith(expect.anything(), TENANT, 'order-1');
    expect(first(ordersRepository.lockById)).toBeLessThan(first(priceApprovalsRepository.lockById));
    expect(first(priceApprovalsRepository.lockById)).toBeLessThan(first(orderItemsRepository.updatePriceWhilePending));
    expect(first(orderItemsRepository.updatePriceWhilePending)).toBeLessThan(first(ordersRepository.updateTotals));
  });

  it('F6-H2: rejecting also locks the order first, and never touches the line or the totals', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'rejected', approvedBy: APPROVER });
    await service.reject(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META);
    expect(ordersRepository.lockById.mock.invocationCallOrder[0]!).toBeLessThan(priceApprovalsRepository.lockById.mock.invocationCallOrder[0]!);
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
  });

  it('F6-H2: an unknown or foreign request id is a 404 decided BEFORE any lock is taken', async () => {
    const { service, priceApprovalsRepository, ordersRepository } = build();
    priceApprovalsRepository.findById.mockResolvedValue(undefined);
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'missing', META)).rejects.toThrow(NotFoundException);
    expect(ordersRepository.lockById).not.toHaveBeenCalled();
    expect(priceApprovalsRepository.lockById).not.toHaveBeenCalled();
  });

  it('F6-H2: the request is re-validated after the locks — gone, or moved to another order, is a 404 and nothing is written', async () => {
    const { service, priceApprovalsRepository, ordersRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(undefined);
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(NotFoundException);
    priceApprovalsRepository.lockById.mockResolvedValue({ ...PENDING_ROW, orderId: 'another-order' });
    await expect(service.reject(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(NotFoundException);
    ordersRepository.lockById.mockResolvedValue(undefined);
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(NotFoundException);
    expect(priceApprovalsRepository.resolveIfPending).not.toHaveBeenCalled();
  });

  it('F6-H1: approving, price-editing and rejecting follow the location scope — a request of an unassigned location is a 404 and nothing is written', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository, locationAuthorizationService } = build();
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'pending', tenantId: TENANT, placedByUserId: REQUESTER, locationId: 'loc-1' });
    locationAuthorizationService.canAccess.mockResolvedValue(false);
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(NotFoundException);
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META, 90)).rejects.toThrow(NotFoundException);
    await expect(service.reject(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(NotFoundException);
    expect(locationAuthorizationService.canAccess).toHaveBeenCalledWith(expect.anything(), TENANT, APPROVER, 'loc-1');
    expect(priceApprovalsRepository.lockById).not.toHaveBeenCalled(); // refused before the approval row is even locked
    expect(priceApprovalsRepository.resolveIfPending).not.toHaveBeenCalled();
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
  });

  it('F6-H1: the scope answer precedes the idempotent answer — an already-approved request of an unassigned location is a 404, not a 200', async () => {
    const { service, priceApprovalsRepository, locationAuthorizationService } = build();
    locationAuthorizationService.canAccess.mockResolvedValue(false);
    priceApprovalsRepository.findById.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    priceApprovalsRepository.lockById.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META)).rejects.toThrow(NotFoundException);
  });

  it('F6-H1: the order is locked first and its location is checked on the LOCKED row, then the approval is locked (orders -> price_approvals)', async () => {
    const { service, priceApprovalsRepository, ordersRepository, locationAuthorizationService } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    ordersRepository.lockById.mockResolvedValue({ id: 'order-1', status: 'pending', tenantId: TENANT, placedByUserId: REQUESTER, locationId: 'loc-9' });
    await service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META);
    expect(locationAuthorizationService.canAccess).toHaveBeenCalledWith(expect.anything(), TENANT, APPROVER, 'loc-9');
    const order = ordersRepository.lockById.mock.invocationCallOrder[0]!;
    const access = locationAuthorizationService.canAccess.mock.invocationCallOrder[0]!;
    const approval = priceApprovalsRepository.lockById.mock.invocationCallOrder[0]!;
    expect(order).toBeLessThan(access);
    expect(access).toBeLessThan(approval);
  });

  it('discards a computed price edit when the approval CAS loses the race', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository, ordersRepository } = build();
    priceApprovalsRepository.lockById.mockResolvedValue(PENDING_ROW);
    priceApprovalsRepository.resolveIfPending.mockResolvedValue(undefined);
    priceApprovalsRepository.findById.mockResolvedValue({ ...PENDING_ROW, status: 'rejected', approvedBy: APPROVER });
    await expect(service.approve(TENANT, APPROVER, APPROVE_PERMS, 'pa-1', META, 90)).rejects.toThrow(ConflictException);
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
  });
});

describe('PriceApprovalsService — visibility & permissions', () => {
  beforeEach(() => vi.clearAllMocks());

  it('omits minPriceAtRequest for a caller without pricing.floor.view (§45 / P15)', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.findById.mockResolvedValue(PENDING_ROW);
    const withoutFloor = await service.getById(TENANT, REQUESTER, ['pricing.discount.approve'], 'pa-1');
    expect(withoutFloor.minPriceAtRequest).toBeUndefined();
    expect(withoutFloor.maxPriceAtRequest).toBe(120);
    expect(withoutFloor.basePriceAtRequest).toBe(100); // never gated — it's the trigger itself
    const withFloor = await service.getById(TENANT, REQUESTER, ['pricing.discount.approve', 'pricing.floor.view'], 'pa-1');
    expect(withFloor.minPriceAtRequest).toBe(80);
  });

  it('403s a caller with neither request nor approve permission', async () => {
    const { service } = build();
    await expect(service.getById(TENANT, REQUESTER, ['sales.orders.view'], 'pa-1')).rejects.toThrow(ForbiddenException);
  });

  it('resolves orderNumber + requestedByName server-side, never a raw id', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.findById.mockResolvedValue(PENDING_ROW);
    const result = await service.getById(TENANT, REQUESTER, APPROVE_PERMS, 'pa-1');
    expect(result.orderNumber).toBe('ORD-000001');
    expect(result.requestedByName).toBe('Jane Requester');
    expect(result.approvedByName).toBeUndefined();
  });

  it('resolves approvedByName once a request is resolved', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.findById.mockResolvedValue({ ...PENDING_ROW, status: 'approved', approvedBy: APPROVER });
    const result = await service.getById(TENANT, REQUESTER, APPROVE_PERMS, 'pa-1');
    expect(result.approvedByName).toBe('Alex Approver');
  });
});

describe('PriceApprovalsService.list — Almacén, product and business-day filter', () => {
  beforeEach(() => vi.clearAllMocks());
  const query = { page: 1, pageSize: 20 };

  it('adds the order location and the product name to each row, with one batched label lookup', async () => {
    const { service, priceApprovalsRepository, orderItemsRepository } = build();
    priceApprovalsRepository.listByTenant.mockResolvedValue({ rows: [PENDING_ROW, { ...PENDING_ROW, id: 'pa-2' }], total: 2 });
    const result = await service.list(TENANT, REQUESTER, REQUEST_PERMS, query as never);
    expect(orderItemsRepository.findLabelsByIds).toHaveBeenCalledTimes(1);
    expect(result.data[0]).toMatchObject({ locationId: 'loc-1', productName: 'Refrigerator', sku: 'SKU-1' });
  });

  it('resolves dateFrom to one tenant-local day on requested_at and passes locationId through', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.listByTenant.mockResolvedValue({ rows: [], total: 0 });
    await service.list(TENANT, REQUESTER, REQUEST_PERMS, { ...query, dateFrom: '2026-10-13', locationId: 'loc-1' } as never);
    const params = priceApprovalsRepository.listByTenant.mock.calls[0]![2] as { dayRange: { gte: Date; lt: Date }; locationId: string };
    expect(params.dayRange.gte.toISOString()).toBe('2026-10-13T05:00:00.000Z');
    expect(params.dayRange.lt.toISOString()).toBe('2026-10-14T05:00:00.000Z');
    expect(params.locationId).toBe('loc-1');
  });

  it('rejects dateTo without dateFrom', async () => {
    const { service } = build();
    await expect(service.list(TENANT, REQUESTER, REQUEST_PERMS, { ...query, dateTo: '2026-10-13' } as never)).rejects.toThrow('dateTo');
  });
});

describe('PriceApprovalsService.request — seller scope (FINDING-SELLER-SCOPE-APPROVALS-RETURNS)', () => {
  beforeEach(() => vi.clearAllMocks());
  const OTHERS = { id: 'order-1', status: 'pending', tenantId: TENANT, placedByUserId: 'someone-else' };

  it('a seller without view_all cannot request an approval for a line of another seller\'s order: 404, no row, no price edit, no event', async () => {
    const { service, ordersRepository, priceApprovalsRepository, orderItemsRepository } = build();
    ordersRepository.lockById.mockResolvedValue(OTHERS);
    for (const extra of [{}, { newPrice: 95 }]) {
      await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'not mine', ...extra }, META)).rejects.toThrow(NotFoundException);
    }
    expect(priceApprovalsRepository.create).not.toHaveBeenCalled();
    expect(orderItemsRepository.updatePriceWhilePending).not.toHaveBeenCalled();
    expect(ordersRepository.updateTotals).not.toHaveBeenCalled();
  });

  it('the scope answer precedes the status answer (a confirmed order of another seller is a 404, not a 409)', async () => {
    const { service, ordersRepository } = build();
    ordersRepository.lockById.mockResolvedValue({ ...OTHERS, status: 'confirmed' });
    await expect(service.request(TENANT, REQUESTER, REQUEST_PERMS, { orderItemId: 'oi-1', reason: 'not mine' }, META)).rejects.toThrow(NotFoundException);
  });

  it('with sales.orders.view_all (plus pricing.discount.request) the same actor can', async () => {
    const { service, ordersRepository, priceApprovalsRepository } = build();
    ordersRepository.lockById.mockResolvedValue(OTHERS);
    await service.request(TENANT, REQUESTER, [...REQUEST_PERMS, 'sales.orders.view_all'], { orderItemId: 'oi-1', reason: 'supervising' }, META);
    expect(priceApprovalsRepository.create).toHaveBeenCalled();
  });
});

describe('PriceApprovalsService — read scope (owner decision: seller own / approver queue / view_all)', () => {
  beforeEach(() => vi.clearAllMocks());
  const QUERY = { page: 1, pageSize: 20 } as never;
  const OWN_ORDER = { id: 'order-1', orderNumber: 'ORD-000001', tenantId: TENANT, locationId: 'loc-1', placedByUserId: REQUESTER };
  const OTHERS_ORDER = { ...OWN_ORDER, placedByUserId: 'someone-else' };

  const EMPTY_PAGE = { rows: [], total: 0 };

  it('list: a requester without approver rights / view_all is filtered to requests on THEIR orders (in SQL, totals scoped too)', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.listByTenant.mockResolvedValue(EMPTY_PAGE);
    await service.list(TENANT, REQUESTER, REQUEST_PERMS, QUERY);
    expect(priceApprovalsRepository.listByTenant.mock.calls[0]![2]).toMatchObject({ placedByUserId: REQUESTER });
  });

  it('list: approvers (pricing.discount.approve) keep the whole operational queue, and view_all widens it — no seller filter', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.listByTenant.mockResolvedValue(EMPTY_PAGE);
    await service.list(TENANT, 'approver-1', APPROVE_PERMS, QUERY);
    await service.list(TENANT, REQUESTER, [...REQUEST_PERMS, 'sales.orders.view_all'], QUERY);
    for (const call of priceApprovalsRepository.listByTenant.mock.calls) {
      expect((call[2] as { placedByUserId?: string }).placedByUserId).toBeUndefined();
    }
  });

  it('getById: the requester reads the request on their own order; another seller\'s is a 404 identical to a missing one', async () => {
    const { service, ordersRepository, priceApprovalsRepository } = build();
    priceApprovalsRepository.findById.mockResolvedValue(PENDING_ROW);
    ordersRepository.findById.mockResolvedValue(OWN_ORDER);
    await expect(service.getById(TENANT, REQUESTER, REQUEST_PERMS, 'pa-1')).resolves.toBeDefined();

    ordersRepository.findById.mockResolvedValue(OTHERS_ORDER);
    const hidden = await service.getById(TENANT, REQUESTER, REQUEST_PERMS, 'pa-1').catch((e: Error) => e);
    priceApprovalsRepository.findById.mockResolvedValue(undefined);
    const missing = await service.getById(TENANT, REQUESTER, REQUEST_PERMS, 'pa-x').catch((e: Error) => e);
    expect(hidden).toBeInstanceOf(NotFoundException);
    expect((hidden as Error).message).toBe((missing as Error).message);
  });

  it('F6-H1 list: approvers get the location scope too (not a global queue) — the scope is resolved for them and passed to the query', async () => {
    const { service, priceApprovalsRepository, locationAuthorizationService } = build();
    priceApprovalsRepository.listByTenant.mockResolvedValue(EMPTY_PAGE);
    locationAuthorizationService.resolveReadScope.mockResolvedValue({ locationIds: ['loc-1'] } as never);
    await service.list(TENANT, 'approver-1', APPROVE_PERMS, QUERY);
    expect(locationAuthorizationService.resolveReadScope).toHaveBeenCalledWith(expect.anything(), TENANT, 'approver-1', undefined);
    expect(priceApprovalsRepository.listByTenant.mock.calls[0]![2]).toMatchObject({ locationIds: ['loc-1'] });
    // still no SELLER scope for an approver (ADR-0040): the whole queue of the locations it may see
    expect((priceApprovalsRepository.listByTenant.mock.calls[0]![2] as { placedByUserId?: string }).placedByUserId).toBeUndefined();
  });

  it('F6-H1 list: an unrestricted caller (the founding Administrador) gets no location narrowing', async () => {
    const { service, priceApprovalsRepository } = build();
    priceApprovalsRepository.listByTenant.mockResolvedValue(EMPTY_PAGE);
    await service.list(TENANT, 'admin-1', APPROVE_PERMS, QUERY); // the default mock models the unrestricted answer: {}
    expect(priceApprovalsRepository.listByTenant.mock.calls[0]![2]).toMatchObject({ locationId: undefined, locationIds: undefined });
  });

  it('F6-H1 getById: an approver outside the request\'s location gets the 404 of a missing request; with access it reads it', async () => {
    const { service, ordersRepository, priceApprovalsRepository, locationAuthorizationService } = build();
    priceApprovalsRepository.findById.mockResolvedValue(PENDING_ROW);
    ordersRepository.findById.mockResolvedValue({ ...OWN_ORDER, locationId: 'loc-2' });
    locationAuthorizationService.canAccess.mockResolvedValue(false);
    const hidden = await service.getById(TENANT, 'approver-1', APPROVE_PERMS, 'pa-1').catch((e: Error) => e);
    priceApprovalsRepository.findById.mockResolvedValue(undefined);
    const missing = await service.getById(TENANT, 'approver-1', APPROVE_PERMS, 'pa-x').catch((e: Error) => e);
    expect(hidden).toBeInstanceOf(NotFoundException);
    expect((hidden as Error).message).toBe((missing as Error).message);
    priceApprovalsRepository.findById.mockResolvedValue(PENDING_ROW);
    locationAuthorizationService.canAccess.mockResolvedValue(true);
    await expect(service.getById(TENANT, 'approver-1', APPROVE_PERMS, 'pa-1')).resolves.toBeDefined();
  });

  it('getById: an approver and a view_all holder read a request on another seller\'s order', async () => {
    const { service, ordersRepository, priceApprovalsRepository } = build();
    priceApprovalsRepository.findById.mockResolvedValue(PENDING_ROW);
    ordersRepository.findById.mockResolvedValue(OTHERS_ORDER);
    await expect(service.getById(TENANT, 'approver-1', APPROVE_PERMS, 'pa-1')).resolves.toBeDefined();
    await expect(service.getById(TENANT, REQUESTER, [...REQUEST_PERMS, 'sales.orders.view_all'], 'pa-1')).resolves.toBeDefined();
  });
});
