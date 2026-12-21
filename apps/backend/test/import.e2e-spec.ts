import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { parseIsolated } from '@autopsy/import-engine';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';

const fixture = readFileSync(
  resolve(import.meta.dirname, '../../../fixtures/fintech/compose.yaml'),
  'utf8',
);
const file = { format: 'COMPOSE', fileName: 'compose.yaml', content: fixture };

describe('Compose import to investigation (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let outsider: string;
  let projectId: string;
  let importId: string;
  let versionId: string;

  const server = () => app.getHttpServer();
  const auth = (bearer = token) => ({ Authorization: `Bearer ${bearer}` });
  const post = (path: string, body: object = {}, bearer = token) =>
    request(server()).post(`/api/v1${path}`).set(auth(bearer)).send(body);
  const get = (path: string, bearer = token) =>
    request(server()).get(`/api/v1${path}`).set(auth(bearer));

  const register = async () => {
    const { body } = await request(server())
      .post('/api/v1/auth/register')
      .send({
        email: `${randomUUID()}@example.test`,
        password: 'test-only-passphrase',
      })
      .expect(201);
    return body as { token: string; workspaceId: string };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const owner = await register();
    token = owner.token;
    outsider = (await register()).token;
    const project = await post('/projects', {
      workspaceId: owner.workspaceId,
      name: 'Imported',
    }).expect(201);
    projectId = project.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses bad input and leaves nothing behind', async () => {
    const path = `/projects/${projectId}/imports`;
    await post(path, { ...file, fileName: '../../etc/passwd' }).expect(400);
    await post(path, { ...file, content: '#'.repeat(300_000) }).expect(400);
    const bad = await post(path, { ...file, content: 'just text' }).expect(422);
    expect(bad.body.code).toBe('NOT_COMPOSE');
    await post(path, file, outsider).expect(404);
    const versions = await get(`/projects/${projectId}/versions`).expect(200);
    expect(versions.body).toEqual([]);
  });

  it('accepts a file larger than the default body limit', async () => {
    const content = `${fixture}\n# ${'x'.repeat(200_000)}\n`;
    const path = `/projects/${projectId}/imports`;
    const big = await post(path, { ...file, content }).expect(201);
    await request(server())
      .delete(`/api/v1/versions/${big.body.versionId}`)
      .set(auth())
      .expect(204);
  });

  it('imports into a draft with diagnostics and no secrets', async () => {
    const path = `/projects/${projectId}/imports`;
    const imported = await post(path, file).expect(201);
    expect(imported.body).toMatchObject({
      nodeCount: 6,
      edgeCount: 6,
      parserVersion: 'compose-1.0.0',
    });
    expect(imported.body.diagnostics.length).toBeGreaterThan(0);
    importId = imported.body.id;
    versionId = imported.body.versionId;
    await post(path, file).expect(409);

    const graph = await get(`/versions/${versionId}/graph`).expect(200);
    const stored = JSON.stringify([graph.body, imported.body]);
    expect(stored).not.toContain('not-a-real-password');
    await get(`/imports/${importId}`).expect(200);
    await get(`/imports/${importId}`, outsider).expect(404);
  });

  it('publishes the reviewed draft and investigates it', async () => {
    await post(`/versions/${versionId}/publish`).expect(200);
    const run = await post(`/versions/${versionId}/investigations`).expect(201);
    const { body } = await get(
      `/investigations/${run.body.id}/findings`,
    ).expect(200);
    const titles = body.map((f: { title: string }) => f.title);
    expect(titles).toContain('Potential single point of failure: ledger-db');
    expect(titles).toContain('Shared dependency: ledger-db');
    const audit = await prisma.auditEvent.findMany({
      where: { targetId: importId },
    });
    expect(audit).toHaveLength(1);

    const runs = `/versions/${versionId}/investigations`;
    const imports = `/projects/${projectId}/imports`;
    expect((await get(runs).expect(200)).body).toHaveLength(1);
    expect((await get(imports).expect(200)).body[0].id).toBe(importId);
    await get(runs, outsider).expect(404);
    await get(imports, outsider).expect(404);
  });

  it('compares a scenario without changing its baseline', async () => {
    const graph = await get(`/versions/${versionId}/graph`).expect(200);
    const id = graph.body.nodes.find(
      (n: { name: string }) => n.name === 'ledger-db',
    ).id;
    const path = `/versions/${versionId}/scenarios`;
    const body = {
      name: 'Standby database',
      changes: [{ op: 'ADD_STANDBY', nodeId: id }],
      failure: { type: 'OUTAGE', nodeIds: [id] },
    };
    await post(path, { ...body, changes: [{ op: 'DROP' }] }).expect(400);
    const missing = { type: 'OUTAGE', nodeIds: [randomUUID()] };
    await post(path, { ...body, failure: missing }).expect(422);
    await post(path, body, outsider).expect(404);

    const scenario = await post(path, body).expect(201);
    const runs = `/scenarios/${scenario.body.id}/simulations`;
    const run = await post(runs).expect(201);
    const again = await post(runs).expect(201);
    expect(again.body.resultHash).toBe(run.body.resultHash);
    expect(run.body.result.label).toBe('SIMULATED');
    expect(run.body.result.baseline.affected).toHaveLength(3);
    expect(run.body.result.scenario.affected).toEqual([]);

    const report = await get(`/simulations/${run.body.id}/report`).expect(200);
    expect(report.body.markdown).toContain(graph.body.version.contentHash);
    expect(report.body.fileName).toMatch(/^scenario-.*\.md$/);
    expect((await get(path).expect(200)).body).toHaveLength(1);
    await get(`/simulations/${run.body.id}`, outsider).expect(404);
    await get(`/simulations/${run.body.id}/report`, outsider).expect(404);
    await post(runs, {}, outsider).expect(404);
    await post(`/scenarios/${scenario.body.id}/draft`, {}, outsider).expect(
      404,
    );

    const draft = await post(`/scenarios/${scenario.body.id}/draft`).expect(
      201,
    );
    const changed = await get(`/versions/${draft.body.id}/graph`).expect(200);
    const standby = (n: { id: string; properties: { standby?: boolean } }) =>
      n.id === id && n.properties.standby === true;
    expect(changed.body.nodes.some(standby)).toBe(true);
    const after = await get(`/versions/${versionId}/graph`).expect(200);
    expect(after.body).toEqual(graph.body);
  });

  it('imports Kubernetes manifests into a publishable draft', async () => {
    const owner = await register();
    const project = await post(
      '/projects',
      { workspaceId: owner.workspaceId, name: 'Cluster' },
      owner.token,
    ).expect(201);
    const manifests = {
      format: 'KUBERNETES',
      fileName: 'kubernetes.yaml',
      content: readFileSync(
        resolve(
          import.meta.dirname,
          '../../../fixtures/fintech/kubernetes.yaml',
        ),
        'utf8',
      ),
    };
    const path = `/projects/${project.body.id}/imports`;
    await post(path, { ...manifests, format: 'HELM' }, owner.token).expect(400);
    const imported = await post(path, manifests, owner.token).expect(201);
    expect(imported.body).toMatchObject({
      format: 'KUBERNETES',
      parserVersion: 'kubernetes-1.0.0',
      nodeCount: 4,
      edgeCount: 2,
    });
    await post(
      `/versions/${imported.body.versionId}/publish`,
      {},
      owner.token,
    ).expect(200);
  });

  it.each([
    ['TERRAFORM', 'main.tf', 3],
    ['OPENAPI', 'openapi.yaml', 2],
    ['AWS', 'aws.json', 6],
    ['CANONICAL', 'model.json', 2],
  ])('imports %s into a publishable draft', async (format, name, nodes) => {
    const owner = await register();
    const project = await post(
      '/projects',
      { workspaceId: owner.workspaceId, name: format },
      owner.token,
    ).expect(201);
    const content = readFileSync(
      resolve(import.meta.dirname, '../../../fixtures/fintech', name),
      'utf8',
    );
    const imported = await post(
      `/projects/${project.body.id}/imports`,
      { format, fileName: name, content },
      owner.token,
    ).expect(201);
    expect(imported.body).toMatchObject({ format, nodeCount: nodes });
    await post(
      `/versions/${imported.body.versionId}/publish`,
      {},
      owner.token,
    ).expect(200);
  });

  it('stops a parse that runs out of time', async () => {
    await expect(
      parseIsolated(
        'COMPOSE',
        fixture,
        { namespace: 'n', fileName: 'f', extractedAt: '2026-01-01' },
        1,
      ),
    ).rejects.toMatchObject({ code: 'PARSE_LIMIT' });
  });
});
