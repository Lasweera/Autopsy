import { readFileSync, writeFileSync } from 'node:fs';
import { RequestMethod, Type } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { IS_PUBLIC } from '../src/common/http.js';

const FILE = new URL('../../../docs/api/openapi.json', import.meta.url);
const BODY = '3';
const QUERY = '4';

interface Argument {
  data?: string;
  schema?: z.ZodType;
}

const json = (schema: z.ZodType) => {
  const result = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  delete result.$schema;
  return result;
};

/** The description is made from the routes and the schemas that guard them. */
async function describeApi() {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const reflector = new Reflector();
  const paths: Record<string, Record<string, unknown>> = {};
  for (const module of moduleRef.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      const controller = metatype as Type;
      const prefix = reflector.get<string>('path', controller);
      const prototype = controller.prototype as Record<string, () => unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        const method = reflector.get<number | undefined>('method', handler);
        if (method === undefined) continue;
        const path = `/${prefix}/${reflector.get<string>('path', handler)}`
          .replace(/\/+/g, '/')
          .replace(/(.)\/$/, '$1');
        const args = Object.entries(
          (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, name) ??
            {}) as Record<string, Argument>,
        );
        const schemaOf = (kind: string) =>
          args.find(([key, a]) => key.startsWith(`${kind}:`) && a.schema)?.[1]
            .schema;
        const body = schemaOf(BODY);
        const query = schemaOf(QUERY);
        const queryJson = query
          ? (json(query) as {
              properties?: Record<string, unknown>;
              required?: string[];
            })
          : undefined;
        const parameters = [
          ...[...path.matchAll(/:(\w+)/g)].map(([, id]) => ({
            name: id,
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          })),
          ...Object.entries(queryJson?.properties ?? {}).map(([id, s]) => ({
            name: id,
            in: 'query',
            required: queryJson?.required?.includes(id) ?? false,
            schema: s,
          })),
        ];
        const status =
          reflector.get<number | undefined>('__httpCode__', handler) ??
          (method === RequestMethod.POST ? 201 : 200);
        const open =
          reflector.get<boolean>(IS_PUBLIC, handler) ??
          reflector.get<boolean>(IS_PUBLIC, controller);
        const route = `/api/v1${path.replace(/:(\w+)/g, '{$1}')}`;
        (paths[route] ??= {})[RequestMethod[method].toLowerCase()] = {
          operationId: `${controller.name.replace('Controller', '')}.${name}`,
          ...(parameters.length ? { parameters } : {}),
          ...(body
            ? {
                requestBody: {
                  required: true,
                  content: { 'application/json': { schema: json(body) } },
                },
              }
            : {}),
          responses: { [status]: { description: 'Success' } },
          security: open ? [] : [{ session: [] }],
        };
      }
    }
  }
  await moduleRef.close();
  return {
    openapi: '3.1.0',
    info: {
      title: 'Architecture Autopsy API',
      version: '1',
      description:
        'Generated from the routes and their request schemas. Response bodies are not described. Another tenant gets 404; a role that is too low gets 403.',
    },
    components: {
      securitySchemes: { session: { type: 'http', scheme: 'bearer' } },
    },
    paths: Object.fromEntries(
      Object.entries(paths).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  };
}

describe('API description', () => {
  // After a route or request schema changes: UPDATE_OPENAPI=1 npm run test:e2e
  it('matches docs/api/openapi.json', async () => {
    const description = await describeApi();
    if (process.env.UPDATE_OPENAPI) {
      writeFileSync(FILE, `${JSON.stringify(description, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(description);
  });
});
