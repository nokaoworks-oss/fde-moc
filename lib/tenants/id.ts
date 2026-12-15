export const LOCAL_TENANT = "local";

const VALID = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidTenantId(id: string): boolean {
  return VALID.test(id);
}
