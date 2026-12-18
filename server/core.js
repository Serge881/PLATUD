// Cœur de l'assistant Platud. La clé API reste dans la variable d'environnement ANTHROPIC_API_KEY (jamais dans l'application).
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const LIMIT = +process.env.DAILY_LIMIT || 40; // limite par IP et par jour (au mieux : mémoire de l'instance)
const hits = new Map();
exports.answer = async (b, ip) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { status: 500, body: { error: 'config' } };
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 864e5);
  if (h.length >= LIMIT) return { status: 429, body: { error: 'limit' } };
  let msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-10).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 2000) }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return { status: 400, body: { error: 'bad' } };
  const c = b.context || {};
  const system = `Tu es l'assistant pédagogique d'Platud, une application pour élèves et étudiants ivoiriens. Réponds toujours en français simple et bienveillant, adapté au niveau de l'élève (${c.niveau || 'inconnu'}${c.serie ? ', série ' + c.serie : ''}). Explique étape par étape avec des exemples, puis propose une courte question de vérification. Pour les exercices, guide vers la solution au lieu de donner seulement la réponse. Ne donne jamais de coefficients ou de règles d'examen officiels dont tu n'es pas sûr : dis-le. Ne demande aucune information personnelle. Si la question n'a aucun lien avec les études, ramène poliment la conversation vers les études. Contexte de l'élève (JSON) : ${JSON.stringify(c).slice(0, 2500)}`;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 1000, system, messages: msgs })
  });
  if (!r.ok) return { status: 502, body: { error: 'ia' } };
  const j = await r.json();
  h.push(now); hits.set(ip, h);
  return { status: 200, body: { answer: (j.content || []).map(x => x.text || '').join(''), remaining: LIMIT - h.length } };
};
