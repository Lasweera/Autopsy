import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

type Method = 'get' | 'post' | 'patch' | 'delete';

describe('Workspace members (e2e)', () => {
  let app: INestApplication<App>;

  const api = (method: Method, path: string, token?: string) => {
    const test = request(app.getHttpServer())[method](`/api/v1${path}`);
    return token ? test.set('Authorization', `Bearer ${token}`) : test;
  };

  const register = async () => {
    const email = `${randomUUID()}@example.test`;
    const { body } = await api('post', '/auth/register')
      .send({ email, password: 'test-only-passphrase' })
      .expect(201);
    return { email, token: body.token, workspaceId: body.workspaceId };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('gives each role what it should, and always keeps an owner', async () => {
    const owner = await register();
    const admin = await register();
    const viewer = await register();
    const members = `/workspaces/${owner.workspaceId}/members`;
    const add = (email: string, role: string, as = owner.token) =>
      api('post', members, as).send({ email, role });

    await add(admin.email.toUpperCase(), 'ADMIN').expect(201);
    await add(admin.email, 'ADMIN').expect(409);
    await add(`${randomUUID()}@example.test`, 'VIEWER').expect(422);
    await add(viewer.email, 'VIEWER', admin.token).expect(201);

    const listed = (await api('get', members, viewer.token).expect(200)).body;
    const userId = (email: string) =>
      listed.find((m: { email: string }) => m.email === email).userId;
    const member = (email: string) => `${members}/${userId(email)}`;

    // A viewer reads but changes nothing.
    await add((await register()).email, 'VIEWER', viewer.token).expect(403);
    await api('post', '/projects', viewer.token)
      .send({ workspaceId: owner.workspaceId, name: 'No' })
      .expect(403);
    await api('delete', member(admin.email), viewer.token).expect(403);

    // An administrator cannot touch owners or make more of them.
    await add((await register()).email, 'OWNER', admin.token).expect(403);
    await api('patch', member(viewer.email), admin.token)
      .send({ role: 'ADMIN' })
      .expect(403);
    await api('delete', member(owner.email), admin.token).expect(403);

    // The only owner can neither step down nor leave.
    await api('patch', member(owner.email), owner.token)
      .send({ role: 'ADMIN' })
      .expect(409);
    await api('delete', member(owner.email), owner.token).expect(409);

    await api('patch', member(admin.email), owner.token)
      .send({ role: 'OWNER' })
      .expect(200);
    await api('delete', member(owner.email), owner.token).expect(204);
    await api('get', members, owner.token).expect(404);

    // Anyone may leave.
    await api('delete', member(viewer.email), viewer.token).expect(204);
    await api('get', members, viewer.token).expect(404);
  });
});
