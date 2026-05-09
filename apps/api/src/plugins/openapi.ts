/**
 * OpenAPI generation. Routes registered with `fastify-type-provider-zod`
 * already produce JSON Schemas; we wire them into Swagger UI here.
 *
 * Versioning convention: every route lives under `/v{N}/...`. Major-version
 * bumps fork the routes and create a new tag.
 */
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import fp from 'fastify-plugin';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';

export const openapiPlugin = fp(async (app) => {
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Aurora Realtime API',
        description: 'Modular realtime infrastructure layer.',
        version: '0.1.0',
      },
      servers: [
        { url: 'http://api.aurora.local', description: 'local nginx' },
        { url: 'http://localhost:3000', description: 'local direct' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
          apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        },
      },
      tags: [
        { name: 'health', description: 'Liveness and readiness probes.' },
        { name: 'auth', description: 'Workspace and user authentication.' },
      ],
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'list', deepLinking: true },
    staticCSP: true,
  });
});
