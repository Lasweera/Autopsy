import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { Mailer, type Mail } from '../src/modules/identity/mailer.js';

// The settings are read when the app module is imported.
vi.hoisted(() => {
  process.env.REQUIRE_CONFIRMED_EMAIL = 'on';
});

describe('Collector tokens need a confirmed email when asked (e2e)', () => {
  let app: INestApplication<App>;
  const sent: Mail[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue({ send: (mail: Mail) => void sent.push(mail) })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('refuses until the address is confirmed, then allows', async () => {
    const server = app.getHttpServer();
    const { body: account } = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: `${randomUUID()}@example.test`,
        password: 'test-only-passphrase',
      })
      .expect(201);
    const auth = { Authorization: `Bearer ${account.token}` };
    const { body: project } = await request(server)
      .post('/api/v1/projects')
      .set(auth)
      .send({ workspaceId: account.workspaceId, name: 'Gated' })
      .expect(201);
    const path = `/api/v1/projects/${project.id}/collector-tokens`;

    const { body } = await request(server)
      .post(path)
      .set(auth)
      .send({ label: 'otel' })
      .expect(403);
    expect(body.code).toBe('EMAIL_NOT_CONFIRMED');

    await request(server)
      .post('/api/v1/auth/email-verification/request')
      .set(auth)
      .expect(204);
    const code = /\n\n(\S{20,})(?:\n|$)/.exec(sent.at(-1)!.text)![1];
    await request(server)
      .post('/api/v1/auth/email-verification/confirm')
      .send({ code })
      .expect(204);

    await request(server)
      .post(path)
      .set(auth)
      .send({ label: 'otel' })
      .expect(201);
  });
});
