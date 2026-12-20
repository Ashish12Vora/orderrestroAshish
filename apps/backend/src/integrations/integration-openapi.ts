import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Serves GET /api/v1/integrations/openapi.json.
 *
 * The Integration API contract is public by design (docs/integrations-api.md
 * is in the repo): it exposes no internal route, permission key or staff DTO,
 * only the endpoints an external platform's own key may call. Serving it in
 * production lets Zapier / n8n / Make / a GPT action / a code generator import
 * it directly. The rest of the app stays out of it. Call after
 * setGlobalPrefix('api') and before listen().
 */
export function mountIntegrationOpenApi(app: INestApplication) {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('OrderRestro Integration API')
      .setDescription(
        'Server-to-server API for websites, aggregators, automations and AI agents. Authenticate with `Authorization: Bearer <integration key>`; create the key in Settings > API Keys and tick only the scopes it needs. Send an `Idempotency-Key` on writes you may retry.',
      )
      .setVersion('1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer' }, 'integration-key')
      .build(),
  );
  const paths = Object.fromEntries(
    Object.entries(document.paths).filter(([path]) =>
      path.startsWith('/api/v1/integrations/'),
    ),
  );
  const contract = { ...document, paths };
  app
    .getHttpAdapter()
    .get(
      '/api/v1/integrations/openapi.json',
      (_req: unknown, res: { json: (body: unknown) => void }) =>
        res.json(contract),
    );
}
