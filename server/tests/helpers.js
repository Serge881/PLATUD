'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { createHandler } = require('../app');

async function start(opts = {}) {
  const clock = { t: 1_700_000_000_000 };
  const handler = createHandler({ masterKey: crypto.randomBytes(32).toString('hex'), dbPath: ':memory:', now: () => clock.t, ...opts });
  const srv = http.createServer(handler);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, { token, body, headers } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    let json = null; try { json = await r.json(); } catch {}
    return { status: r.status, json, headers: r.headers };
  };
  const register = (email, password = 'Correct cheval agrafe! 2026', extra = {}) => call('POST', '/api/auth/register', { body: { email, password, acceptedTerms: true, role: 'eleve', name: 'Élève Test', profile: { parcours: 'general', niveau: '3e' }, ...extra } });
  const login = (email, password = 'Correct cheval agrafe! 2026') => call('POST', '/api/auth/login', { body: { email, password } });
  const user = async email => { await register(email); const r = await login(email); return r.json.token; };
  return { base, call, register, login, user, clock, handler, store: handler.store, close: () => { srv.close(); handler.store.close(); } };
}
module.exports = { start };
