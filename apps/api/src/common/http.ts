import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { z } from 'zod/v4';
import { ChecklistScoreError, FeeRateError, MoneyError, TransitionError } from '@sip/domain';

/** Parse and validate a request body or query. Throws 400 with the issues. */
export function validate<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new BadRequestException({
      code: 'validation_failed',
      issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return r.data;
}

/** Maps domain errors to HTTP codes so services can throw plain domain errors. */
@Catch()
export class DomainErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (err instanceof HttpException) {
      const body = err.getResponse();
      res.status(err.getStatus()).json(typeof body === 'string' ? { message: body } : body);
      return;
    }
    if (err instanceof TransitionError) {
      res.status(409).json({ code: 'invalid_transition', message: err.message, from: err.from, to: err.to });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({ code: 'validation_failed', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      return;
    }
    if (err instanceof MoneyError || err instanceof FeeRateError || err instanceof ChecklistScoreError) {
      res.status(400).json({ code: 'invalid_value', message: err.message });
      return;
    }
    this.logger.error(err instanceof Error ? err.stack : String(err));
    res.status(500).json({ code: 'internal_error', message: 'Something went wrong' });
  }
}

export const uuidParam = z.string().uuid();
