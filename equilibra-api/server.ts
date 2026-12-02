'use strict';

const servidorHttp = require('node:http');
const sistemaArquivos = require('node:fs');
const caminho = require('node:path');
const criptografia = require('node:crypto');
const { promisify: transformarEmPromessa } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const scryptAsync = transformarEmPromessa(criptografia.scrypt);


const ESQUEMA = `
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  senha_hash TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  expira_em INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS transactions(
  id INTEGER PRIMARY KEY,
  ext_id TEXT NOT NULL,
  descricao TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL CHECK(valor_centavos > 0),
  tipo TEXT NOT NULL CHECK(tipo IN ('r','d')),
  categoria TEXT NOT NULL,
  data TEXT NOT NULL,
  natureza TEXT NOT NULL,
  setup INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(user_id, ext_id)
);

CREATE INDEX IF NOT EXISTS idx_tx_user_data
  ON transactions(user_id, data);

CREATE TABLE IF NOT EXISTS goals(
  id INTEGER PRIMARY KEY,
  ext_id TEXT NOT NULL,
  nome TEXT NOT NULL,
  alvo_centavos INTEGER NOT NULL CHECK(alvo_centavos > 0),
  guardado_centavos INTEGER NOT NULL CHECK(guardado_centavos >= 0),
  prazo TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK(tipo IN ('meta','divida')),
  criada TEXT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(user_id, ext_id)
);

CREATE TABLE IF NOT EXISTS settings(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  perfil TEXT,
  orcamento TEXT,
  criado TEXT
);
`;


class Erro extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function dataValida(valor) {
  return typeof valor === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(valor)
    && !isNaN(Date.parse(valor + 'T00:00:00Z'))
    && new Date(valor + 'T00:00:00Z').toISOString().slice(0, 10) === valor;
}

function validarTexto(valor, minimo, maximo, campo) {
  if (typeof valor !== 'string') {
    throw new Erro(400, `${campo} inválido.`);
  }

  const texto = valor.trim();
  if (texto.length < minimo || texto.length > maximo) {
    throw new Erro(
      400,
      `${campo} deve ter entre ${minimo} e ${maximo} caracteres.`,
    );
  }

  return texto;
}

function converterCentavos(valor, campo, permiteZero) {
  if (
    typeof valor !== 'number'
    || !isFinite(valor)
    || valor < 0
    || valor > 1e9
    || (!permiteZero && valor === 0)
  ) {
    throw new Erro(400, `${campo} inválido.`);
  }

  return Math.round(valor * 100);
}

function validarIdExterno(valor, vistos) {
  const identificador = String(valor ?? '');

  if (!identificador || identificador.length > 40 || vistos.has(identificador)) {
    throw new Erro(400, 'Identificador inválido ou repetido.');
  }

  vistos.add(identificador);
  return identificador;
}

const CAMPOS_PERFIL = [
  'renda',
  'outras',
  'fixos',
  'variaveis',
  'parcelas',
  'caixa',
  'reserva',
];

