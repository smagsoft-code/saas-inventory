import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../lib/api/errors';
import { apiFetch } from '../../../../lib/api/client';
import type { PendingQrVariant } from '../../../../lib/types/qr';
import { QrForm } from './qr-form';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock('../../../../lib/api/client', () => ({ apiFetch: vi.fn() }));
const mockedFetch = vi.mocked(apiFetch);

const categories = [{ id: 'c1', name: 'Línea blanca' }];
// Variants with no active QR yet — what the Producto picker is fed from.
const pending = [
  { productId: 'p1', productName: 'Fridge', variantId: 'v1', sku: 'FRIDGE-A', categoryName: 'Línea blanca' },
  { productId: 'p1', productName: 'Fridge', variantId: 'v2', sku: 'FRIDGE-B', categoryName: 'Línea blanca' },
];
const warehouses = [{ id: 'w1', name: 'Sucursal Central' }];
const locations = [{ id: 'l1', warehouseId: 'w1', name: 'Main floor' }];

function renderForm(
  overrides: {
    variantIdsWithActiveQr?: Set<string>;
    locationIdsWithActiveQr?: Set<string>;
    initialProductId?: string;
    initialVariantId?: string;
    initialPending?: PendingQrVariant[];
    categories?: { id: string; name: string }[];
  } = {},
) {
  return render(
    <QrForm
      categories={overrides.categories ?? categories}
      initialPending={overrides.initialPending ?? pending}
      warehouses={warehouses}
      locations={locations}
      variantIdsWithActiveQr={overrides.variantIdsWithActiveQr ?? new Set()}
      locationIdsWithActiveQr={overrides.locationIdsWithActiveQr ?? new Set()}
      {...(overrides.initialProductId ? { initialProductId: overrides.initialProductId } : {})}
      {...(overrides.initialVariantId ? { initialVariantId: overrides.initialVariantId } : {})}
      publicUrl="http://localhost:4000"
    />,
  );
}

/** Selects the location target type and drills into its sucursal → almacén cascade. */
function pickLocation(locationId: string) {
  fireEvent.click(screen.getByRole('button', { name: /generar qr de un almacén/i }));
  fireEvent.change(screen.getByLabelText('Sucursal'), { target: { value: 'w1' } });
  fireEvent.change(screen.getByLabelText('Almacén'), { target: { value: locationId } });
}

