import { ConflictException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

/** Provider secrets survive a planned NOTIFICATION_CONFIG_ENCRYPTION_KEY rotation. */
describe('notification config encryption key rotation', () => {
  const original = {
    current: process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY,
    previous: process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS,
  };
  const OLD_KEY = 'ph13-old-key-0123456789abcdefghijklmnop';
  const NEW_KEY = 'ph13-new-key-0123456789abcdefghijklmnop';
  const service = new NotificationsService({} as never, {} as never) as unknown as {
    encrypt: (value: unknown) => string;
    decrypt: <T>(value: string) => T;
  };

  afterEach(() => {
    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY = original.current;
    if (original.previous === undefined)
      delete process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS;
    else process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS = original.previous;
  });

  it('reads config saved under the previous key and re-encrypts under the new one', () => {
    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY = OLD_KEY;
    const saved = service.encrypt({ smtpPassword: 'secret-value' });
    expect(saved.startsWith('v1.')).toBe(true);
    expect(saved).not.toContain('secret-value');

    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY = NEW_KEY;
    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS = OLD_KEY;
    expect(service.decrypt<{ smtpPassword: string }>(saved).smtpPassword).toBe('secret-value');

    const resaved = service.encrypt({ smtpPassword: 'secret-value' });
    delete process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS;
    expect(service.decrypt<{ smtpPassword: string }>(resaved).smtpPassword).toBe('secret-value');
  });

  it('refuses config it cannot decrypt and rejects short keys', () => {
    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY = OLD_KEY;
    const saved = service.encrypt({ apiKey: 'k' });
    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY = NEW_KEY;
    delete process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY_PREVIOUS;
    expect(() => service.decrypt(saved)).toThrow(ConflictException);
    expect(() => service.decrypt('v0.bad')).toThrow(ConflictException);
    process.env.NOTIFICATION_CONFIG_ENCRYPTION_KEY = 'too-short';
    expect(() => service.encrypt({})).toThrow(ConflictException);
  });
});