function validarEstado(corpo) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new Erro(400, 'Corpo inválido.');
  }

  const transacoes = Array.isArray(corpo.tx) ? corpo.tx : [];
  const metas = Array.isArray(corpo.goals) ? corpo.goals : [];

  if (transacoes.length > 20000 || metas.length > 500) {
    throw new Erro(413, 'Quantidade de registros acima do limite.');
  }

  const idsTransacoes = new Set();
  const idsMetas = new Set();

  const transacoesValidadas = transacoes.map((transacao) => {
    if (!transacao || typeof transacao !== 'object') {
      throw new Erro(400, 'Lançamento inválido.');
    }
    if (transacao.type !== 'r' && transacao.type !== 'd') {
      throw new Erro(400, 'Tipo de lançamento inválido.');
    }
    if (!dataValida(transacao.date)) {
      throw new Erro(400, 'Data inválida.');
    }

    return {
      ext: validarIdExterno(transacao.id, idsTransacoes),
      desc: validarTexto(transacao.desc, 1, 80, 'Descrição'),
      c: converterCentavos(transacao.val, 'Valor', false),
      type: transacao.type,
      cat: validarTexto(transacao.cat, 1, 40, 'Categoria'),
      date: transacao.date,
      kind: validarTexto(
        transacao.kind ?? 'variável',
        1,
        20,
        'Natureza',
      ),
      setup: transacao.setup ? 1 : 0,
    };
  });

  const metasValidadas = metas.map((meta) => {
    if (!meta || typeof meta !== 'object') {
      throw new Erro(400, 'Meta inválida.');
    }
    if (meta.tipo !== 'meta' && meta.tipo !== 'divida') {
      throw new Erro(400, 'Tipo de meta inválido.');
    }
    if (!dataValida(meta.deadline)) {
      throw new Erro(400, 'Prazo inválido.');
    }
    if (meta.created != null && !dataValida(meta.created)) {
      throw new Erro(400, 'Data de criação inválida.');
    }

    return {
      ext: validarIdExterno(meta.id, idsMetas),
      nome: validarTexto(meta.name, 1, 60, 'Nome da meta'),
      alvo: converterCentavos(meta.target, 'Valor da meta', false),
      guard: converterCentavos(meta.saved ?? 0, 'Valor acumulado', true),
      prazo: meta.deadline,
      tipo: meta.tipo,
      criada: meta.created ?? null,
    };
  });

  let perfil = null;
  if (corpo.perfil != null) {
    if (typeof corpo.perfil !== 'object' || Array.isArray(corpo.perfil)) {
      throw new Erro(400, 'Perfil inválido.');
    }

    perfil = {};
    for (const campo of CAMPOS_PERFIL) {
      const valor = corpo.perfil[campo];

      if (valor == null) {
        perfil[campo] = null;
      } else {
        if (
          typeof valor !== 'number'
          || !isFinite(valor)
          || valor < 0
          || valor > 1e9
        ) {
          throw new Erro(400, 'Valor do perfil inválido.');
        }
        perfil[campo] = valor;
      }
    }
  }

  let orcamento = {};
  if (corpo.orc != null) {
    if (
      typeof corpo.orc !== 'object'
      || Array.isArray(corpo.orc)
      || Object.keys(corpo.orc).length > 30
    ) {
      throw new Erro(400, 'Orçamento inválido.');
    }

    for (const [categoria, limite] of Object.entries(corpo.orc)) {
      if (
        categoria.length > 40
        || typeof limite !== 'number'
        || !isFinite(limite)
        || limite <= 0
        || limite > 1e9
      ) {
        throw new Erro(400, 'Limite de orçamento inválido.');
      }
      orcamento[categoria] = limite;
    }
  }

  if (corpo.created != null && !dataValida(corpo.created)) {
    throw new Erro(400, 'Data inválida.');
  }

  return {
    transacoes: transacoesValidadas,
    metas: metasValidadas,
    perfil,
    orcamento,
    criado:
      corpo.created ?? new Date().toISOString().slice(0, 10),
  };
}


function resumoSha(texto) {
  return criptografia
    .createHash('sha256')
    .update(texto)
    .digest('hex');
}

async function hashSenha(senha) {
  const sal = criptografia.randomBytes(16);
  const hash = await scryptAsync(senha, sal, 64);
  return `scrypt$${sal.toString('hex')}$${hash.toString('hex')}`;
}

async function confereSenha(senha, armazenado) {
  const [tipo, salHex, hashHex] = String(armazenado).split('$');

  if (tipo !== 'scrypt') {
    return false;
  }

  const calculado = await scryptAsync(
    senha,
    Buffer.from(salHex, 'hex'),
    64,
  );
  const armazenadoBuffer = Buffer.from(hashHex, 'hex');

  return armazenadoBuffer.length === calculado.length
    && criptografia.timingSafeEqual(armazenadoBuffer, calculado);
}


