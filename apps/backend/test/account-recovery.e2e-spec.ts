import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { Mailer, type Mail } from '../src/modules/identity/mailer.js';

const PASSWORD = 'test-only-passphrase';

describe('Password reset and email verification (e2e)', () => {
  let app: INestApplication<App>;
  const sent: Mail[] = [];
  const api = (path: string) =>
    request(app.getHttpServer()).post(`/api/v1${path}`);
  const codeIn = (mail: Mail) => /\n\n(\S{20,})(?:\n|$)/.exec(mail.text)![1]!;
  const account = async () => {
    const email = `${randomUUID()}@example.test`;
    const { body } = await api('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    return { email, token: body.token as string };
  };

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
  beforeEach(() => {
    sent.length = 0;
  });

  it('answers the same for an unknown address, and sends nothing', async () => {
    await api('/auth/password-reset/request')
      .send({ email: `${randomUUID()}@example.test` })
      .expect(204);
    expect(sent).toHaveLength(0);
  });

  it('resets once, signs everything out, and the old password stops working', async () => {
    const { email, token } = await account();
    await api('/auth/password-reset/request').send({ email }).expect(204);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(email);
    const code = codeIn(sent[0]!);

    const next = 'a-brand-new-passphrase';
    await api('/auth/password-reset/confirm')
      .send({ code, newPassword: next })
      .expect(204);
    await api('/auth/password-reset/confirm')
      .send({ code, newPassword: next })
      .expect(400);
    await api('/auth/login').send({ email, password: PASSWORD }).expect(401);
    await api('/auth/login').send({ email, password: next }).expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('honours only the newest code, and refuses a weak new password', async () => {
    const { email } = await account();
    await api('/auth/password-reset/request').send({ email }).expect(204);
    await api('/auth/password-reset/request').send({ email }).expect(204);
    const [older, newer] = sent.map(codeIn);
    await api('/auth/password-reset/confirm')
      .send({ code: older, newPassword: 'another-long-passphrase' })
      .expect(400);
    await api('/auth/password-reset/confirm')
      .send({ code: newer, newPassword: 'short' })
      .expect(400);
    await api('/auth/password-reset/confirm')
      .send({ code: newer, newPassword: 'another-long-passphrase' })
      .expect(204);
  });

  it('confirms an address with a mailed code', async () => {
    const { token } = await account();
    const as = (method: 'get' | 'post', path: string) =>
      request(app.getHttpServer())
        [method](`/api/v1${path}`)
        .set('Authorization', `Bearer ${token}`);
    expect((await as('get', '/auth/me').expect(200)).body.emailVerified).toBe(
      false,
    );
    await as('post', '/auth/email-verification/request').expect(204);
    await api('/auth/email-verification/confirm')
      .send({ code: 'not-a-real-code-at-all' })
      .expect(400);
    await api('/auth/email-verification/confirm')
      .send({ code: codeIn(sent[0]!) })
      .expect(204);
    expect((await as('get', '/auth/me').expect(200)).body.emailVerified).toBe(
      true,
    );
    // A reset code is not a verification code.
    await as('post', '/auth/email-verification/request').expect(204);
    expect(sent).toHaveLength(1);
  });
});
