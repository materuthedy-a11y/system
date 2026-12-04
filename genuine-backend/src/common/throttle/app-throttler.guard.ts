import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerException, ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  /**
   * Named throttlers only get `Retry-After-<name>` headers; browsers and HTTP clients read the
   * standard `Retry-After`, so always send it, with a readable message instead of the class name.
   */
  protected async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const seconds = Math.max(1, Math.ceil(detail.timeToBlockExpire));
    const response = context
      .switchToHttp()
      .getResponse<{ header?: (k: string, v: string) => void }>();
    response.header?.('Retry-After', String(seconds));
    const minutes = Math.ceil(seconds / 60);
    throw new ThrottlerException(
      seconds < 60
        ? `Too many attempts. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
        : `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    );
  }
}
