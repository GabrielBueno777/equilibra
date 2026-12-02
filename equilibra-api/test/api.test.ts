'use strict';
const teste = require('node:test');
const afirmar = require('node:assert/strict');
const { criar } = require('../server.ts');

let aplicacao, urlBase;
teste.before(async () => {
  aplicacao = criar({ dbFile: ':memory:' });
  await new Promise(resultado => aplicacao.server.listen(0, '127.0.0.1', resultado));
  urlBase = `http://127.0.0.1:${aplicacao.server.address().port}`;
});
teste.after(() => aplicacao.fechar());

function criarCliente() {
  let cookie = '';
  return async (metodo, rota, corpo, cab = {}) => {
    const resultado = await fetch(urlBase + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'equilibra', ...(cookie ? { Cookie: cookie } : {}), ...cab },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const cabecalhoCookie = resultado.headers.get('set-cookie');
    if (cabecalhoCookie) cookie = cabecalhoCookie.split(';')[0].endsWith('=') ? '' : cabecalhoCookie.split(';')[0];
    let dadosJson = null; try { dadosJson = await resultado.json(); } catch {}
    return { status: resultado.status, corpo: dadosJson, headers: resultado.headers };
  };
}
const cadastrarUsuario = (cliente, email, nome = 'Ana') => cliente('POST', '/api/cadastro', { nome, email, senha: 'senha-segura-1' });
const estadoInicial = () => ({
  tx: [
    { id: 1, desc: 'Salário', val: 3500.5, type: 'r', cat: 'Outros', date: '2026-10-05', kind: 'fixa' },
    { id: 2.5, desc: 'Mercado', val: 10.1, type: 'd', cat: 'Alimentação', date: '2026-10-06', kind: 'variável' },
    { id: 3, desc: 'Café', val: 0.1, type: 'd', cat: 'Alimentação', date: '2026-10-07', kind: 'variável' },
  ],
  goals: [{ id: 9, name: 'Viagem', target: 2000, saved: 150.75, deadline: '2027-06-30', tipo: 'meta', created: '2026-10-01' }],
  perfil: { renda: 3500.5, outras: null, fixos: 1200, variaveis: 800, parcelas: 0, caixa: 500, reserva: 1000 },
  orc: { Alimentação: 600 },
  created: '2026-10-01',
});

teste('rotas privadas exigem login', async () => {
  const cliente = criarCliente();
  afirmar.equal((await cliente('GET', '/api/estado')).status, 401);
  afirmar.equal((await cliente('PUT', '/api/estado', estadoInicial())).status, 401);
  afirmar.equal((await cliente('GET', '/api/eu')).status, 401);
});

teste('cadastro, sessão e logout', async () => {
  const cliente = criarCliente();
  const resultado = await cadastrarUsuario(cliente, 'ana@exemplo.com');
  afirmar.equal(resultado.status, 201);
  afirmar.match(resultado.headers.get('set-cookie'), /HttpOnly/);
  afirmar.match(resultado.headers.get('set-cookie'), /SameSite=Strict/);
  afirmar.equal((await cliente('GET', '/api/eu')).corpo.usuario.email, 'ana@exemplo.com');
  afirmar.equal((await cadastrarUsuario(criarCliente(), 'ANA@exemplo.com')).status, 409, 'e-mail repetido, sem diferenciar maiúsculas');
  await cliente('POST', '/api/logout');
  afirmar.equal((await cliente('GET', '/api/eu')).status, 401);
});

teste('senha nunca fica em texto puro no banco', async () => {
  await cadastrarUsuario(criarCliente(), 'hash@exemplo.com');
  const u = aplicacao.banco.prepare('SELECT senha_hash FROM users WHERE email=?').get('hash@exemplo.com');
  afirmar.ok(u.senha_hash.startsWith('scrypt$'));
  afirmar.ok(!u.senha_hash.includes('senha-segura-1'));
});

teste('validação do cadastro', async () => {
  const cliente = criarCliente();
  afirmar.equal((await cliente('POST', '/api/cadastro', { nome: 'A', email: 'ruim', senha: 'senha-segura-1' })).status, 400);
  afirmar.equal((await cliente('POST', '/api/cadastro', { nome: 'A', email: 'a@b.co', senha: 'curta' })).status, 400);
  afirmar.equal((await cliente('POST', '/api/cadastro', { nome: '', email: 'a@b.co', senha: 'senha-segura-1' })).status, 400);
});

