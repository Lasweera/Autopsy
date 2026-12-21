import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

const compose = (extra = '') => `services:
  api:
    image: example/api:1
    depends_on: [db]
  db:
    image: postgres:17
${extra}`;

describe('Drift (e2e)', () => {
  let app: INestApplication<App>;
  let token: string;
  let projectId: string;

  const api = (method: 'get' | 'post', path: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`);
  const imported = async (content: string) =>
    (
      await api('post', `/projects/${projectId}/imports`)
        .send({ format: 'COMPOSE', fileName: 'compose.yaml', content })
        .expect(201)
    ).body.versionId as string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    const { body } = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `${randomUUID()}@example.test`,
        password: 'test-only-passphrase',
      })
      .expect(201);
    token = body.token;
    projectId = (
      await api('post', '/projects')
        .send({ workspaceId: body.workspaceId, name: 'Drifting' })
        .expect(201)
    ).body.id;
  });
  afterAll(async () => {
    await app.close();
  });

  it('has nothing to compare with until a version is published', async () => {
    const first = await imported(compose());
    const { body } = await api('get', `/versions/${first}/drift`).expect(404);
    expect(body.code).toBe('NO_BASELINE');
    await api('post', `/versions/${first}/publish`).expect(200);
  });

  it('reports what a new import adds, removes and changes', async () => {
    const changed = await imported(`services:
  api:
    image: example/api:2
    depends_on: [db, cache]
  cache:
    image: redis:7
`);
    const { body } = await api('get', `/versions/${changed}/drift`).expect(200);
    expect(body).toMatchObject({ baselineNumber: 1, inSync: false });
    const labels = (items: { label: string }[]) => items.map((i) => i.label);
    expect(labels(body.added)).toContain('cache');
    expect(labels(body.removed)).toContain('db');
  });
});
