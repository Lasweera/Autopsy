import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Account {
  token: string;
  workspaceId: string;
  email: string;
}

const PASSWORD = 'test-only-passphrase';
const decision = {
  title: 'Keep one database',
  context: 'Small load',
  decision: 'No replica yet',
  consequences: 'An outage stops orders',
  reviewCondition: 'Orders double',
};
const PUBLIC = [
  'get /api/v1/health',
  'get /api/v1/health/ready',
  'post /api/v1/auth/register',
  'post /api/v1/auth/login',
  // Has its own token, and is absent without one.
  'get /api/v1/metrics',
  // Has its own collector token, and refuses without one.
  'post /api/v1/collector/v1/traces',
  // Answer the same for any address, and need a mailed code.
  'post /api/v1/auth/password-reset/request',
  'post /api/v1/auth/password-reset/confirm',
  'post /api/v1/auth/email-verification/confirm',
];

describe('Security (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: Account;
  let outsider: Account;
  let routes: { method: Method; path: string }[];
  const policy = {
    name: 'Two of everything',
    severity: 'LOW',
    rule: { kind: 'MINIMUM_REPLICAS', nodeType: 'DATABASE', minimum: 2 },
  };
  const ids: Record<string, string> = {};

  const send = (method: Method, url: string, account?: Account) => {
    const test = request(app.getHttpServer())[method](url);
    return account
      ? test.set('Authorization', `Bearer ${account.token}`)
      : test;
  };
  const api = (method: Method, path: string, account?: Account) =>
    send(method, `/api/v1${path}`, account);

  const register = async (): Promise<Account> => {
    const email = `${randomUUID()}@example.test`;
    const { body } = await api('post', '/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    return { ...body, email };
  };

  /** A project of the owner with one of everything that has an address. */
  const seed = async () => {
    const created = async (path: string, body: object) =>
      (await api('post', path, owner).send(body).expect(201)).body;
    ids.workspaceId = owner.workspaceId;
    ids.userId = randomUUID();
    ids.policyId = randomUUID();
    ids.reportId = randomUUID();
    ids.projectId = (
      await created('/projects', {
        workspaceId: owner.workspaceId,
        name: 'Private',
      })
    ).id;
    const imported = await created(`/projects/${ids.projectId}/imports`, {
      format: 'COMPOSE',
      fileName: 'compose.yaml',
      content:
        'services:\n  api:\n    image: node\n    depends_on: [db]\n  db:\n    image: postgres\n',
    });
    ids.importId = imported.id;
    ids.versionId = imported.versionId;
    const { body: graph } = await api(
      'get',
      `/versions/${ids.versionId}/graph`,
      owner,
    ).expect(200);
    ids.nodeId = graph.nodes[0].id;
    ids.edgeId = graph.edges[0].id;
    ids.evidenceId = (
      await created(`/versions/${ids.versionId}/evidence`, {
        elementId: ids.nodeId,
        kind: 'REVIEW',
        stance: 'SUPPORTS',
        summary: 'Seen',
      })
    ).id;
    ids.assumptionId = (
      await created(`/versions/${ids.versionId}/assumptions`, {
        elementIds: [ids.nodeId],
        statement: 'Restarts quickly',
        rationale: 'Small image',
        owner: 'Platform team',
        confidence: 'LOW',
        reviewDate: '2027-01-01',
      })
    ).id;
    ids.decisionId = (
      await created(`/projects/${ids.projectId}/decisions`, decision)
    ).id;
    await api('post', `/versions/${ids.versionId}/publish`, owner).expect(200);
    ids.investigationId = (
      await created(`/versions/${ids.versionId}/investigations`, {})
    ).id;
    ids.jobId = (
      await api('post', `/versions/${ids.versionId}/investigation-jobs`, owner)
        .send({})
        .expect(202)
    ).body.id;
    ids.scenarioId = (
      await created(`/versions/${ids.versionId}/scenarios`, {
        name: 'Loses a node',
        changes: [],
        failure: { type: 'OUTAGE', nodeIds: [ids.nodeId] },
      })
    ).id;
    ids.simulationId = (
      await created(`/scenarios/${ids.scenarioId}/simulations`, {})
    ).id;
    ids.tokenId = (
      await created(`/projects/${ids.projectId}/collector-tokens`, {
        label: 'ci',
      })
    ).id;
    // Experiments are off in tests, so the record is made directly.
    ids.experimentId = (
      await prisma.experiment.create({
        data: {
          projectId: ids.projectId!,
          versionId: ids.versionId!,
          edgeId: ids.edgeId!,
          template: 'STOP_DEPENDENCY',
          parameters: {},
          plan: {},
          requestedById: ids.userId!,
        },
      })
    ).id;
  };

  /** The real ID that stands in for a route parameter. */
  const fill = (path: string) =>
    path.replace(/:(\w+)/g, (_match, name: string, offset: number) => {
      const before = path.slice(0, offset).split('/').at(-2)!;
      const key = name === 'id' ? `${before.replace(/s$/, '')}Id` : name;
      const id = ids[key];
      if (!id) throw new Error(`No sample ID for ${path}`);
      return id;
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const { router } = app.getHttpAdapter().getInstance() as {
      router: {
        stack: {
          route?: { path: string; methods: Record<string, boolean> };
        }[];
      };
    };
    routes = router.stack.flatMap(({ route }) =>
      route
        ? Object.keys(route.methods).map((method) => ({
            method: method as Method,
            path: route.path,
          }))
        : [],
    );
    owner = await register();
    outsider = await register();
    await seed();
  });

  afterAll(async () => {
    await app.close();
  });

  it('needs a session on every route that is not listed as public', async () => {
    expect(routes.length).toBeGreaterThan(30);
    for (const { method, path } of routes) {
      if (PUBLIC.includes(`${method} ${path}`)) continue;
      const { status } = await send(method, fill(path));
      expect(status, `${method} ${path}`).toBe(401);
    }
  });

  it('hides every addressed resource from another account', async () => {
    const bodies: Record<string, object> = {
      'patch /api/v1/projects/:id': { name: 'Taken over' },
      'patch /api/v1/workspaces/:id': { name: 'Taken over' },
      'post /api/v1/workspaces/:id/members': {
        email: outsider.email,
        role: 'OWNER',
      },
      'patch /api/v1/workspaces/:id/members/:userId': { role: 'VIEWER' },
      'post /api/v1/projects/:projectId/imports': {
        format: 'COMPOSE',
        fileName: 'compose.yaml',
        content: 'services:\n  x: {}\n',
      },
      'put /api/v1/versions/:versionId/layout': { positions: {} },
      'post /api/v1/versions/:versionId/nodes': {
        name: 'x',
        type: 'BACKEND',
      },
      'post /api/v1/versions/:versionId/edges': {
        sourceNodeId: randomUUID(),
        targetNodeId: randomUUID(),
        type: 'SYNC_DEPENDENCY',
      },
      'post /api/v1/versions/:versionId/evidence': {
        elementId: randomUUID(),
        kind: 'REVIEW',
        stance: 'SUPPORTS',
        summary: 'x',
      },
      'post /api/v1/versions/:versionId/assumptions': {
        elementIds: [randomUUID()],
        statement: 'x',
        rationale: 'x',
        owner: 'x',
        confidence: 'LOW',
        reviewDate: '2027-01-01',
      },
      'patch /api/v1/assumptions/:id': { status: 'REJECTED' },
      'post /api/v1/projects/:projectId/decisions': decision,
      'post /api/v1/projects/:projectId/policies': policy,
      'post /api/v1/versions/:versionId/trace-evidence': { content: '{}' },
      'post /api/v1/investigations/:id/explanations': { key: 'x' },
      'post /api/v1/projects/:projectId/saved-reports': {
        kind: 'DECISION',
        targetId: randomUUID(),
      },
      'post /api/v1/decisions/:id/replays': { verdict: 'HOLDS', note: 'x' },
      'patch /api/v1/decisions/:id': { status: 'ACCEPTED' },
      'post /api/v1/projects/:projectId/collector-tokens': { label: 'x' },
      'post /api/v1/versions/:versionId/experiments': {
        edgeId: randomUUID(),
        template: 'STOP_DEPENDENCY',
      },
      'post /api/v1/versions/:versionId/scenarios': {
        name: 'x',
        changes: [],
        failure: { type: 'NONE' },
      },
    };
    const queries: Record<string, string> = {
      'get /api/v1/versions/:versionId/impact': `?nodeId=${randomUUID()}`,
    };
    for (const { method, path } of routes) {
      if (!path.includes(':')) continue;
      const route = `${method} ${path}`;
      const url = fill(path) + (queries[route] ?? '');
      const { status } = await send(method, url, outsider).send(
        bodies[route] ?? {},
      );
      expect(status, route).toBe(404);
    }
  });

  it("does not reach another account through a workspace ID or an element's ID", async () => {
    const query = `/projects?workspaceId=${owner.workspaceId}`;
    expect((await api('get', query, outsider).expect(200)).body).toEqual([]);
    await api('post', '/projects', outsider)
      .send({ workspaceId: owner.workspaceId, name: 'Planted' })
      .expect(404);

    const { body: project } = await api('post', '/projects', outsider)
      .send({ workspaceId: outsider.workspaceId, name: 'Own' })
      .expect(201);
    const { body: draft } = await api(
      'post',
      `/projects/${project.id}/versions`,
      outsider,
    )
      .send({})
      .expect(201);
    const { status } = await api(
      'post',
      `/versions/${draft.id}/evidence`,
      outsider,
    ).send({
      elementId: ids.nodeId,
      kind: 'REVIEW',
      stance: 'CONTRADICTS',
      summary: 'x',
    });
    expect([404, 422]).toContain(status);
    for (const cited of [
      { evidenceIds: [ids.evidenceId] },
      { assumptionIds: [ids.assumptionId] },
    ]) {
      await api('post', `/projects/${project.id}/decisions`, outsider)
        .send({ ...decision, ...cited })
        .expect(422);
    }
    await api('post', `/projects/${project.id}/versions`, outsider)
      .send({ fromVersionId: ids.versionId })
      .expect(404);
  });

  it('summarises a project and lists its reports', async () => {
    const path = `/projects/${ids.projectId}`;
    const { body } = await api('get', `${path}/overview`, owner).expect(200);
    expect(body).toMatchObject({
      name: 'Private',
      latestVersion: { components: 2, relationships: 1, unconfirmed: 1 },
      lastInvestigation: { versionNumber: 1 },
    });
    const reports = await api('get', `${path}/reports`, owner).expect(200);
    // A second investigation appears once the queued job has run.
    const kinds = reports.body.map((r: { kind: string }) => r.kind);
    expect([...new Set(kinds)].sort()).toEqual([
      'DECISION',
      'INVESTIGATION',
      'SCENARIO',
    ]);
    for (const report of reports.body as { path: string }[]) {
      await api('get', report.path, owner).expect(200);
    }
  });

  it('sends headers that stop framing, sniffing and caching', async () => {
    const { headers } = await api('get', '/health').expect(200);
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    });
    expect(headers['x-powered-by']).toBeUndefined();
  });

  it('labels each request, and hides metrics without their token', async () => {
    const { headers } = await api('get', '/health').set(
      'X-Request-Id',
      'bad id\twith spaces',
    );
    expect(headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const kept = await api('get', '/health').set('X-Request-Id', 'trace-12345');
    expect(kept.headers['x-request-id']).toBe('trace-12345');
    await api('get', '/metrics').expect(404);
    await api('get', '/metrics', owner).expect(404);
  });

  it('applies project policies to a run, and replays a decision', async () => {
    const project = `/projects/${ids.projectId}`;
    const rule = await api('post', `${project}/policies`, owner)
      .send(policy)
      .expect(201);
    ids.policyId = rule.body.id;
    const run = await api(
      'post',
      `/versions/${ids.versionId}/investigations`,
      owner,
    )
      .send({})
      .expect(201);
    expect(run.body.configuration.policies).toHaveLength(1);
    await api('delete', `${project}/policies/${ids.policyId}`, owner).expect(
      204,
    );
    const list = await api('get', `${project}/policies`, owner).expect(200);
    expect(list.body).toEqual([]);

    const made = await api('post', `${project}/decisions`, owner)
      .send(decision)
      .expect(201);
    const path = `/decisions/${made.body.id}`;
    const preview = await api('get', `${path}/replay`, owner).expect(200);
    expect(preview.body.currentVersion).toBeGreaterThan(0);
    await api('post', `${path}/replays`, owner)
      .send({ verdict: 'HOLDS', note: 'Still true', observations: {} })
      .expect(400);
    await api('post', `${path}/replays`, owner)
      .send({ verdict: 'REVISIT', note: 'Look again' })
      .expect(201);
    const replays = await api('get', `${path}/replays`, owner).expect(200);
    expect(replays.body).toMatchObject([{ verdict: 'REVISIT' }]);
  });

  it('changes a password and ends the other sessions', async () => {
    const account = await register();
    const login = (password: string) =>
      api('post', '/auth/login').send({ email: account.email, password });
    const other = (await login(PASSWORD).expect(200)).body;
    const next = 'another-test-passphrase';
    await api('post', '/auth/password', account)
      .send({ currentPassword: 'wrong', newPassword: next })
      .expect(403);
    await api('post', '/auth/password', account)
      .send({ currentPassword: PASSWORD, newPassword: next })
      .expect(204);
    await api('get', '/workspaces', other).expect(401);
    await api('get', '/workspaces', account).expect(200);
    await login(PASSWORD).expect(401);
    await api('post', '/auth/logout-all', account).expect(204);
    await api('get', '/workspaces', account).expect(401);
  });

  it('shows activity to administrators and alerts to members only', async () => {
    const events = await api(
      'get',
      `/workspaces/${ids.workspaceId}/activity`,
      owner,
    ).expect(200);
    expect(events.body[0]).toMatchObject({ actor: owner.email });
    await api('post', `/versions/${ids.versionId}/assumptions`, owner)
      .send({
        elementIds: [ids.nodeId],
        statement: 'Overdue claim',
        rationale: 'x',
        owner: 'x',
        confidence: 'LOW',
        reviewDate: '2020-01-01',
      })
      .expect(201);
    const mine = await api('get', '/alerts', owner).expect(200);
    expect(mine.body).toMatchObject([{ statement: 'Overdue claim' }]);
    const theirs = await api('get', '/alerts', outsider).expect(200);
    expect(theirs.body).toEqual([]);
  });

  it('saves a report that reads the same later', async () => {
    const path = `/projects/${ids.projectId}/saved-reports`;
    const saved = await api('post', path, owner)
      .send({
        kind: 'INVESTIGATION',
        targetId: ids.investigationId,
        settings: { minSeverity: 'CRITICAL', includeComponents: false },
      })
      .expect(201);
    expect(saved.body.markdown).toContain('Left out of this export');
    expect(saved.body.markdown).not.toContain('## Components');
    const read = await api('get', `/reports/${saved.body.id}`, owner).expect(
      200,
    );
    expect(read.body).toMatchObject({
      intact: true,
      sha256: saved.body.sha256,
    });
    await api('get', `/reports/${saved.body.id}`, outsider).expect(404);
    const pdf = await api('get', `/reports/${saved.body.id}/pdf`, owner).expect(
      200,
    );
    expect(pdf.body.fileName).toMatch(/\.pdf$/);
    expect(Buffer.from(pdf.body.base64, 'base64').toString('latin1')).toMatch(
      /^%PDF-/,
    );
    await api('get', `/reports/${saved.body.id}/pdf`, outsider).expect(404);
    const list = await api('get', path, owner).expect(200);
    expect(list.body[0]).not.toHaveProperty('markdown');
    // A record of another project cannot be filed here.
    await api('post', path, owner)
      .send({ kind: 'DECISION', targetId: ids.investigationId })
      .expect(404);
  });

  it('lists recent investigations only to members', async () => {
    const mine = await api('get', '/recent-investigations', owner).expect(200);
    expect(mine.body.map((r: { id: string }) => r.id)).toContain(
      ids.investigationId,
    );
    const theirs = await api('get', '/recent-investigations', outsider).expect(
      200,
    );
    expect(theirs.body).toEqual([]);
  });

  it('shows what was last added to a project', async () => {
    const overview = await api(
      'get',
      `/projects/${ids.projectId}/overview`,
      owner,
    ).expect(200);
    const said = overview.body.recentActivity.map(
      (a: { what: string }) => a.what,
    );
    expect(said.length).toBeLessThanOrEqual(8);
    expect(said).toContain('Investigated version 1');
  });

  it('allows only the configured web origin', async () => {
    const { headers } = await api('get', '/health').set(
      'Origin',
      'https://attacker.test',
    );
    expect(headers['access-control-allow-origin']).not.toBe('*');
    expect(headers['access-control-allow-origin']).not.toBe(
      'https://attacker.test',
    );
  });

  it('refuses a NUL character instead of failing on it', async () => {
    const { body } = await api('post', '/workspaces', owner)
      .send({ name: 'a\u0000b' })
      .expect(400);
    expect(body.code).toBe('INVALID_CHARACTER');
    await api('post', '/auth/login')
      .send({ email: 'a@example.test', password: 'a\u0000b' })
      .expect(400);
  });

  it('refuses an oversized body', async () => {
    await api('post', '/workspaces', owner)
      .send({ name: 'x'.repeat(700_000) })
      .expect(413);
  });

  it('ends a session on sign-out and on expiry', async () => {
    const leaving = await register();
    await api('post', '/auth/logout', leaving).expect(204);
    await api('get', '/workspaces', leaving).expect(401);

    const expiring = await register();
    await prisma.session.updateMany({
      where: { user: { email: expiring.email } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await api('get', '/workspaces', expiring).expect(401);
  });

  it('records who changed and exported what', async () => {
    await api(
      'get',
      `/investigations/${ids.investigationId}/report`,
      owner,
    ).expect(200);
    const events = await prisma.auditEvent.findMany({
      where: { workspaceId: owner.workspaceId },
    });
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining([
        'project.create',
        'import.compose',
        'evidence.record',
        'version.publish',
        'scenario.create',
        'report.export',
      ]),
    );
  });

  it('limits repeated sign-in attempts from one client', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const { status } = await api('post', '/auth/login').send({
        email: 'nobody@example.test',
        password: 'wrong-password',
      });
      statuses.push(status);
    }
    expect(statuses).toContain(401);
    expect(statuses.at(-1)).toBe(429);
  });
});
