import { NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function host(response: Record<string, unknown>) {
  return {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: 'GET', path: '/api/v1/products/p/images/i', url: '/x' }),
    }),
  } as any;
}

describe('AllExceptionsFilter', () => {
  it('does not write an error body after the response has started (it would crash the server)', () => {
    const response = {
      headersSent: true,
      writableEnded: false,
      end: jest.fn(),
      status: jest.fn(),
      json: jest.fn(),
    };
    expect(() =>
      new AllExceptionsFilter().catch(
        new RangeError('Maximum call stack size exceeded'),
        host(response),
      ),
    ).not.toThrow();
    expect(response.status).not.toHaveBeenCalled();
    expect(response.end).toHaveBeenCalled();
  });

  it('still answers normal errors with a JSON body', () => {
    const json = jest.fn();
    const response = { headersSent: false, status: jest.fn(() => ({ json })) };
    new AllExceptionsFilter().catch(
      new NotFoundException('Product image not found'),
      host(response),
    );
    expect(response.status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Product image not found' }),
    );
  });
});
