import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { contentHash } from '@autopsy/domain';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';

interface Account {
  token: string;
  workspaceId: string;
  email: string;
}

const PASSWORD = 'test-only-passphrase';

describe('Projects, versions and graph (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: Account;
  let outsider: Account;
  let viewer: Account;
  let projectId: string;
  let draftId: string;
  let publishedId: string;
  const api = randomUUID();
  const db = randomUUID();
  const edgeId = randomUUID();

  const http = (account?: Account) => {
    const send = (
      method: 'get' | 'post' | 'patch' | 'put' | 'delete',
      path: string,
    ) => {
      const test = request(app.getHttpServer())[method](`/api/v1${path}`);
      return account
        ? test.set('Authorization', `Bearer ${account.token}`)
        : test;
    };
    return {
      get: (path: string) => send('get', path),
      post: (path: string) => send('post', path),
      patch: (path: string) => send('patch', path),
      put: (path: string) => send('put', path),
      delete: (path: string) => send('delete', path),
    };
  };

  const register = async (): Promise<Account> => {
    const email = `${randomUUID()}@example.test`;
    const { body } = await http()
      .post('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    return { ...body, email };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    owner = await register();
    outsider = await register();
    viewer = await register();
    const { userId } = await prisma.session.findFirstOrThrow({
      where: { user: { email: viewer.email } },
    });
    await prisma.workspaceMember.create({
      data: { workspaceId: owner.workspaceId, userId, role: 'VIEWER' },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs against the test database', async () => {
    const [row] = await prisma.$queryRaw<
      { name: string }[]
    >`SELECT current_database() AS name`;
    expect(row.name).toMatch(/_test$/);
  });

  it('requires a session', async () => {
    await http().get('/projects').expect(401);
    await http({ ...owner, token: 'nonsense' })
      .get('/projects')
      .expect(401);
  });

  it('rejects weak passwords, duplicates and unknown fields', async () => {
    await http()
      .post('/auth/register')
      .send({ email: 'a@example.test', password: 'short' })
      .expect(400);
    await http()
      .post('/auth/register')
      .send({ email: owner.email.toUpperCase(), password: PASSWORD })
      .expect(409);
    await http(owner)
      .post('/projects')
      .send({ workspaceId: owner.workspaceId, name: 'x', ownerId: 'y' })
      .expect(400);
  });

  it('creates and retrieves a project', async () => {
    const body = { workspaceId: owner.workspaceId, name: 'Payments' };
    const created = await http(owner).post('/projects').send(body).expect(201);
    projectId = created.body.id;
    await http(owner).post('/projects').send(body).expect(409);
    const read = await http(owner).get(`/projects/${projectId}`).expect(200);
    expect(read.body.name).toBe('Payments');
  });

  it('allows one draft per project', async () => {
    const path = `/projects/${projectId}/versions`;
    const draft = await http(owner).post(path).send({}).expect(201);
    draftId = draft.body.id;
    const second = await http(owner).post(path).send({}).expect(409);
    expect(second.body.code).toBe('DRAFT_EXISTS');
  });

  it('adds typed nodes and edges and refuses invalid ones', async () => {
    const nodes = `/versions/${draftId}/nodes`;
    const edges = `/versions/${draftId}/edges`;
    await http(owner)
      .post(nodes)
      .send({ id: api, name: 'API', type: 'BACKEND' })
      .expect(201);
    await http(owner)
      .post(nodes)
      .send({ id: db, name: 'Ledger', type: 'DATABASE' })
      .expect(201);
    await http(owner)
      .post(nodes)
      .send({ name: 'Bad', type: 'TOASTER' })
      .expect(400);
    await http(owner)
      .post(edges)
      .send({
        id: edgeId,
        sourceNodeId: api,
        targetNodeId: db,
        type: 'DATA_ACCESS',
      })
      .expect(201);

    const link = { sourceNodeId: api, type: 'SYNC_DEPENDENCY' };
    await http(owner)
      .post(edges)
      .send({ ...link, targetNodeId: randomUUID() })
      .expect(400);
    await http(owner)
      .post(edges)
      .send({ ...link, targetNodeId: api })
      .expect(400);
    // A person cannot claim something was observed.
    await http(owner)
      .post(edges)
      .send({ ...link, targetNodeId: db, verificationStatus: 'OBSERVED' })
      .expect(400);
  });

  it('updates elements and protects connected nodes', async () => {
    const node = await http(owner)
      .patch(`/versions/${draftId}/nodes/${db}`)
      .send({ criticality: 'CRITICAL' })
      .expect(200);
    expect(node.body).toMatchObject({
      name: 'Ledger',
      criticality: 'CRITICAL',
    });
    const edge = await http(owner)
      .patch(`/versions/${draftId}/edges/${edgeId}`)
      .send({ confidence: { value: 0.8, reason: 'design review' } })
      .expect(200);
    expect(edge.body.confidence.value).toBe(0.8);
    const refused = await http(owner)
      .delete(`/versions/${draftId}/nodes/${db}`)
      .expect(409);
    expect(refused.body.edgeIds).toEqual([edgeId]);
  });

  it('hides everything from another workspace', async () => {
    const other = http(outsider);
    await other.get(`/projects/${projectId}`).expect(404);
    await other.patch(`/projects/${projectId}`).send({ name: 'z' }).expect(404);
    await other.get(`/projects/${projectId}/versions`).expect(404);
    await other.post(`/projects/${projectId}/versions`).send({}).expect(404);
    await other.get(`/versions/${draftId}/graph`).expect(404);
    await other.get(`/versions/${draftId}/diagnostics`).expect(404);
    await other.post(`/versions/${draftId}/publish`).expect(404);
    await other.delete(`/versions/${draftId}`).expect(404);
    await other
      .post(`/versions/${draftId}/nodes`)
      .send({ name: 'x', type: 'OTHER' })
      .expect(404);
    await other.delete(`/versions/${draftId}/edges/${edgeId}`).expect(404);
    await other
      .post('/projects')
      .send({ workspaceId: owner.workspaceId, name: 'Intrusion' })
      .expect(404);
    const list = await other
      .get(`/projects?workspaceId=${owner.workspaceId}`)
      .expect(200);
    expect(list.body).toEqual([]);
  });

  it('lets a viewer read but not change', async () => {
    const read = http(viewer);
    await read.get(`/versions/${draftId}/graph`).expect(200);
    await read
      .post(`/versions/${draftId}/nodes`)
      .send({ name: 'x', type: 'OTHER' })
      .expect(403);
    await read.post(`/versions/${draftId}/publish`).expect(403);
  });

  it('publishes a snapshot with a reproducible hash', async () => {
    const published = await http(owner)
      .post(`/versions/${draftId}/publish`)
      .expect(200);
    publishedId = draftId;
    expect(published.body).toMatchObject({ number: 1, status: 'PUBLISHED' });
    const { body } = await http(owner)
      .get(`/versions/${publishedId}/graph`)
      .expect(200);
    expect(body.nodes).toHaveLength(2);
    expect(contentHash(body)).toBe(published.body.contentHash);
  });

  it('keeps published versions immutable, in the API and database', async () => {
    const response = await http(owner)
      .patch(`/versions/${publishedId}/nodes/${db}`)
      .send({ name: 'Changed' })
      .expect(409);
    expect(response.body.code).toBe('VERSION_IMMUTABLE');
    await http(owner).delete(`/versions/${publishedId}`).expect(409);

    const where = { versionId: publishedId };
    await expect(
      prisma.architectureNode.updateMany({ where, data: { name: 'x' } }),
    ).rejects.toThrow('immutable');
    await expect(prisma.architectureEdge.deleteMany({ where })).rejects.toThrow(
      'immutable',
    );
    await expect(
      prisma.architectureVersion.update({
        where: { id: publishedId },
        data: { contentHash: 'forged' },
      }),
    ).rejects.toThrow('immutable');
  });

  it('copies a published version into a new draft', async () => {
    const path = `/projects/${projectId}/versions`;
    const draft = await http(owner)
      .post(path)
      .send({ fromVersionId: publishedId })
      .expect(201);
    const id = draft.body.id;
    await http(owner).delete(`/versions/${id}/edges/${edgeId}`).expect(204);
    await http(owner).delete(`/versions/${id}/nodes/${db}`).expect(204);
    const original = await http(owner)
      .get(`/versions/${publishedId}/graph`)
      .expect(200);
    expect(original.body.edges).toHaveLength(1);
    await http(owner).delete(`/versions/${id}`).expect(204);
  });

  it('investigates a published version reproducibly', async () => {
    const path = `/versions/${publishedId}/investigations`;
    const run = await http(owner).post(path).send({}).expect(201);
    const again = await http(owner).post(path).send({}).expect(201);
    expect(again.body.resultHash).toBe(run.body.resultHash);
    // The single point of failure, and no declared way to recover it.
    expect(run.body.findingCount).toBe(2);

    const id = run.body.id;
    const summary = await http(viewer).get(`/investigations/${id}`).expect(200);
    expect(summary.body.findingsBySeverity).toEqual({ CRITICAL: 1, HIGH: 1 });
    const { body } = await http(viewer)
      .get(`/investigations/${id}/findings`)
      .expect(200);
    expect(body[0]).toMatchObject({
      ruleId: 'AA-SPOF-001',
      ruleVersion: 1,
      edgeIds: [edgeId],
      evidence: [{ edgeId, verificationStatus: 'DECLARED' }],
      confidence: { value: 0.8 },
    });

    const impact = await http(viewer)
      .get(`/versions/${publishedId}/impact?nodeId=${db}`)
      .expect(200);
    expect(impact.body.impacted).toMatchObject([
      { nodeId: api, effect: 'UNAVAILABLE', pathNodeIds: [db, api] },
    ]);

    await http(viewer).post(path).send({}).expect(403);
    await http(outsider).post(path).send({}).expect(404);
    await http(outsider).get(`/investigations/${id}`).expect(404);
    await http(outsider).get(`/investigations/${id}/findings`).expect(404);
    await http(outsider)
      .get(`/versions/${publishedId}/impact?nodeId=${db}`)
      .expect(404);
  });

  it('refuses to investigate a draft', async () => {
    const draft = await http(owner)
      .post(`/projects/${projectId}/versions`)
      .send({ fromVersionId: publishedId })
      .expect(201);
    await http(owner)
      .post(`/versions/${draft.body.id}/investigations`)
      .send({})
      .expect(409);
    await http(owner).delete(`/versions/${draft.body.id}`).expect(204);
  });

  it('saves canvas positions without touching the snapshot', async () => {
    const path = `/versions/${publishedId}/layout`;
    const graph = `/versions/${publishedId}/graph`;
    const before = await http(owner).get(graph).expect(200);
    const save = (positions: object, account = owner) =>
      http(account).put(path).send({ positions });

    await save({ [api]: { x: -1, y: 0 } }).expect(400);
    await save({ [api]: { x: 10, y: 20 } }).expect(204);
    await save({ [db]: { x: 30, y: 40 } }).expect(204);
    await save({}, viewer).expect(403);
    await save({}, outsider).expect(404);
    await http(outsider).get(path).expect(404);

    const stored = await http(viewer).get(path).expect(200);
    expect(stored.body.positions).toEqual({
      [api]: { x: 10, y: 20 },
      [db]: { x: 30, y: 40 },
    });
    const after = await http(owner).get(graph).expect(200);
    expect(after.body).toEqual(before.body);
  });

  it('requires evidence before a relationship is verified', async () => {
    const draft = await http(owner)
      .post(`/projects/${projectId}/versions`)
      .send({ fromVersionId: publishedId });
    // A draft may be left over from an earlier step.
    const id = draft.body.id ?? draft.body.versionId;
    const edge = `/versions/${id}/edges/${edgeId}`;
    const ledger = `/versions/${id}/evidence`;
    const verify = () =>
      http(owner).patch(edge).send({ verificationStatus: 'VERIFIED' });
    const record = (body: object, account = owner) =>
      http(account).post(ledger).send(body);
    const entry = {
      elementId: edgeId,
      kind: 'REVIEW',
      stance: 'CONTRADICTS',
      summary: 'Seen in the connection settings',
    };

    await verify().expect(422);
    await record(entry).expect(201);
    await verify().expect(422);
    await record({ ...entry, elementId: randomUUID() }).expect(404);
    await record(entry, viewer).expect(403);
    await record(entry, outsider).expect(404);
    await http(outsider).get(ledger).expect(404);

    const support = await record({ ...entry, stance: 'SUPPORTS' }).expect(201);
    await verify().expect(200);
    const retire = `/evidence/${support.body.id}/retire`;
    await http(outsider).post(retire).expect(404);
    await http(viewer).post(retire).expect(403);
    await http(owner).post(retire).expect(200);
    const refused = await http(owner).post(`/versions/${id}/publish`);
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toContain('VERIFIED_WITHOUT_EVIDENCE');

    const changed = await http(owner)
      .patch(edge)
      .send({ type: 'TRUSTS' })
      .expect(200);
    expect(changed.body.verificationStatus).toBe('DECLARED');
    const listed = await http(viewer).get(ledger).expect(200);
    expect(listed.body).toHaveLength(2);
    await http(owner).delete(`/versions/${id}`).expect(204);
  });

  it('exports an investigation report to members only', async () => {
    const run = await http(owner)
      .post(`/versions/${publishedId}/investigations`)
      .send({})
      .expect(201);
    const path = `/investigations/${run.body.id}/report`;
    const report = await http(viewer).get(path).expect(200);
    expect(report.body.markdown).toContain(run.body.snapshotHash);
    expect(report.body.fileName).toMatch(/\.md$/);
    await http(outsider).get(path).expect(404);
  });

  it('keeps assumptions and decisions, and reports them', async () => {
    const graph = await http(owner)
      .get(`/versions/${publishedId}/graph`)
      .expect(200);
    const belief = {
      elementIds: [graph.body.nodes[0].id],
      statement: 'Failover takes under a minute',
      rationale: 'Vendor claim',
      owner: 'Platform team',
      confidence: 'LOW',
      reviewDate: '2020-01-01',
    };
    const beliefs = `/versions/${publishedId}/assumptions`;
    await http(viewer).post(beliefs).send(belief).expect(403);
    await http(owner)
      .post(beliefs)
      .send({ ...belief, elementIds: [randomUUID()] })
      .expect(404);
    await http(owner)
      .post(beliefs)
      .send({ ...belief, reviewDate: 'soon' })
      .expect(400);
    const assumption = await http(owner).post(beliefs).send(belief).expect(201);
    expect(assumption.body.elementLabels).toEqual([graph.body.nodes[0].name]);
    const review = `/assumptions/${assumption.body.id}`;
    await http(owner).patch(review).send({}).expect(400);
    await http(owner).patch(review).send({ statement: 'x' }).expect(400);

    const decisions = `/projects/${projectId}/decisions`;
    const input = {
      title: 'Keep one database',
      context: 'Small load',
      decision: 'No replica yet',
      consequences: 'An outage stops orders',
      reviewCondition: 'Orders double',
      alternatives: [{ name: 'Add a replica', reason: 'Cost' }],
      assumptionIds: [assumption.body.id],
    };
    await http(viewer).post(decisions).send(input).expect(403);
    await http(owner)
      .post(decisions)
      .send({ ...input, evidenceIds: [randomUUID()] })
      .expect(422);
    const first = await http(owner).post(decisions).send(input).expect(201);
    const second = await http(owner).post(decisions).send(input).expect(201);
    const set = (id: string, body: object) =>
      http(owner).patch(`/decisions/${id}`).send(body);
    const supersede = {
      status: 'SUPERSEDED',
      supersededById: second.body.id,
    };
    // Only an accepted decision can be replaced, and only by an accepted one.
    await set(first.body.id, supersede).expect(422);
    await set(first.body.id, { status: 'ACCEPTED' }).expect(200);
    await set(first.body.id, { status: 'REJECTED' }).expect(409);
    await set(second.body.id, { status: 'ACCEPTED' }).expect(200);
    await set(first.body.id, supersede).expect(200);

    const report = await http(viewer)
      .get(`/decisions/${first.body.id}/report`)
      .expect(200);
    expect(report.body.markdown).toContain('SUPERSEDED by "Keep one database"');
    expect(report.body.markdown).toContain('Failover takes under a minute');
    expect(report.body.markdown).toContain('OVERDUE');
  });

  it('records an audit trail', async () => {
    const events = await prisma.auditEvent.findMany({
      where: { targetId: publishedId },
    });
    expect(events.map((e) => e.action)).toContain('version.publish');
  });

  it('revokes a session on logout', async () => {
    await http(outsider).post('/auth/logout').expect(204);
    await http(outsider).get('/projects').expect(401);
  });

  it('rate limits sign-in attempts', async () => {
    const attempt = () =>
      http()
        .post('/auth/login')
        .send({ email: owner.email, password: 'wrong' });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt()).status);
    expect(statuses[0]).toBe(401);
    expect(statuses.at(-1)).toBe(429);
  });
});
