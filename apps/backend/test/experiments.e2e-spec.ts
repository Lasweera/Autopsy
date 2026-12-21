import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';

// The settings are read when the app module is imported.
vi.hoisted(() => {
  process.env.EXPERIMENTS = 'on';
});

const PASSWORD = 'test-only-passphrase';

describe('Experiments (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: { token: string; workspaceId: string };
  let colleague: { token: string; email: string };
  let versionId: string;
  let projectId: string;
  let edgeId: string;

  const as = (token: string) => ({
    get: (path: string) =>
      request(app.getHttpServer())
        .get(`/api/v1${path}`)
        .set('Authorization', `Bearer ${token}`),
    post: (path: string, body: object = {}) =>
      request(app.getHttpServer())
        .post(`/api/v1${path}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
  });
  const register = async () => {
    const email = `${randomUUID()}@example.test`;
    const { body } = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    return {
      token: body.token as string,
      workspaceId: body.workspaceId,
      email,
    };
  };
  const draft = (extra: object = {}) =>
    as(owner.token).post(`/versions/${versionId}/experiments`, {
      edgeId,
      template: 'STOP_DEPENDENCY',
      parameters: { requests: 10, timeoutMs: 500 },
      ...extra,
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    owner = await register();
    colleague = await register();

    const o = as(owner.token);
    projectId = (
      await o.post('/projects', {
        workspaceId: owner.workspaceId,
        name: 'Measured',
      })
    ).body.id;
    versionId = (await o.post(`/projects/${projectId}/versions`)).body.id;
    const node = async (name: string, type: string) =>
      (await o.post(`/versions/${versionId}/nodes`, { name, type })).body.id;
    const web = await node('web', 'BACKEND');
    const db = await node('ledger', 'DATABASE');
    edgeId = (
      await o.post(`/versions/${versionId}/edges`, {
        sourceNodeId: web,
        targetNodeId: db,
        type: 'DATA_ACCESS',
      })
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses until the version is published', async () => {
    const { body } = await draft().expect(409);
    expect(body.code).toBe('VERSION_NOT_PUBLISHED');
    await as(owner.token).post(`/versions/${versionId}/publish`).expect(200);
  });

  it('refuses anything that is not a listed template with limited numbers', async () => {
    for (const bad of [
      { template: 'RUN_COMMAND' },
      { parameters: { requests: 5000 } },
      { parameters: { command: 'id' } },
      { image: 'alpine' },
      { edgeId: randomUUID() },
    ]) {
      const { status } = await draft(bad);
      expect(status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
    }
    const { body } = await draft({ template: 'ADD_LATENCY' }).expect(409);
    expect(body.code).toBe('NEEDS_LATENCY');
  });

  it('keeps a plan, compared with what the model says, until someone approves', async () => {
    const { body } = await draft().expect(201);
    expect(body.status).toBe('DRAFT');
    expect(body.plan.prediction).toBe('UNAVAILABLE');
    expect(body.plan.steps.length).toBeGreaterThan(4);
    expect(body.plan.limits.network).toMatch(/no outbound/);
    expect(body.plan.notice).toMatch(/not your software/);
    const list = await as(owner.token)
      .get(`/projects/${projectId}/experiments`)
      .expect(200);
    expect(list.body.map((e: { id: string }) => e.id)).toContain(body.id);
  });

  it('lets someone working alone approve their own, and records that', async () => {
    const { body } = await draft().expect(201);
    const approved = await as(owner.token)
      .post(`/experiments/${body.id}/approve`)
      .expect(200);
    expect(approved.body).toMatchObject({
      status: 'QUEUED',
      selfApproved: true,
    });
    // Nothing runs here: the runner is another process, and is off.
    await as(owner.token).post(`/experiments/${body.id}/approve`).expect(409);
    const cancelled = await as(owner.token)
      .post(`/experiments/${body.id}/cancel`)
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    const audited = await prisma.auditEvent.findMany({
      where: { targetId: body.id },
    });
    expect(audited.map((a) => a.action).sort()).toEqual([
      'experiment.approve',
      'experiment.cancel',
      'experiment.request',
    ]);
  });

  it('needs a different administrator once there are two members', async () => {
    await as(owner.token)
      .post(`/workspaces/${owner.workspaceId}/members`, {
        email: colleague.email,
        role: 'ADMIN',
      })
      .expect(201);
    const { body } = await draft().expect(201);
    await as(owner.token).post(`/experiments/${body.id}/approve`).expect(403);
    const approved = await as(colleague.token)
      .post(`/experiments/${body.id}/approve`)
      .expect(200);
    expect(approved.body).toMatchObject({
      status: 'QUEUED',
      selfApproved: false,
    });

    const other = await draft().expect(201);
    const rejected = await as(colleague.token)
      .post(`/experiments/${other.body.id}/reject`)
      .expect(200);
    expect(rejected.body.status).toBe('REJECTED');
  });

  it('does not let an editor approve', async () => {
    const editor = await register();
    await as(owner.token)
      .post(`/workspaces/${owner.workspaceId}/members`, {
        email: editor.email,
        role: 'EDITOR',
      })
      .expect(201);
    const { body } = await draft().expect(201);
    await as(editor.token).post(`/experiments/${body.id}/approve`).expect(403);
  });
});
