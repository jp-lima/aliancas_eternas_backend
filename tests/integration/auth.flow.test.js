import request from 'supertest';
import { app } from '../../src/app.js';
import {
  ORIGIN,
  meRequest,
  refreshRequest,
  registerPayload,
  seedSession,
  sessionCookies,
} from './helpers/auth.js';

describe('Fluxos completos de sessão', () => {
  test('AUTH-FLOW-001: register → me → refresh → me → logout → me/refresh 401', async () => {
    const agent = request.agent(app);

    const registerRes = await agent
      .post('/auth/register')
      .set('Origin', ORIGIN)
      .send(registerPayload());
    expect(registerRes.status).toBe(201);

    expect((await agent.get('/auth/me')).status).toBe(200);

    const refreshRes = await agent.post('/auth/refresh').set('Origin', ORIGIN);
    expect(refreshRes.status).toBe(200);

    expect((await agent.get('/auth/me')).status).toBe(200);

    const logoutRes = await agent.post('/auth/logout').set('Origin', ORIGIN);
    expect(logoutRes.status).toBe(204);

    expect((await agent.get('/auth/me')).status).toBe(401);
    expect((await agent.post('/auth/refresh').set('Origin', ORIGIN)).status).toBe(401);
  });

  test('AUTH-FLOW-002: me 401 → refresh válido → me 200 restaura a sessão', async () => {
    const { refresh } = await seedSession();

    const firstMe = await meRequest();
    expect(firstMe.status).toBe(401);

    const refreshRes = await refreshRequest(refresh.value);
    expect(refreshRes.status).toBe(200);
    const newAccess = sessionCookies(refreshRes).access;

    const secondMe = await meRequest(newAccess.value);
    expect(secondMe.status).toBe(200);
  });
});