function criar(opcoes = {}) {
  const arquivoBanco =
    opcoes.dbFile
    || process.env.DB_FILE
    || caminho.join(__dirname, 'data', 'equilibra.db');
  const producao =
    opcoes.prod ?? process.env.NODE_ENV === 'production';
  const diretorioPublico =
    opcoes.publicDir || caminho.join(__dirname, 'src');

  const ativosEstaticos = {
    '/index.css': [
      'index.css',
      'text/css; charset=utf-8',
    ],
    '/index.ts': [
      'index.ts',
      'text/javascript; charset=utf-8',
    ],
  };

  if (arquivoBanco !== ':memory:') {
    sistemaArquivos.mkdirSync(
      caminho.dirname(arquivoBanco),
      { recursive: true },
    );
  }

  const banco = new DatabaseSync(arquivoBanco);
  banco.exec(ESQUEMA);

  const consultas = criarConsultas(banco);
  const tentativasLogin = new Map();
  let hashSenhaFalsa;

  const obterIp = (requisicao) =>
    requisicao.socket.remoteAddress || 'ip';

  const contadorTentativas = (
    chaveLimite,
    janelaMilissegundos,
  ) => {
    const momentoAtual = Date.now();

    if (tentativasLogin.size > 10000) {
      tentativasLogin.clear();
    }

    let resultado = tentativasLogin.get(chaveLimite);
    if (!resultado || resultado.fim < momentoAtual) {
      resultado = {
        quantidade: 0,
        fim: momentoAtual + janelaMilissegundos,
      };
      tentativasLogin.set(chaveLimite, resultado);
    }

    return resultado;
  };

  const responderJson = (
    resposta,
    status,
    corpo,
    cabecalhosExtras = {},
  ) => {
    resposta.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...cabecalhosExtras,
    });
    resposta.end(JSON.stringify(corpo));
  };

  const montarCookieSessao = (token, idadeMaxima) =>
    `eq_sess=${token}; HttpOnly; SameSite=Strict; Path=/;`
    + ` Max-Age=${idadeMaxima}${producao ? '; Secure' : ''}`;

  const criarSessao = (idUsuario) => {
    const token = criptografia
      .randomBytes(32)
      .toString('base64url');

    consultas.limpaSessoes.run(Date.now());
    consultas.novaSessao.run(
      resumoSha(token),
      Date.now() + 30 * 864e5,
      idUsuario,
    );

    return montarCookieSessao(token, 30 * 86400);
  };

  const obterToken = (requisicao) => {
    const cookie = (requisicao.headers.cookie || '')
      .split(';')
      .map((parte) => parte.trim())
      .find((parte) => parte.startsWith('eq_sess='));

    return cookie ? cookie.slice(8) : null;
  };

  const autenticarUsuario = (requisicao) => {
    const token = obterToken(requisicao);
    const usuario =
      token
      && consultas.sessao.get(resumoSha(token), Date.now());

    if (!usuario) {
      throw new Erro(
        401,
        'Sessão inválida ou expirada. Entre novamente.',
      );
    }

    return usuario;
  };

  const lerCorpoJson = (requisicao) =>
    new Promise((resolver, rejeitar) => {
      const partes = [];
      let tamanho = 0;

      requisicao.on('data', (conteudo) => {
        tamanho += conteudo.length;

        if (tamanho > 1e6) {
          rejeitar(new Erro(413, 'Corpo grande demais.'));
          requisicao.destroy();
        } else {
          partes.push(conteudo);
        }
      });

      requisicao.on('end', () => {
        if (!tamanho) {
          return resolver({});
        }

        if (
          !/^application\/json/i.test(
            requisicao.headers['content-type'] || '',
          )
        ) {
          return rejeitar(
            new Erro(415, 'Use application/json.'),
          );
        }

        try {
          resolver(
            JSON.parse(Buffer.concat(partes).toString('utf8')),
          );
        } catch {
          rejeitar(new Erro(400, 'JSON inválido.'));
        }
      });

      requisicao.on('error', () => {
        rejeitar(
          new Erro(400, 'Falha ao ler a requisição.'),
        );
      });
    });

  const validarEmail = (email) =>
    typeof email === 'string'
    && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  function montarEstadoUsuario(idUsuario) {
    const configuracao = consultas.cfg.get(idUsuario) || {};

    const converterNumero = (valor) =>
      isFinite(Number(valor)) ? Number(valor) : valor;

    return {
      tx: consultas.txs.all(idUsuario).map((resultado) => ({
        id: converterNumero(resultado.ext_id),
        desc: resultado.descricao,
        val: resultado.valor_centavos / 100,
        type: resultado.tipo,
        cat: resultado.categoria,
        date: resultado.data,
        kind: resultado.natureza,
        ...(resultado.setup ? { setup: 1 } : {}),
      })),
      goals: consultas.gls.all(idUsuario).map((resultado) => ({
        id: converterNumero(resultado.ext_id),
        name: resultado.nome,
        target: resultado.alvo_centavos / 100,
        saved: resultado.guardado_centavos / 100,
        deadline: resultado.prazo,
        tipo: resultado.tipo,
        created: resultado.criada,
      })),
      perfil: configuracao.perfil
        ? JSON.parse(configuracao.perfil)
        : null,
      orc: configuracao.orcamento
        ? JSON.parse(configuracao.orcamento)
        : {},
      created:
        configuracao.criado
        || new Date().toISOString().slice(0, 10),
    };
  }

  function gravarEstadoUsuario(idUsuario, estado) {
    banco.exec('BEGIN');

    try {
      consultas.delTx.run(idUsuario);
      consultas.delGl.run(idUsuario);

      for (const transacao of estado.transacoes) {
        consultas.insTx.run(
          idUsuario,
          transacao.ext,
          transacao.desc,
          transacao.c,
          transacao.type,
          transacao.cat,
          transacao.date,
          transacao.kind,
          transacao.setup,
        );
      }

      for (const meta of estado.metas) {
        consultas.insGl.run(
          idUsuario,
          meta.ext,
          meta.nome,
          meta.alvo,
          meta.guard,
          meta.prazo,
          meta.tipo,
          meta.criada,
        );
      }

      consultas.upCfg.run(
        idUsuario,
        estado.perfil ? JSON.stringify(estado.perfil) : null,
        JSON.stringify(estado.orcamento),
        estado.criado,
      );
      banco.exec('COMMIT');
    } catch (erro) {
      banco.exec('ROLLBACK');
      throw erro;
    }
  }


  async function api(requisicao, resposta, rota, metodo) {
    if (metodo !== 'GET') {
      if (
        requisicao.headers['x-requested-with'] !== 'equilibra'
      ) {
        throw new Erro(403, 'Requisição não autorizada.');
      }

      const origem = requisicao.headers.origin;
      if (origem) {
        let host;

        try {
          host = new URL(origem).host;
        } catch {
          host = null;
        }

        if (host !== requisicao.headers.host) {
          throw new Erro(403, 'Origem não autorizada.');
        }
      }
    }

    const corpo =
      metodo === 'GET'
        ? {}
        : await lerCorpoJson(requisicao);

    if (rota === '/api/cadastro' && metodo === 'POST') {
      const limite =
        contadorTentativas(
          'cad|' + obterIp(requisicao),
          36e5,
        );

      if (limite.quantidade >= 20) {
        throw new Erro(
          429,
          'Muitas tentativas. Tente de novo mais tarde.',
        );
      }
      limite.quantidade++;

      const nome = validarTexto(corpo.nome, 1, 50, 'Nome');
      const email =
        String(corpo.email || '')
          .trim()
          .toLowerCase();

      if (!validarEmail(email)) {
        throw new Erro(400, 'E-mail inválido.');
      }
      if (
        typeof corpo.senha !== 'string'
        || corpo.senha.length < 8
        || corpo.senha.length > 128
      ) {
        throw new Erro(
          400,
          'A senha deve ter de 8 a 128 caracteres.',
        );
      }
      if (consultas.userPorEmail.get(email)) {
        throw new Erro(
          409,
          'Este e-mail já tem conta. Use Entrar.',
        );
      }

      const resultado = consultas.novoUser.run(
        email,
        nome,
        await hashSenha(corpo.senha),
        new Date().toISOString(),
      );

      return responderJson(
        resposta,
        201,
        { usuario: { email, nome } },
        {
          'Set-Cookie': criarSessao(
            Number(resultado.lastInsertRowid),
          ),
        },
      );
    }

    if (rota === '/api/login' && metodo === 'POST') {
      const email =
        String(corpo.email || '')
          .trim()
          .toLowerCase();
      const chaveLimite =
        'login|' + obterIp(requisicao) + '|' + email;
      const limite =
        contadorTentativas(chaveLimite, 15 * 6e4);

      if (limite.quantidade >= 5) {
        throw new Erro(
          429,
          'Muitas tentativas de login. Aguarde 15 minutos.',
        );
      }

      const usuario = validarEmail(email)
        ? consultas.userPorEmail.get(email)
        : null;

      hashSenhaFalsa ??=
        await hashSenha('senha-falsa');

      const senhaCorreta = await confereSenha(
        typeof corpo.senha === 'string'
          ? corpo.senha
          : '',
        usuario
          ? usuario.senha_hash
          : hashSenhaFalsa,
      );

      if (!usuario || !senhaCorreta) {
        limite.quantidade++;
        throw new Erro(
          401,
          'E-mail ou senha incorretos.',
        );
      }

      tentativasLogin.delete(chaveLimite);
      return responderJson(
        resposta,
        200,
        {
          usuario: {
            email: usuario.email,
            nome: usuario.nome,
          },
        },
        { 'Set-Cookie': criarSessao(usuario.id) },
      );
    }

    if (rota === '/api/logout' && metodo === 'POST') {
      const token = obterToken(requisicao);

      if (token) {
        consultas.delSessao.run(resumoSha(token));
      }

      return responderJson(
        resposta,
        200,
        { ok: true },
        { 'Set-Cookie': montarCookieSessao('', 0) },
      );
    }

    if (rota === '/api/eu' && metodo === 'GET') {
      const usuario = autenticarUsuario(requisicao);

      return responderJson(
        resposta,
        200,
        {
          usuario: {
            email: usuario.email,
            nome: usuario.nome,
          },
        },
      );
    }

    if (rota === '/api/estado' && metodo === 'GET') {
      const usuario = autenticarUsuario(requisicao);
      return responderJson(
        resposta,
        200,
        montarEstadoUsuario(usuario.id),
      );
    }

    if (rota === '/api/estado' && metodo === 'PUT') {
      const usuario = autenticarUsuario(requisicao);
      const estadoValidado = validarEstado(corpo);

      gravarEstadoUsuario(usuario.id, estadoValidado);
      return responderJson(
        resposta,
        200,
        { ok: true },
      );
    }

    if (rota === '/api/conta' && metodo === 'DELETE') {
      const usuario = autenticarUsuario(requisicao);
      const registro =
        consultas.userPorEmail.get(usuario.email);
      const senhaCorreta = await confereSenha(
        typeof corpo.senha === 'string'
          ? corpo.senha
          : '',
        registro.senha_hash,
      );

      if (!senhaCorreta) {
        throw new Erro(401, 'Senha incorreta.');
      }

      consultas.delUser.run(usuario.id);
      return responderJson(
        resposta,
        200,
        { ok: true },
        { 'Set-Cookie': montarCookieSessao('', 0) },
      );
    }

    throw new Erro(404, 'Rota não encontrada.');
  }


  const servidor = servidorHttp.createServer(
    async (requisicao, resposta) => {
      try {
        resposta.setHeader(
          'X-Content-Type-Options',
          'nosniff',
        );
        resposta.setHeader(
          'Referrer-Policy',
          'no-referrer',
        );
        resposta.setHeader(
          'X-Frame-Options',
          'DENY',
        );
        resposta.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self'; "
          + "style-src 'self' 'unsafe-inline' "
          + "https://fonts.googleapis.com; "
          + "font-src https://fonts.gstatic.com; "
          + "img-src 'self' data:; "
          + "connect-src 'self'; "
          + "frame-ancestors 'none'; "
          + "base-uri 'none'; "
          + "form-action 'self'",
        );

        if (producao) {
          resposta.setHeader(
            'Strict-Transport-Security',
            'max-age=31536000',
          );
        }

        const rota =
          new URL(requisicao.url, 'http://x').pathname;

        if (rota.startsWith('/api/')) {
          return await api(
            requisicao,
            resposta,
            rota,
            requisicao.method,
          );
        }

        if (
          requisicao.method !== 'GET'
          && requisicao.method !== 'HEAD'
        ) {
          throw new Erro(
            405,
            'Método não permitido.',
          );
        }

        if (rota === '/' || rota === '/index.html') {
          resposta.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          });
          return resposta.end(
            sistemaArquivos.readFileSync(
              caminho.join(diretorioPublico, 'index.html'),
            ),
          );
        }

        if (ativosEstaticos[rota]) {
          const [arquivo, tipoConteudo] =
            ativosEstaticos[rota];

          resposta.writeHead(200, {
            'Content-Type': tipoConteudo,
            'Cache-Control': 'no-cache',
          });
          return resposta.end(
            sistemaArquivos.readFileSync(
              caminho.join(diretorioPublico, arquivo),
            ),
          );
        }

        throw new Erro(404, 'Não encontrado.');
      } catch (erro) {
        const statusResposta =
          erro.status || 500;

        if (statusResposta === 500) {
          console.error(
            'erro interno:',
            erro.code || erro.name,
          );
        }

        if (!resposta.headersSent) {
          responderJson(
            resposta,
            statusResposta,
            {
              erro:
                statusResposta === 500
                  ? 'Erro interno. Tente novamente.'
                  : erro.message,
            },
          );
        }
      }
    },
  );

  return {
    server: servidor,
    banco,
    fechar: () =>
      new Promise((resolver) => {
        servidor.close(() => {
          banco.close();
          resolver();
        });
      }),
  };
}


