import { lastValueFrom, of } from 'rxjs';
import { CostVisibilityInterceptor, withoutCostFields } from './cost-visibility.interceptor';

const product = {
  id: 'p1',
  name: 'Gin',
  sellingPrice: 12000,
  buyingPrice: 8000,
  margin: 33.33,
  createdAt: new Date('2026-12-01T00:00:00Z'),
};
const balances = { data: [{ quantity: 4, product }], totalStockValue: 32000, total: 1 };

function run(permissionKeys: string[], body: unknown) {
  const context: any = {
    switchToHttp: () => ({
      getRequest: () => ({
        user: { userRoles: [{ role: { permissions: permissionKeys.map((key) => ({ key })) } }] },
      }),
      getResponse: () => ({ headersSent: false }),
    }),
  };
  return lastValueFrom(
    new CostVisibilityInterceptor().intercept(context, { handle: () => of(body) }),
  );
}

describe('Buying prices and margins follow products.cost', () => {
  it('a Salesperson sees products and stock, but no cost, margin or stock value', async () => {
    const result: any = await run(['products.view', 'inventory.view'], balances);
    expect(result.total).toBe(1);
    expect(result.totalStockValue).toBeUndefined();
    expect(result.data[0]).toEqual({
      quantity: 4,
      product: { id: 'p1', name: 'Gin', sellingPrice: 12000, createdAt: product.createdAt },
    });
  });

  it('a Manager (products.cost) gets the response unchanged', async () => {
    expect(await run(['products.view', 'products.cost'], balances)).toBe(balances);
  });

  it('keeps dates and non-object values intact', () => {
    expect(withoutCostFields(null)).toBeNull();
    expect(withoutCostFields([product])[0].createdAt).toBeInstanceOf(Date);
  });

  it('never walks a response the handler already wrote (the product image endpoint)', async () => {
    // An Express-like response: a class instance with a circular reference back to itself.
    class FakeResponse {
      headersSent = true;
      self: FakeResponse = this;
    }
    const written = new FakeResponse();
    expect(withoutCostFields(written)).toBe(written);
    const context: any = {
      switchToHttp: () => ({
        getRequest: () => ({ user: { permissions: ['products.view'] } }),
        getResponse: () => written,
      }),
    };
    const result = await lastValueFrom(
      new CostVisibilityInterceptor().intercept(context, { handle: () => of(written) }),
    );
    expect(result).toBe(written);
  });

  it('copes with a repeated or circular plain object', () => {
    const shared: any = { buyingPrice: 1, name: 'Gin' };
    shared.again = shared;
    const result: any = withoutCostFields({ a: shared, b: [shared] });
    expect(result.a.buyingPrice).toBeUndefined();
    expect(result.a.name).toBe('Gin');
  });
});
