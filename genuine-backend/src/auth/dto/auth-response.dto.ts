export class AuthResponseDto {
  accessToken: string;
  expiresIn: number;
  idleTimeoutSeconds: number;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  /** Login only: the password used does not meet the current strength rules. */
  passwordChangeRecommended?: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    firstName: string;
    lastName: string;
    avatar: string | null;
    businessId: string;
    businessName: string;
    roles: string[];
    permissions: string[];
    /** Access to every location: needed for business-wide financial reports. */
    businessWideAccess: boolean;
  };
}