function criarConsultas(banco) {
  return {
    userPorEmail:
      banco.prepare(
        'SELECT * FROM users WHERE email=?',
      ),
    novoUser:
      banco.prepare(
        'INSERT INTO users'
        + '(email,nome,senha_hash,criado_em)'
        + ' VALUES(?,?,?,?)',
      ),
    novaSessao:
      banco.prepare(
        'INSERT INTO sessions'
        + '(token_hash,expira_em,user_id)'
        + ' VALUES(?,?,?)',
      ),
    sessao:
      banco.prepare(
        'SELECT u.id,u.email,u.nome'
        + ' FROM sessions s'
        + ' JOIN users u ON u.id=s.user_id'
        + ' WHERE s.token_hash=? AND s.expira_em>?',
      ),
    delSessao:
      banco.prepare(
        'DELETE FROM sessions WHERE token_hash=?',
      ),
    limpaSessoes:
      banco.prepare(
        'DELETE FROM sessions WHERE expira_em<=?',
      ),
    delUser:
      banco.prepare(
        'DELETE FROM users WHERE id=?',
      ),
    txs:
      banco.prepare(
        'SELECT * FROM transactions'
        + ' WHERE user_id=? ORDER BY data,id',
      ),
    gls:
      banco.prepare(
        'SELECT * FROM goals'
        + ' WHERE user_id=? ORDER BY id',
      ),
    cfg:
      banco.prepare(
        'SELECT * FROM settings WHERE user_id=?',
      ),
    delTx:
      banco.prepare(
        'DELETE FROM transactions WHERE user_id=?',
      ),
    delGl:
      banco.prepare(
        'DELETE FROM goals WHERE user_id=?',
      ),
    insTx:
      banco.prepare(
        'INSERT INTO transactions'
        + '(user_id,ext_id,descricao,valor_centavos,'
        + 'tipo,categoria,data,natureza,setup)'
        + ' VALUES(?,?,?,?,?,?,?,?,?)',
      ),
    insGl:
      banco.prepare(
        'INSERT INTO goals'
        + '(user_id,ext_id,nome,alvo_centavos,'
        + 'guardado_centavos,prazo,tipo,criada)'
        + ' VALUES(?,?,?,?,?,?,?,?)',
      ),
    upCfg:
      banco.prepare(
        'INSERT INTO settings'
        + '(user_id,perfil,orcamento,criado)'
        + ' VALUES(?,?,?,?)'
        + ' ON CONFLICT(user_id) DO UPDATE SET'
        + ' perfil=excluded.perfil,'
        + ' orcamento=excluded.orcamento,'
        + ' criado=excluded.criado',
      ),
  };
}


module.exports = { criar };

if (require.main === module) {
  const { server } = criar();
  const porta = Number(process.env.PORT) || 3000;

  server.listen(porta, () => {
    console.log(
      `Equilibra em http://localhost:${porta}`,
    );
  });
}
