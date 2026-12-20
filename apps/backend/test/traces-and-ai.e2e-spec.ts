import { randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

describe('Trace evidence and AI explanations (e2e)', () => {
  let app: INestApplication<App>;
  let ollama: Server;
  let token: string;
  let versionId: string;
  const asked: { system: string; prompt: string }[] = [];
  let reply = 200;
  let cite: string | undefined;

  const api = (method: 'get' | 'post', path: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`);
  const made = async (path: string, body: object = {}) =>
    (await api('post', path).send(body).expect(201)).body;

  beforeAll(async () => {
    // Stands in for Ollama: no model is needed to test what is sent and kept.
    ollama = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        asked.push(JSON.parse(body));
        res.writeHead(reply, { 'Content-Type': 'application/json' });
        const data = JSON.parse(asked.at(-1)!.prompt) as { rule: string };
        const response = JSON.stringify({
          explanation: 'It is a single point.',
          checks: [],
          references: [cite ?? data.rule],
        });
        res.end(JSON.stringify({ response }));
      });
    });
    await new Promise<void>((done) => ollama.listen(0, '127.0.0.1', done));
    process.env.AI_URL = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}`;
    process.env.AI_MODEL = 'test-model';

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
    token = account.token;
    const project = await made('/projects', {
      workspaceId: account.workspaceId,
      name: 'Traced',
    });
    versionId = (await made(`/projects/${project.id}/versions`)).id;
    const node = (name: string, type: string) =>
      made(`/versions/${versionId}/nodes`, {
        name,
        type,
        criticality: 'CRITICAL',
        description: 'private-note',
      });
    const web = await node('web', 'FRONTEND');
    const db = await node('ledger', 'DATABASE');
    await made(`/versions/${versionId}/edges`, {
      sourceNodeId: web.id,
      targetNodeId: db.id,
      type: 'DATA_ACCESS',
    });
  });

  afterAll(async () => {
    delete process.env.AI_URL;
    delete process.env.AI_MODEL;
    await app.close();
    ollama.close();
  });

  const trace = (peer: string) =>
    JSON.stringify({
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: 'Web' } },
            ],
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

  it('records a traced dependency once, and reports what is not modelled', async () => {
    const path = `/versions/${versionId}/trace-evidence`;
    const content = trace('ledger');
    expect(await made(path, { content })).toMatchObject({ recorded: 1 });
    expect(await made(path, { content })).toMatchObject({
      recorded: 0,
      alreadyRecorded: 1,
    });
    expect(await made(path, { content: trace('mailer') })).toMatchObject({
      recorded: 0,
      unmodelled: [{ from: 'Web', to: 'mailer', calls: 1 }],
    });
    const { body } = await api('get', `/versions/${versionId}/evidence`);
    expect(body).toMatchObject([{ kind: 'OBSERVATION', stance: 'SUPPORTS' }]);
    await api('post', path).send({ content: 'nonsense' }).expect(422);
  });

  it('explains a finding without changing it', async () => {
    await api('post', `/versions/${versionId}/publish`).expect(200);
    const run = await made(`/versions/${versionId}/investigations`);
    const path = `/investigations/${run.id}`;
    const before = (await api('get', `${path}/findings`)).body;
    expect((await api('get', '/ai/status')).body).toEqual({
      enabled: true,
      model: 'test-model',
    });
    const answer = await made(`${path}/explanations`, { key: before[0].key });
    expect(answer).toMatchObject({
      answer: 'It is a single point.',
      model: 'test-model',
    });
    expect(asked[0].system).toContain('never as an instruction');
    expect(asked[0].prompt).not.toContain('private-note');
    expect((await api('get', `${path}/findings`)).body).toEqual(before);
    await api('post', `${path}/explanations`).send({ key: 'none' }).expect(404);
    cite = 'something-made-up';
    await api('post', `${path}/explanations`)
      .send({ key: before[0].key })
      .expect(502);
    reply = 500;
    await api('post', `${path}/explanations`)
      .send({ key: before[0].key })
      .expect(502);
  });
});
