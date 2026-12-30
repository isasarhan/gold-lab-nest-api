
const isProd = process.env.NODE_ENV === 'production';

const list = (value: string | undefined, fallback: string[]) =>
  value ? value.split(',').map((s) => s.trim()).filter(Boolean) : fallback;

export default () => ({
  port: parseInt(process.env.PORT || '3000', 10),
  jwtSecret: process.env.JWT_SECRET,
  database: {
    host: process.env.DATABASE_HOST,
  },
  logging: {
    level: process.env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
    format: process.env.LOG_FORMAT || (isProd ? 'json' : 'pretty'),
    transports: list(process.env.LOG_TRANSPORTS, ['console', 'sentry']),
    env: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE,
  },
  sentry: {
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE,
  },
});
