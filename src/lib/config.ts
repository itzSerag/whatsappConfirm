import 'server-only';

export const liveMode = () => process.env.LIVE_MODE === 'true';
export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}
export function storeDomain() {
  const domain = required('SHOPIFY_STORE_DOMAIN').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) throw new Error('Use the canonical myshopify.com domain');
  return domain;
}
export function readiness() {
  return {
    database: Boolean(process.env.DATABASE_URL),
    login: Boolean(process.env.ADMIN_PASSWORD_HASH && process.env.ADMIN_TOTP_SECRET && process.env.ADMIN_USERNAME),
    shopify: Boolean(process.env.SHOPIFY_STORE_DOMAIN && process.env.SHOPIFY_CLIENT_SECRET && (process.env.SHOPIFY_ACCESS_TOKEN || process.env.SHOPIFY_CLIENT_ID)),
    whatsapp: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN),
    consent: process.env.WHATSAPP_CONSENT_CONFIRMED === 'true',
    scheduler: Boolean(process.env.CRON_SECRET),
  };
}
