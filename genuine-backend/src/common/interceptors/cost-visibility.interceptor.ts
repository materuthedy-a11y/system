import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { requestPermissionKeys } from '../utils/request-permissions.util';

/** Buying prices, margins and stock values. Only users with products.cost may see them. */
export const COST_PERMISSION = 'products.cost';
export const COST_FIELDS: ReadonlySet<string> = new Set([
  'buyingPrice',
  'margin',
  'unitCost',
  'averageUnitCost',
  'totalValue',
  'totalStockValue',
  'value',
  'totalVarianceAmount',
]);

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Copy of `data` without cost fields at any depth. Only plain JSON-like data is walked: class
 * instances (dates, buffers, an Express response a handler returned after writing it itself)
 * are passed through untouched, and a repeated object is never walked twice.
 */
export function withoutCostFields<T>(data: T, seen: WeakSet<object> = new WeakSet()): T {
  if (Array.isArray(data)) {
    if (seen.has(data)) return data;
    seen.add(data);
    return data.map((item) => withoutCostFields(item, seen)) as T;
  }
  if (!isPlainObject(data) || seen.has(data)) return data;
  seen.add(data);
  return Object.fromEntries(
    Object.entries(data)
      .filter(([key]) => !COST_FIELDS.has(key))
      .map(([key, value]) => [key, withoutCostFields(value, seen)]),
  ) as T;
}

/**
 * Used on the Products and Inventory controllers: staff such as a Salesperson can find products
 * and see stock, but not what the business paid for them or how much it makes on them.
 */
@Injectable()
export class CostVisibilityInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    if (requestPermissionKeys(http.getRequest()?.user).has(COST_PERMISSION)) return next.handle();
    // A handler that wrote the response itself (an image) has nothing left to filter.
    return next
      .handle()
      .pipe(map((data) => (http.getResponse()?.headersSent ? data : withoutCostFields(data))));
  }
}