teste('login: erro genérico e bloqueio após 5 falhas', async () => {
  await cadastrarUsuario(criarCliente(), 'login@exemplo.com');
  const cliente = criarCliente();
  const primeiroResultado = await cliente('POST', '/api/login', { email: 'login@exemplo.com', senha: 'errada-errada' });
  const segundoCliente = await cliente('POST', '/api/login', { email: 'naoexiste@exemplo.com', senha: 'errada-errada' });
  afirmar.equal(primeiroResultado.status, 401); afirmar.equal(segundoCliente.status, 401);
  afirmar.equal(primeiroResultado.corpo.erro, segundoCliente.corpo.erro, 'não revela se o e-mail existe');
  for (let indice = 0; indice < 4; indice++) await cliente('POST', '/api/login', { email: 'login@exemplo.com', senha: 'errada-errada' });
  afirmar.equal((await cliente('POST', '/api/login', { email: 'login@exemplo.com', senha: 'senha-segura-1' })).status, 429);
});

teste('login correto abre sessão', async () => {
  await cadastrarUsuario(criarCliente(), 'ok@exemplo.com');
  const cliente = criarCliente();
  afirmar.equal((await cliente('POST', '/api/login', { email: 'ok@exemplo.com', senha: 'senha-segura-1' })).status, 200);
  afirmar.equal((await cliente('GET', '/api/eu')).status, 200);
});

teste('salvar e ler o estado: valores em centavos, sem erro de ponto flutuante', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'estado@exemplo.com');
  afirmar.equal((await cliente('PUT', '/api/estado', estadoInicial())).status, 200);
  const estadoResultado = (await cliente('GET', '/api/estado')).corpo;
  afirmar.equal(estadoResultado.tx.length, 3);
  afirmar.deepEqual(estadoResultado.tx.map(t => t.val), [3500.5, 10.1, 0.1]);
  afirmar.equal(estadoResultado.tx[1].id, 2.5);
  afirmar.equal(estadoResultado.goals[0].saved, 150.75);
  afirmar.equal(estadoResultado.orc['Alimentação'], 600);
  afirmar.equal(estadoResultado.perfil.fixos, 1200);
  const v = aplicacao.banco.prepare('SELECT valor_centavos v FROM transactions').all().map(resultado => resultado.v);
  afirmar.ok(v.includes(350050) && v.includes(1010) && v.includes(10));
});

teste('PUT substitui o estado (editar e excluir refletem no banco)', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'edita@exemplo.com');
  const estado = estadoInicial(); await cliente('PUT', '/api/estado', estado);
  estado.tx = estado.tx.filter(t => t.id !== 2.5); estado.tx[0].val = 4000;
  await cliente('PUT', '/api/estado', estado);
  const estadoResultado = (await cliente('GET', '/api/estado')).corpo;
  afirmar.equal(estadoResultado.tx.length, 2);
  afirmar.equal(estadoResultado.tx[0].val, 4000);
});

teste('isolamento: um usuário nunca vê nem altera dados de outro', async () => {
  const primeiroResultado = criarCliente(), segundoCliente = criarCliente();
  await cadastrarUsuario(primeiroResultado, 'a@iso.com'); await cadastrarUsuario(segundoCliente, 'b@iso.com', 'Bia');
  await primeiroResultado('PUT', '/api/estado', estadoInicial());
  const eb = (await segundoCliente('GET', '/api/estado')).corpo;
  afirmar.equal(eb.tx.length, 0); afirmar.equal(eb.goals.length, 0);
  const outro = estadoInicial();
  outro.tx = [{ id: 1, desc: 'Do B', val: 1, type: 'd', cat: 'Outros', date: '2026-10-01', kind: 'fixa' }];
  await segundoCliente('PUT', '/api/estado', outro);
  const ea = (await primeiroResultado('GET', '/api/estado')).corpo;
  afirmar.equal(ea.tx.length, 3, 'dados de A intactos depois que B salvou o mesmo id');
  afirmar.ok(!ea.tx.some(t => t.desc === 'Do B'));
});

