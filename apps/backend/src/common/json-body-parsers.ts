import { PayloadTooLargeException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { json, type NextFunction, type Request, type Response } from 'express';

// Must match SESSION_COOKIE in auth/auth.controller.ts (cookie-parser is
// registered later, so this reads the raw header itself).
const SESSION_COOKIE = 'nodedr_session';

function sessionToken(cookieHeader: string | undefined): string | undefined {
  for (const part of String(cookieHeader ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export function configureJsonBodyParsers(app: NestExpressApplication) {
  // The AI assistant accepts base64 receipt and invoice images, so its
  // requests need a much larger limit than the default. Only requests
  // carrying a validly signed staff session get it: mounting the 12 MB parser
  // for everyone let anonymous clients force large parses before the JWT
  // guard could reject them. Signature verification alone is enough to decide
  // a parser size; the guard still verifies the session fully (revocation,
  // user state) before any handler runs.
  const aiJson = json({ limit: process.env.AI_BODY_LIMIT ?? '12mb' });
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  app.use('/api/v1/ai', (req: Request, res: Response, next: NextFunction) => {
    const token = sessionToken(req.headers.cookie);
    try {
      if (!token) throw new Error('no session cookie');
      jwt.verify(token);
    } catch {
      return next();
    }
    return aiJson(req, res, next);
  });
  app.useBodyParser('json', { limit: process.env.BODY_LIMIT ?? '100kb' });

  app.use((err: unknown, _req: Request, _res: Response, next: NextFunction) => {
    // Express identifies size rejections by type. Pass other errors through to Nest.
    if (
      err instanceof Error &&
      'type' in err &&
      err.type === 'entity.too.large'
    ) {
      return next(new PayloadTooLargeException(err.message));
    }
    next(err);
  });
}
