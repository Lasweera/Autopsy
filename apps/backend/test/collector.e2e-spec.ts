import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

const spans = (peer: string) => ({
  resourceSpans: [
    {
      resource: {
        attributes: [{ key: 'service.name', value: { stringValue: 'Web' } }],
      },
      scopeSpans: [
        {
          spans: [
            {
              traceId: 't',
              spanId: peer,
              kind: 3,
              attributes: [
                { key: 'peer.service', value: { stringValue: peer } },
              ],
            },
          ],
        },
      ],
    },
  ],
});

describe('Trace collector (e2e)', () => {
  let app: INestApplication<App>;
  let session: string;
  let projectId: string;
  let versionId: string;

  const as = (method: 'get' | 'post' | 'delete', path: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${session}`);
  const collect = (token: string | undefined, body: object) => {
    const test = request(app.getHttpServer()).post(
      '/api/v1/collector/v1/traces',
    );
    return (token ? test.set('Authorization', `Bearer ${token}`) : test).send(
      body,
    );
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    const { body: account } = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `${randomUUID()}@example.test`,
        password: 'test-only-passphrase',
      })
      .expect(201);
    session = account.token;
    projectId = (
      await as('post', '/projects')
        .send({ workspaceId: account.workspaceId, name: 'Collected' })
        .expect(201)
    ).body.id;
    versionId = (
      await as('post', `/projects/${projectId}/versions`).send({}).expect(201)
    ).body.id;
    const node = async (name: string, type: string) =>
      (
        await as('post', `/versions/${versionId}/nodes`)
          .send({ name, type })
          .expect(201)
      ).body.id;
    const web = await node('web', 'FRONTEND');
    const db = await node('ledger', 'DATABASE');
    await as('post', `/versions/${versionId}/edges`)
      .send({ sourceNodeId: web, targetNodeId: db, type: 'DATA_ACCESS' })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses without a valid token, and a session is not a token', async () => {
    await collect(undefined, spans('ledger')).expect(401);
    await collect('aac_nope', spans('ledger')).expect(401);
    await collect(session, spans('ledger')).expect(401);
  });

  it('shows the token once and keeps only its hash', async () => {
    const { body } = await as('post', `/projects/${projectId}/collector-tokens`)
      .send({ label: 'otel' })
      .expect(201);
    expect(body.token).toMatch(/^aac_/);
    const listed = await as(
      'get',
      `/projects/${projectId}/collector-tokens`,
    ).expect(200);
    expect(JSON.stringify(listed.body)).not.toContain(body.token);
    expect(listed.body[0]).toMatchObject({ label: 'otel', lastUsedAt: null });
  });

  it('needs a published version, then records evidence once', async () => {
    const { body: made } = await as(
      'post',
      `/projects/${projectId}/collector-tokens`,
    )
      .send({ label: 'ci' })
      .expect(201);
    const { body: refused } = await collect(made.token, spans('ledger')).expect(
      409,
    );
    expect(refused.code).toBe('NO_PUBLISHED_VERSION');
    await as('post', `/versions/${versionId}/publish`).expect(200);

    const first = await collect(made.token, spans('ledger')).expect(200);
    expect(first.body).toMatchObject({ recorded: 1, partialSuccess: {} });
    const again = await collect(made.token, spans('ledger')).expect(200);
    expect(again.body).toMatchObject({ recorded: 0, alreadyRecorded: 1 });
    const listed = await as(
      'get',
      `/projects/${projectId}/collector-tokens`,
    ).expect(200);
    expect(
      listed.body.find((t: { id: string }) => t.id === made.id).lastUsedAt,
    ).not.toBeNull();
  });

  it('stops working once revoked', async () => {
    const { body } = await as('post', `/projects/${projectId}/collector-tokens`)
      .send({ label: 'old' })
      .expect(201);
    await collect(body.token, spans('ledger')).expect(200);
    await as(
      'delete',
      `/projects/${projectId}/collector-tokens/${body.id}`,
    ).expect(204);
    await collect(body.token, spans('ledger')).expect(401);
  });

  it('refuses a body that is not a trace', async () => {
    const { body } = await as('post', `/projects/${projectId}/collector-tokens`)
      .send({ label: 'bad' })
      .expect(201);
    await collect(body.token, { resourceSpans: 'x' }).expect(422);
  });
});
