import { Global, Module } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AppLogger } from './app-logger.service';
import { LogLevel, LogTransport } from './log.types';
import { ConsoleFormat, ConsoleTransport } from './transports/console.transport';
import { SentryTransport } from './transports/sentry.transport';

export interface LoggingConfig {
  level: LogLevel;
  format: ConsoleFormat;
  transports: string[];
  env: string;
  release?: string;
}

export function createTransports(config: LoggingConfig): LogTransport[] {
  const transports: LogTransport[] = [];
  for (const name of config.transports) {
    switch (name) {
      case 'console':
        transports.push(new ConsoleTransport(config.format));
        break;
      case 'sentry':
        // Sentry is initialised in src/instrument.ts only when SENTRY_DSN is set.
        if (Sentry.getClient()) transports.push(new SentryTransport());
        break;
      default:
        // eslint-disable-next-line no-console
        console.warn(`[logger] unknown transport "${name}" in LOG_TRANSPORTS, ignoring`);
    }
  }
  return transports;
}

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: AppLogger,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logging = config.get<LoggingConfig>('logging')!;
        return new AppLogger({
          level: logging.level,
          env: logging.env,
          release: logging.release,
          transports: createTransports(logging),
        });
      },
    },
  ],
  exports: [AppLogger],
})
export class LoggingModule {}
