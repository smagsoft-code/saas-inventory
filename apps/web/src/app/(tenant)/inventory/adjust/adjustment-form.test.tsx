import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../lib/api/errors';
import { apiFetch } from '../../../../lib/api/client';
import { AdjustmentForm } from './adjustment-form';

const refreshMock = vi.fn();
const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock, push: pushMock, replace: vi.fn() }),
}));
vi.mock('../../../../lib/api/client', () => ({ apiFetch: vi.fn() }));
const mockedFetch = vi.mocked(apiFetch);

const WAREHOUSES = [
  { id: 'wh-1', name: 'Sucursal Central' },
  { id: 'wh-2', name: 'Sucursal Norte' },
];
const LOCATIONS = [
  { id: 'loc-1', warehouseId: 'wh-1', name: 'Central / General' },
  { id: 'loc-2', warehouseId: 'wh-2', name: 'Norte / General' },
];

describe('AdjustmentForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => cleanup());

  function fillFixed() {
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-1' } });
    fireEvent.change(screen.getByLabelText(/almacén/i), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText(/^tipo/i), { target: { value: 'ADJUSTMENT_OUT' } });
    fireEvent.change(screen.getByLabelText(/cantidad/i), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'cycle count' } });
  }

  it('POSTs exactly CreateAdjustmentDto (plus occurredAt) and never a tenantId', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'm1', productVariantId: 'var-1', balanceAfter: 3 });
    render(
      <AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />,
    );
    fillFixed();
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));

    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
    const [path, opts] = mockedFetch.mock.calls.at(-1)!;
    expect(path).toBe('/api/v1/inventory/adjustments');
    const body = (opts as { body: Record<string, unknown> }).body;
    expect(body).toMatchObject({
      productVariantId: 'var-1',
      locationId: 'loc-1',
      movementType: 'ADJUSTMENT_OUT',
      quantity: 5,
      reason: 'cycle count',
    });
    // occurredAt defaults to "now" without the user touching it — assert it's a real, current ISO
    // timestamp rather than a hardcoded value (avoids baking in a timezone assumption). The
    // datetime-local input only has minute precision, so allow up to a minute of drift.
    expect(typeof body['occurredAt']).toBe('string');
    expect(Math.abs(new Date(body['occurredAt'] as string).getTime() - Date.now())).toBeLessThan(65000);
    expect(JSON.stringify(mockedFetch.mock.calls.at(-1))).not.toMatch(/tenantId/i);
  });

  it('only offers locations belonging to the chosen sucursal, and resets almacén when it changes', () => {
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-1' } });
    expect(screen.getByRole('option', { name: 'Central / General' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Norte / General' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/almacén/i), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-2' } });
    expect(screen.getByLabelText(/almacén/i)).toHaveValue('');
    expect(screen.getByRole('option', { name: 'Norte / General' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Central / General' })).not.toBeInTheDocument();
  });

  it('preselects the sucursal matching a fixed (drill-in) location', () => {
    render(
      <AdjustmentForm
        fixedProductVariantId="var-1"
        fixedLocationId="loc-2"
       
        warehouses={WAREHOUSES}
        locations={LOCATIONS}
      />,
    );
    expect(screen.getByLabelText(/sucursal/i)).toHaveValue('wh-2');
    expect(screen.getByLabelText(/almacén/i)).toHaveValue('loc-2');
  });

  it('defaults "Fecha del movimiento" to now, and disables submit (required) if cleared', () => {
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    const dateInput = screen.getByLabelText(/fecha del movimiento/i) as HTMLInputElement;
    expect(dateInput.value).not.toBe('');

    fillFixed();
    expect(screen.getByRole('button', { name: /registrar ajuste/i })).toBeEnabled();
    fireEvent.change(dateInput, { target: { value: '' } });
    expect(screen.getByRole('button', { name: /registrar ajuste/i })).toBeDisabled();
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it('blocks a non-positive quantity and a missing reason client-side', () => {
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-1' } });
    fireEvent.change(screen.getByLabelText(/almacén/i), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText(/cantidad/i), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'x' } });
    // canSubmit is satisfied (quantity !== '' , reason !== '') so submit runs validate()
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    expect(screen.getByText(/mayor que cero/i)).toBeInTheDocument();
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it('offers an OPTIONAL "Costo unitario" for an inbound adjustment: sent when filled, omitted when empty', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'm1', productVariantId: 'var-1', balanceAfter: 8 });
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-1' } });
    fireEvent.change(screen.getByLabelText(/almacén/i), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText(/cantidad/i), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'conteo' } });
    // Default type is an inbound one: the cost field shows but never blocks the submit.
    expect(screen.getByRole('button', { name: /registrar ajuste/i })).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/costo unitario/i), { target: { value: '12.5' } });
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
    const body = (mockedFetch.mock.calls.at(-1)![1] as { body: Record<string, unknown> }).body;
    expect(body).toMatchObject({ movementType: 'ADJUSTMENT_IN', unitCost: 12.5 });
  });

  it('submits an inbound adjustment with no cost and sends no unitCost (server uses the average)', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'm1', productVariantId: 'var-1', balanceAfter: 8 });
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-1' } });
    fireEvent.change(screen.getByLabelText(/almacén/i), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText(/cantidad/i), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'conteo' } });
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
    const body = (mockedFetch.mock.calls.at(-1)![1] as { body: Record<string, unknown> }).body;
    expect(body).not.toHaveProperty('unitCost');
  });

  it('requires "Costo unitario" for a Recepción (the API rejects it without one)', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'm1', productVariantId: 'var-1', balanceAfter: 8 });
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    fireEvent.change(screen.getByLabelText(/sucursal/i), { target: { value: 'wh-1' } });
    fireEvent.change(screen.getByLabelText(/almacén/i), { target: { value: 'loc-1' } });
    fireEvent.change(screen.getByLabelText(/^tipo/i), { target: { value: 'RECEIPT' } });
    fireEvent.change(screen.getByLabelText(/cantidad/i), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'compra' } });
    expect(screen.getByRole('button', { name: /registrar ajuste/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/costo unitario/i), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
    const body = (mockedFetch.mock.calls.at(-1)![1] as { body: Record<string, unknown> }).body;
    expect(body).toMatchObject({ movementType: 'RECEIPT', unitCost: 4 });
  });

  it('hides "Costo unitario" for an outflow (it draws at the average cost) and sends none', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'm1', productVariantId: 'var-1', balanceAfter: 3 });
    render(<AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />);
    fillFixed();
    expect(screen.queryByLabelText(/costo unitario/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
    const body = (mockedFetch.mock.calls.at(-1)![1] as { body: Record<string, unknown> }).body;
    expect(body).not.toHaveProperty('unitCost');
  });

  it('shows a location-authorization message on 403 and does not redirect', async () => {
    mockedFetch.mockRejectedValueOnce(
      new ApiError(403, 'FORBIDDEN', 'You are not authorized to operate on this location.', undefined),
    );
    render(
      <AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />,
    );
    fillFixed();
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    expect(await screen.findByText(/no tienes autorización para ajustar existencias en este almacén/i)).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('surfaces an insufficient-stock 409 safely', async () => {
    mockedFetch.mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'Insufficient stock at this location.', undefined));
    render(
      <AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />,
    );
    fillFixed();
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    expect(await screen.findByText(/insufficient stock/i)).toBeInTheDocument();
  });

  it('does not fire a second request on a double submit', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockedFetch.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    render(
      <AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />,
    );
    fillFixed();
    const btn = screen.getByRole('button', { name: /registrar ajuste/i });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(mockedFetch.mock.calls.filter(([p]) => p === '/api/v1/inventory/adjustments')).toHaveLength(1);
    resolve({ id: 'm1', productVariantId: 'var-1', balanceAfter: 1 });
    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
  });

  it('shows the SKU label for a fixed variant when given, and the id otherwise', () => {
    const { rerender } = render(
      <AdjustmentForm
        fixedProductVariantId="var-1"
        fixedVariantLabel="SKU-1"
       
        warehouses={WAREHOUSES}
        locations={LOCATIONS}
      />,
    );
    expect((screen.getByLabelText(/^variante/i) as HTMLInputElement).value).toBe('SKU-1');
    rerender(
      <AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />,
    );
    expect((screen.getByLabelText(/^variante/i) as HTMLInputElement).value).toBe('var-1');
  });

  it('uses a search bar (no capped drop-down) for the product, then loads its variants (no fixed variant)', async () => {
    mockedFetch.mockImplementation(async (url: string) => {
      if (url === '/api/v1/reports/product-catalog') return { data: [{ productId: 'prod-1', productName: 'Blender', variantId: 'var-9', sku: 'SKU-9' }] };
      return [{ id: 'var-9', sku: 'SKU-9' }];
    });
    render(<AdjustmentForm warehouses={WAREHOUSES} locations={LOCATIONS} />);
    const search = screen.getByLabelText('Buscar producto');
    expect(search).toHaveAttribute('type', 'search');
    expect(mockedFetch).not.toHaveBeenCalled(); // nothing is preloaded (and so nothing is capped at 100)
    fireEvent.change(search, { target: { value: 'blend' } });
    fireEvent.click(await screen.findByRole('option', { name: /Blender/ }));
    expect(mockedFetch).toHaveBeenCalledWith('/api/v1/reports/product-catalog', {
      query: { q: 'blend', status: 'active', productStatus: 'active', pageSize: 20 },
    });
    expect(mockedFetch).toHaveBeenCalledWith('/api/v1/products/prod-1/variants');
    expect(await screen.findByRole('option', { name: 'SKU-9' })).toBeInTheDocument();
    // the result named variant SKU-9, so it is already selected
    await waitFor(() => expect(screen.getByLabelText(/^variante/i)).toHaveValue('var-9'));
  });

  it('never writes to browser storage', async () => {
    mockedFetch.mockResolvedValueOnce({ id: 'm1', productVariantId: 'var-1', balanceAfter: 1 });
    render(
      <AdjustmentForm fixedProductVariantId="var-1" warehouses={WAREHOUSES} locations={LOCATIONS} />,
    );
    fillFixed();
    fireEvent.click(screen.getByRole('button', { name: /registrar ajuste/i }));
    await waitFor(() => expect(screen.getByText(/ajuste registrado/i)).toBeInTheDocument());
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  // Superseded responses. Every variant request is settled by hand, so the arrival order is exact.
  describe('variant responses that arrive after the product changed', () => {
    const alfaRows = [{ id: 'a1', sku: 'ALFA-1' }];
    const betaRows = [{ id: 'b1', sku: 'BETA-1' }];

    function deferred() {
      let ok!: (value: unknown) => void;
      let fail!: (reason: unknown) => void;
      const promise = new Promise<unknown>((resolve, reject) => {
        ok = resolve;
        fail = reject;
      });
      const settle = async (run: () => void): Promise<void> => {
        await act(async () => {
          run();
          await promise.catch(() => undefined);
        });
      };
      return {
        promise,
        resolve: (value: unknown) => settle(() => ok(value)),
        reject: (reason: unknown) => settle(() => fail(reason)),
      };
    }

    function holdVariants() {
      const alfa = deferred();
      const beta = deferred();
      mockedFetch.mockImplementation(((path: string) => {
        if (path === '/api/v1/reports/product-catalog') {
          return Promise.resolve({
            data: [
              { productId: 'pa', productName: 'Alfa', variantId: 'a1', sku: 'ALFA-1' },
              { productId: 'pb', productName: 'Beta', variantId: 'b1', sku: 'BETA-1' },
            ],
          });
        }
        if (path === '/api/v1/products/pa/variants') return alfa.promise;
        if (path === '/api/v1/products/pb/variants') return beta.promise;
        return Promise.resolve([]);
      }) as never);
      return { alfa, beta };
    }

    async function choose(name: string): Promise<void> {
      fireEvent.change(screen.getByLabelText('Buscar producto'), { target: { value: 'a' } });
      fireEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
    }

    function clearProduct(): void {
      fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
    }

    const variantSelect = () => screen.getByLabelText(/^variante/i);

    it('does not accept the variant of a product removed before its response arrived', async () => {
      const { alfa } = holdVariants();
      render(<AdjustmentForm warehouses={WAREHOUSES} locations={LOCATIONS} />);
      await choose('Alfa');
      clearProduct();
      await alfa.resolve(alfaRows);
      fillFixed();

      expect(screen.getByRole('button', { name: /registrar ajuste/i })).toBeDisabled();
      expect(variantSelect()).toHaveValue('');
      expect(screen.queryByRole('option', { name: 'ALFA-1' })).not.toBeInTheDocument();
      expect(screen.queryByText('Cargando variantes…')).not.toBeInTheDocument();
    });

    it('ignores the first product when its response arrives first', async () => {
      const { alfa, beta } = holdVariants();
      render(<AdjustmentForm warehouses={WAREHOUSES} locations={LOCATIONS} />);
      await choose('Alfa');
      clearProduct();
      await choose('Beta');

      await alfa.resolve(alfaRows);
      expect(screen.queryByRole('option', { name: 'ALFA-1' })).not.toBeInTheDocument();
      expect(screen.getByText('Cargando variantes…')).toBeInTheDocument();

      await beta.resolve(betaRows);
      expect(variantSelect()).toHaveValue('b1');
    });

    it('keeps the second product when the first response arrives last', async () => {
      const { alfa, beta } = holdVariants();
      render(<AdjustmentForm warehouses={WAREHOUSES} locations={LOCATIONS} />);
      await choose('Alfa');
      clearProduct();
      await choose('Beta');

      await beta.resolve(betaRows);
      await alfa.resolve(alfaRows);

      expect(screen.queryByRole('option', { name: 'ALFA-1' })).not.toBeInTheDocument();
      expect(variantSelect()).toHaveValue('b1');
    });

    it('does not report the failure of a superseded request', async () => {
      const { alfa } = holdVariants();
      render(<AdjustmentForm warehouses={WAREHOUSES} locations={LOCATIONS} />);
      await choose('Alfa');
      clearProduct();
      await choose('Beta');

      await alfa.reject(new ApiError(409, 'CONFLICT', 'fallo de Alfa', undefined));

      expect(screen.queryByText(/fallo de Alfa/i)).not.toBeInTheDocument();
      expect(screen.getByText('Cargando variantes…')).toBeInTheDocument();
    });

    it('drops the previous load error when the product changes', async () => {
      const { alfa } = holdVariants();
      render(<AdjustmentForm warehouses={WAREHOUSES} locations={LOCATIONS} />);
      await choose('Alfa');
      await alfa.reject(new ApiError(409, 'CONFLICT', 'fallo de Alfa', undefined));
      expect(screen.getByText(/fallo de Alfa/i)).toBeInTheDocument();

      clearProduct();

      expect(screen.queryByText(/fallo de Alfa/i)).not.toBeInTheDocument();
    });
  });
});
