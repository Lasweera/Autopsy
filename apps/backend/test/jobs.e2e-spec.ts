import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('Jobs and paging (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let versionId: string;
  let projectId: string;

  const api = (method: 'get' | 'post', path: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`);
  const queue = (key?: string) => {
    const test = api('post', `/versions/${versionId}/investigation-jobs`);
    return (key ? test.set('Idempotency-Key', key) : test).send({});
  };
  const settled = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const { body } = await api('get', `/jobs/${id}`).expect(200);
      if (!['QUEUED', 'RUNNING'].includes(body.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('The job did not finish');
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const { body: account } = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `${randomUUID()}@example.test`,
        password: 'test-only-passphrase',
      })
      .expect(201);
    token = account.token;
    projectId = (
      await api('post', '/projects')
        .send({ workspaceId: account.workspaceId, name: 'Queued' })
        .expect(201)
    ).body.id;
    versionId = (
      await api('post', `/projects/${projectId}/versions`).send({}).expect(201)
    ).body.id;
    await api('post', `/versions/${versionId}/nodes`)
      .send({ name: 'api', type: 'BACKEND' })
      .expect(201);
    await api('post', `/versions/${versionId}/publish`).expect(200);
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs a queued investigation once', async () => {
    const first = await queue('same').expect(202);
    const second = await queue('same').expect(202);
    expect(second.body.id).toBe(first.body.id);

    const job = await settled(first.body.id);
    expect(job).toMatchObject({ status: 'SUCCEEDED', progress: 100 });
    await api('get', `/investigations/${job.resultId}`).expect(200);
    await api('post', `/jobs/${job.id}/cancel`).expect(409);
    const stream = await api('get', `/jobs/${job.id}/events`).expect(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.text).toContain('"status":"SUCCEEDED"');
  });

  it('takes up a job whose worker disappeared, and can cancel one', async () => {
    const data = {
      type: 'INVESTIGATION',
      versionId,
      createdById: (await prisma.job.findFirstOrThrow({ where: { versionId } }))
        .createdById,
      payload: {},
    };
    const abandoned = await prisma.job.create({
      data: {
        ...data,
        status: 'RUNNING',
        attempts: 1,
        lockedBy: 'gone',
        leaseExpiresAt: new Date(Date.now() - 1000),
      },
    });
    expect(await settled(abandoned.id)).toMatchObject({
      status: 'SUCCEEDED',
      attempts: 2,
    });

    const waiting = await prisma.job.create({
      data: { ...data, availableAt: new Date(Date.now() + 60_000) },
    });
    const { body } = await api('post', `/jobs/${waiting.id}/cancel`).expect(
      200,
    );
    expect(body.status).toBe('CANCELLED');
  });

  it('refuses a job whose creator has no access when it runs', async () => {
    const email = `${randomUUID()}@example.test`;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'test-only-passphrase',
      })
      .expect(201);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
    });
    const job = await prisma.job.create({
      data: {
        type: 'INVESTIGATION',
        versionId,
        createdById: user.id,
        payload: {},
      },
    });
    let status = job.status;
    for (let i = 0; i < 100 && ['QUEUED', 'RUNNING'].includes(status); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      ({ status } = await prisma.job.findUniqueOrThrow({
        where: { id: job.id },
      }));
    }
    expect(status).toBe('FAILED');
    expect(await prisma.investigation.count({ where: { jobId: job.id } })).toBe(
      0,
    );
  });

  it('pages a list', async () => {
    const path = `/versions/${versionId}/investigations`;
    const all = (await api('get', path).expect(200)).body;
    expect(all.length).toBeGreaterThan(1);
    const one = (await api('get', `${path}?limit=1&offset=1`).expect(200)).body;
    expect(one).toHaveLength(1);
    expect(one[0].id).toBe(all[1].id);
    await api('get', `${path}?limit=51`).expect(400);
    await api('get', `/projects/${projectId}/versions?limit=0`).expect(400);
  });
});
