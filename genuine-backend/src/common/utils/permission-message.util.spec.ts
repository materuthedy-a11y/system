import { permissionDeniedMessage } from './permission-message.util';

describe('permissionDeniedMessage', () => {
  it('describes a permission without showing its internal key', () => {
    expect(permissionDeniedMessage(['sales.price_override'])).toBe(
      'Your account is not allowed to change prices on sales. Ask your administrator for access.',
    );
    expect(permissionDeniedMessage(['settings.edit'])).toBe(
      'Your account is not allowed to change business settings. Ask your administrator for access.',
    );
  });

  it('names inventory adjust and transfer actions', () => {
    expect(permissionDeniedMessage(['inventory.transfer'])).toBe(
      'Your account is not allowed to transfer inventory. Ask your administrator for access.',
    );
    expect(permissionDeniedMessage(['inventory.adjust'])).toBe(
      'Your account is not allowed to adjust inventory. Ask your administrator for access.',
    );
  });

  it('falls back to a generic sentence for unknown keys', () => {
    expect(permissionDeniedMessage(['x.y'])).toBe(
      'Your account is not allowed to do this. Ask your administrator for access.',
    );
  });
});