describe('QrForm', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it('defaults to product_variant and loads variants for the chosen product', async () => {
    mockedFetch.mockResolvedValueOnce([{ id: 'v1', sku: 'FRIDGE-A', maxPrice: 199.99 }]);
    renderForm();
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'p1' } });
    await waitFor(() =>
      expect(mockedFetch).toHaveBeenCalledWith('/api/v1/products/p1/variants'),
    );
    await screen.findByRole('option', { name: 'FRIDGE-A' });
  });

  it('submits exactly { targetType, targetId } for a variant target — no tenantId — and shows the generated QR inline (never a redirect)', async () => {
    mockedFetch
      .mockResolvedValueOnce([{ id: 'v1', sku: 'FRIDGE-A', maxPrice: 199.99 }]) // variant load
      .mockResolvedValueOnce({ id: 'q1', code: 'abc123', targetType: 'product_variant', targetId: 'v1' }); // create
    renderForm();
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'p1' } });
    await screen.findByRole('option', { name: 'FRIDGE-A' });
    fireEvent.change(screen.getByLabelText('Variante'), { target: { value: 'v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));

    expect(mockedFetch).toHaveBeenLastCalledWith('/api/v1/qr-codes', {
      method: 'POST',
      body: { targetType: 'product_variant', targetId: 'v1' },
    });
    expect(JSON.stringify(mockedFetch.mock.calls)).not.toMatch(/tenant_?id/i);

    // Same enlarged view a click on the /products QR thumbnail opens — open by default, with the
    // real code and price — rather than a silent redirect to /qr.
    const dialog = await screen.findByRole('dialog', { name: /código qr — fridge — fridge-a/i });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('http://localhost:4000/q/abc123')).toBeInTheDocument();
    expect(screen.getByText('Precio máximo: 199.99')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('lets the caller generate another after success, resetting the form', async () => {
    mockedFetch
      .mockResolvedValueOnce([{ id: 'v1', sku: 'FRIDGE-A', maxPrice: 199.99 }])
      .mockResolvedValueOnce({ id: 'q1', code: 'abc123', targetType: 'product_variant', targetId: 'v1' });
    renderForm();
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'p1' } });
    await screen.findByRole('option', { name: 'FRIDGE-A' });
    fireEvent.change(screen.getByLabelText('Variante'), { target: { value: 'v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Generar otro' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Producto')).toHaveValue('');
  });

  it('switches to a location target, cascading sucursal → almacén, and submits the location id', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'q2', code: 'loc-code', targetType: 'location', targetId: 'l1' });
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: /generar qr de un almacén/i }));
    expect(screen.getByLabelText('Almacén')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Sucursal'), { target: { value: 'w1' } });
    expect(screen.getByLabelText('Almacén')).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText('Almacén'), { target: { value: 'l1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    await waitFor(() =>
      expect(mockedFetch).toHaveBeenCalledWith('/api/v1/qr-codes', {
        method: 'POST',
        body: { targetType: 'location', targetId: 'l1' },
      }),
    );
    // A location QR has no price — the success view never claims one.
    await screen.findByRole('dialog');
    expect(screen.queryByText(/precio máximo/i)).not.toBeInTheDocument();
  });

  it('pre-selects the product/variant given via initialProductId/initialVariantId (the /products "Generar" link)', async () => {
    mockedFetch.mockResolvedValueOnce([
      { id: 'v1', sku: 'FRIDGE-A', maxPrice: 199.99 },
      { id: 'v2', sku: 'FRIDGE-B', maxPrice: 249.99 },
    ]);
    renderForm({ initialProductId: 'p1', initialVariantId: 'v2' });
    await waitFor(() => expect(screen.getByLabelText('Producto')).toHaveValue('p1'));
    await waitFor(() => expect(screen.getByLabelText('Variante')).toHaveValue('v2'));
  });

  it('includes expiresAt as an ISO date-time only when a date is entered', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'q3', targetType: 'location' });
    renderForm();
    pickLocation('l1');
    fireEvent.change(screen.getByLabelText('Vence el'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    await waitFor(() => expect(mockedFetch).toHaveBeenCalled());
    const [, options] = mockedFetch.mock.calls.at(-1)!;
    expect((options as { body: { expiresAt: string } }).body.expiresAt).toBe('2026-12-31T23:59:59.999Z');
  });

  it('blocks submit until a target is chosen', () => {
    renderForm();
    expect(screen.getByRole('button', { name: 'Generar' })).toBeDisabled();
  });

  it('shows a safe error on 403 and does not navigate', async () => {
    mockedFetch.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'no', undefined));
    renderForm();
    pickLocation('l1');
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no tienes autorización/i);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('shows a clear Spanish error on 409 (target already has an active QR) and does not navigate', async () => {
    mockedFetch.mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'This target already has an active QR code.', undefined));
    renderForm();
    pickLocation('l1');
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/ya tiene un código qr activo/i);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('disables a variant option that already has an active QR (OUI-010), and never submits it', async () => {
    mockedFetch.mockResolvedValueOnce([
      { id: 'v1', sku: 'FRIDGE-A' },
      { id: 'v2', sku: 'FRIDGE-B' },
    ]);
    renderForm({ variantIdsWithActiveQr: new Set(['v1']) });
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'p1' } });
    await screen.findByRole('option', { name: /FRIDGE-A/ });
    // v2 is the only available variant, so the form auto-selects it from an effect that runs after
    // the options render. Wait for it, or it can overwrite the forced v1 below.
    await waitFor(() => expect(screen.getByLabelText('Variante')).toHaveValue('v2'));

    expect(screen.getByRole('option', { name: /FRIDGE-A \(ya tiene qr activo\)/i })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'FRIDGE-B' })).toBeEnabled();

    // A disabled <option> can't be chosen through the UI, but the guard still runs defensively.
    fireEvent.change(screen.getByLabelText('Variante'), { target: { value: 'v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    expect(screen.getByText(/ya tiene un código qr activo/i)).toBeInTheDocument();
    expect(mockedFetch).not.toHaveBeenCalledWith('/api/v1/qr-codes', expect.anything());
  });

  it('disables a location option that already has an active QR', () => {
    renderForm({ locationIdsWithActiveQr: new Set(['l1']) });
    fireEvent.click(screen.getByRole('button', { name: /generar qr de un almacén/i }));
    fireEvent.change(screen.getByLabelText('Sucursal'), { target: { value: 'w1' } });
    expect(screen.getByRole('option', { name: /main floor \(ya tiene qr activo\)/i })).toBeDisabled();
  });

  it('offers only products that still have a variant without a QR, and no "Tipo de destino" select', () => {
    renderForm({ initialPending: [pending[0]!, { productId: 'p9', productName: 'Cocina', variantId: 'v9', sku: 'COC-1', categoryName: null }] });
    expect(screen.queryByLabelText('Tipo de destino')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Fridge' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Cocina' })).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Fridge' })).toHaveLength(1); // distinct products
  });

  it('changing the Categoría re-loads the products without QR for that category', async () => {
    mockedFetch.mockResolvedValueOnce({ data: [pending[0]!], meta: { total: 1 } });
    renderForm();
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'c1' } });
    await waitFor(() =>
      expect(mockedFetch).toHaveBeenCalledWith('/api/v1/qr-codes/pending-variants', { query: { page: 1, pageSize: 100, categoryId: 'c1' } }),
    );
  });

  it('selects the variant by default when the product has exactly one variant without a QR', async () => {
    mockedFetch.mockResolvedValueOnce([{ id: 'v1', sku: 'FRIDGE-A', maxPrice: 199.99 }]);
    renderForm({ initialPending: [pending[0]!] });
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'p1' } });
    await waitFor(() => expect(screen.getByLabelText('Variante')).toHaveValue('v1'));
    expect(screen.getByRole('button', { name: 'Generar' })).toBeEnabled();
  });

  it('does not pre-select when several variants are still available', async () => {
    mockedFetch.mockResolvedValueOnce([
      { id: 'v1', sku: 'FRIDGE-A', maxPrice: 1 },
      { id: 'v2', sku: 'FRIDGE-B', maxPrice: 1 },
    ]);
    renderForm();
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'p1' } });
    await screen.findByRole('option', { name: 'FRIDGE-A' });
    expect(screen.getByLabelText('Variante')).toHaveValue('');
  });

  // Superseded responses. Every request is resolved by hand, so the arrival order is exact.
  describe('responses that arrive after the selection changed', () => {
    const twoProducts = [
      { productId: 'p1', productName: 'Fridge', variantId: 'v1', sku: 'FRIDGE-A', categoryName: 'Línea blanca' },
      { productId: 'p9', productName: 'Cocina', variantId: 'v9', sku: 'COC-1', categoryName: null },
      { productId: 'p9', productName: 'Cocina', variantId: 'v10', sku: 'COC-2', categoryName: null },
    ];
    const fridgeRows = [{ id: 'v1', sku: 'FRIDGE-A', maxPrice: 100 }];
    const cocinaRows = [
      { id: 'v9', sku: 'COC-1', maxPrice: 300 },
      { id: 'v10', sku: 'COC-2', maxPrice: 400 },
    ];

    function deferred(): { promise: Promise<unknown>; resolve: (value: unknown) => Promise<void> } {
      let release!: (value: unknown) => void;
      const promise = new Promise<unknown>((resolve) => {
        release = resolve;
      });
      return {
        promise,
        resolve: async (value) => {
          await act(async () => {
            release(value);
            await promise;
          });
        },
      };
    }

    function selectProduct(productId: string): void {
      fireEvent.change(screen.getByLabelText('Producto'), { target: { value: productId } });
    }

    it('keeps only the second product when the first response arrives first', async () => {
      const first = deferred();
      const second = deferred();
      mockedFetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      renderForm({ initialPending: twoProducts.slice(0, 2) });
      selectProduct('p1');
      selectProduct('p9');

      await first.resolve(fridgeRows);
      expect(screen.queryByRole('option', { name: /FRIDGE-A/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Generar' })).toBeDisabled();

      await second.resolve([cocinaRows[0]]);
      expect(screen.queryByRole('option', { name: /FRIDGE-A/ })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Variante')).toHaveValue('v9');
    });

    it('keeps only the second product when the first response arrives last', async () => {
      const first = deferred();
      const second = deferred();
      mockedFetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      renderForm({ initialPending: twoProducts });
      selectProduct('p1');
      selectProduct('p9');

      await second.resolve(cocinaRows);
      await first.resolve(fridgeRows);

      expect(screen.queryByRole('option', { name: /FRIDGE-A/ })).not.toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'COC-1' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Generar' })).toBeDisabled();
    });

    it('ignores the variants of a product dropped by a category change', async () => {
      const variantsRequest = deferred();
      mockedFetch
        .mockReturnValueOnce(variantsRequest.promise)
        .mockResolvedValueOnce({ data: [twoProducts[0]], meta: { total: 1 } });
      renderForm({ initialPending: twoProducts });
      selectProduct('p1');
      await act(async () => {
        fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'c1' } });
      });

      expect(screen.queryByText('Cargando variantes…')).not.toBeInTheDocument();
      await variantsRequest.resolve(fridgeRows);

      expect(screen.queryByRole('option', { name: /FRIDGE-A/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Generar' })).toBeDisabled();
    });

    it('lists the products of the last category chosen when the earlier response arrives last', async () => {
      const first = deferred();
      const second = deferred();
      mockedFetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      renderForm({ categories: [...categories, { id: 'c2', name: 'Cocinas' }] });
      fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'c1' } });
      fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'c2' } });

      await second.resolve({ data: [twoProducts[1]], meta: { total: 1 } });
      await first.resolve({ data: [twoProducts[0]], meta: { total: 1 } });

      expect(screen.getByRole('option', { name: 'Cocina' })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: 'Fridge' })).not.toBeInTheDocument();
    });

    it('prints the price of the submitted variant even if the selection changes while sending', async () => {
      const create = deferred();
      mockedFetch
        .mockResolvedValueOnce([
          { id: 'v1', sku: 'FRIDGE-A', maxPrice: 100 },
          { id: 'v2', sku: 'FRIDGE-B', maxPrice: 200 },
        ])
        .mockReturnValueOnce(create.promise);
      renderForm();
      selectProduct('p1');
      await screen.findByRole('option', { name: 'FRIDGE-A' });
      fireEvent.change(screen.getByLabelText('Variante'), { target: { value: 'v1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
      fireEvent.change(screen.getByLabelText('Variante'), { target: { value: 'v2' } });

      await create.resolve({ id: 'q1', code: 'abc123', targetType: 'product_variant', targetId: 'v1' });

      expect(screen.getByRole('dialog', { name: /código qr — fridge — fridge-a/i })).toBeInTheDocument();
      expect(screen.getByText('Precio máximo: 100.00')).toBeInTheDocument();
      expect(screen.queryByText('Precio máximo: 200.00')).not.toBeInTheDocument();
    });
  });
});
