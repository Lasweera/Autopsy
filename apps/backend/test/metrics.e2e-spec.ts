import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

describe('Metrics (e2e)', () => {
  let app: INestApplication<App>;
  const token = 'test-only-metrics-token';

  beforeAll(async () => {
    process.env.METRICS_TOKEN = token;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    delete process.env.METRICS_TOKEN;
    await app.close();
  });

  it('counts requests by route, without identifiers', async () => {
    const server = app.getHttpServer();
    await request(server).get('/api/v1/health').expect(200);
    const { text } = await request(server)
      .get('/api/v1/metrics')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(text).toContain(
      'http_requests_total{method="GET",route="/api/v1/health",status="200"}',
    );
    expect(text).toContain('job_queue_oldest_seconds');
    await request(server)
      .get('/api/v1/metrics')
      .set('Authorization', 'Bearer wrong-token-of-any-size')
      .expect(404);
  });
});