teste('validação do estado rejeita dados inválidos e não grava nada', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'val@exemplo.com');
  await cliente('PUT', '/api/estado', estadoInicial());
  const mau = mutador => { const estado = estadoInicial(); mutador(estado); return cliente('PUT', '/api/estado', estado); };
  afirmar.equal((await mau(estado => { estado.tx[0].val = -5; })).status, 400);
  afirmar.equal((await mau(estado => { estado.tx[0].val = 0; })).status, 400);
  afirmar.equal((await mau(estado => { estado.tx[0].val = 'dez'; })).status, 400);
  afirmar.equal((await mau(estado => { estado.tx[0].date = '2026-02-30'; })).status, 400);
  afirmar.equal((await mau(estado => { estado.tx[0].type = 'x'; })).status, 400);
  afirmar.equal((await mau(estado => { estado.tx[1].id = estado.tx[0].id; })).status, 400);
  afirmar.equal((await mau(estado => { estado.goals[0].target = 0; })).status, 400);
  afirmar.equal((await mau(estado => { estado.orc = { A: -1 }; })).status, 400);
  afirmar.equal((await mau(estado => { estado.tx[0].desc = 'x'.repeat(81); })).status, 400);
  afirmar.equal((await cliente('GET', '/api/estado')).corpo.tx.length, 3, 'estado anterior preservado');
});

teste('datas: ano bissexto e virada de ano', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'datas@exemplo.com');
  const estado = estadoInicial();
  estado.tx = [
    { id: 1, desc: 'a', val: 1, type: 'd', cat: 'Outros', date: '2028-02-29', kind: 'fixa' },
    { id: 2, desc: 'b', val: 1, type: 'd', cat: 'Outros', date: '2026-12-31', kind: 'fixa' },
    { id: 3, desc: 'c', val: 1, type: 'd', cat: 'Outros', date: '2027-01-01', kind: 'fixa' }];
  afirmar.equal((await cliente('PUT', '/api/estado', estado)).status, 200);
  estado.tx[0].date = '2027-02-29';
  afirmar.equal((await cliente('PUT', '/api/estado', estado)).status, 400);
});

teste('proteção CSRF: exige cabeçalho e origem corretos', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'csrf@exemplo.com');
  afirmar.equal((await cliente('PUT', '/api/estado', estadoInicial(), { 'X-Requested-With': 'outro' })).status, 403);
  afirmar.equal((await cliente('PUT', '/api/estado', estadoInicial(), { Origin: 'https://site-malicioso.com' })).status, 403);
});

teste('rota inexistente e JSON inválido', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'erro@exemplo.com');
  afirmar.equal((await cliente('GET', '/api/nada')).status, 404);
  const resultado = await fetch(urlBase + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'equilibra' }, body: '{ruim' });
  afirmar.equal(resultado.status, 400);
});

teste('excluir conta apaga todos os dados do usuário', async () => {
  const cliente = criarCliente(); await cadastrarUsuario(cliente, 'sair@exemplo.com');
  await cliente('PUT', '/api/estado', estadoInicial());
  afirmar.equal((await cliente('DELETE', '/api/conta', { senha: 'errada-errada' })).status, 401);
  afirmar.equal((await cliente('DELETE', '/api/conta', { senha: 'senha-segura-1' })).status, 200);
  afirmar.equal(aplicacao.banco.prepare('SELECT COUNT(*) n FROM users WHERE email=?').get('sair@exemplo.com').n, 0);
  afirmar.equal((await cliente('GET', '/api/estado')).status, 401);
});

teste('cabeçalhos de segurança presentes', async () => {
  const resultado = await fetch(urlBase + '/api/eu');
  afirmar.equal(resultado.headers.get('x-content-type-options'), 'nosniff');
  afirmar.match(resultado.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

teste('serve HTML, CSS e TypeScript da interface separadamente', async () => {
  const [html, css, typescript] = await Promise.all([
    fetch(urlBase + '/'),
    fetch(urlBase + '/index.css'),
    fetch(urlBase + '/index.ts'),
  ]);
  afirmar.equal(html.status, 200);
  afirmar.match(html.headers.get('content-type'), /text\/html/);
  const markup = await html.text();
  afirmar.match(markup, /href="\/index\.css"/);
  afirmar.match(markup, /src="\/index\.ts"/);
  afirmar.doesNotMatch(markup, /<style(?:\s|>)/i);
  afirmar.doesNotMatch(markup, /style="/i);
  afirmar.equal(css.status, 200);
  afirmar.match(css.headers.get('content-type'), /text\/css/);
  afirmar.ok((await css.text()).includes(':root'));
  afirmar.equal(typescript.status, 200);
  afirmar.match(typescript.headers.get('content-type'), /javascript/);
  afirmar.ok((await typescript.text()).includes('const CATEGORIAS ='));
});
