const CATEGORIAS = [
  "Moradia",
  "Alimentação",
  "Transporte",
  "Saúde",
  "Educação",
  "Lazer",
  "Assinaturas",
  "Compras pessoais",
  "Contas básicas",
  "Dívidas e parcelas",
  "Investimentos",
  "Outros",
];
const CORES = [
  "#0F3D2E",
  "#2F7D5B",
  "#7FD6A4",
  "#B07A12",
  "#B4412F",
  "#5A6F9E",
  "#8A6FB0",
  "#C98A5A",
  "#4E8E96",
  "#7A7A52",
  "#1E5F4B",
  "#9AA7A0",
];
const reais = (numero) =>
  (numero || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const percentual = (numero) =>
  (isFinite(numero) ? numero : 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) +
  "%";
const escaparHtml = (estatistica) =>
  String(estatistica).replace(
    /[&<>"]/g,
    (categoria) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[categoria],
  );
let estado = null,
  usuarioAtual = null;
const lerLocalStorage = (chave) => {
  try {
    return JSON.parse(localStorage.getItem(chave) || "null");
  } catch (elemento) {
    return null;
  }
};
const salvarLocalStorage = (chave, valor) => {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch (elemento) {}
};
const estadoNovo = () => ({
  tx: [],
  goals: [],
  perfil: null,
  created: new Date().toISOString().slice(0, 10),
});
let NOME_USUARIO_API = "";
const indicarNuvem = (listaTransacoes) => {
  const elemento = document.getElementById("nuvem");
  if (elemento) elemento.textContent = listaTransacoes;
};
async function chamarApi(mesConsultado, usuario, corpo) {
  const resultado = await fetch(usuario, {
    method: mesConsultado,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "equilibra",
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  let dadosJson = null;
  try {
    dadosJson = await resultado.json();
  } catch (elemento) {}
  if (!resultado.ok) {
    const erro = new Error((dadosJson && dadosJson.erro) || "Erro inesperado.");
    erro.status = resultado.status;
    throw erro;
  }
  return dadosJson;
}
let temporizadorSalvar = null,
  salvando = false,
  alterado = false;
function salvar() {
  if (!usuarioAtual) return;
  alterado = true;
  indicarNuvem("Salvando…");
  clearTimeout(temporizadorSalvar);
  temporizadorSalvar = setTimeout(enviarEstado, 700);
}
async function enviarEstado() {
  if (salvando) {
    temporizadorSalvar = setTimeout(enviarEstado, 400);
    return;
  }
  salvando = true;
  alterado = false;
  try {
    await chamarApi("PUT", "/api/estado", estado);
    if (!alterado) indicarNuvem("Salvo no banco de dados");
  } catch (elemento) {
    indicarNuvem(
      elemento.status === 401
        ? "Sessão expirada. Entre novamente."
        : "Não foi possível salvar: " + elemento.message,
    );
    if (elemento.status === 401) {
      usuarioAtual = null;
      estado = null;
      renderizar();
    }
  }
  salvando = false;
}
function entrar(usuario, estadoRecebido) {
  usuarioAtual = usuario.email;
  NOME_USUARIO_API = usuario.nome;
  estado = Object.assign(estadoNovo(), estadoRecebido || {});
  if (!estado.tx) estado.tx = [];
  if (!estado.goals) estado.goals = [];
  pagina = !estado.perfil && !estado.tx.length ? "config" : "painel";
  indicarNuvem("Conectado ao banco de dados");
  renderizar();
}
const dataHoje = new Date().toISOString().slice(0, 10);
let pagina = "painel",
  mesAtual = dataHoje.slice(0, 7),
  edicao = null;
const selecionar = (estatistica) => document.querySelector(estatistica);
function estatisticas(mesConsultado) {
  const listaTransacoes = estado.tx.filter((transacao) => transacao.date.slice(0, 7) === mesConsultado);
  const receitas = listaTransacoes.filter((transacao) => transacao.type === "r").reduce((acumulador, transacao) => acumulador + transacao.val, 0);
  const consumo = listaTransacoes
    .filter((transacao) => transacao.type === "d" && transacao.cat !== "Investimentos")
    .reduce((acumulador, transacao) => acumulador + transacao.val, 0);
  const investimentos = listaTransacoes
    .filter((transacao) => transacao.type === "d" && transacao.cat === "Investimentos")
    .reduce((acumulador, transacao) => acumulador + transacao.val, 0);
  const dividasMes = listaTransacoes
    .filter((transacao) => transacao.type === "d" && transacao.cat === "Dívidas e parcelas")
    .reduce((acumulador, transacao) => acumulador + transacao.val, 0);
  const porCategoria = {};
  listaTransacoes.filter((transacao) => transacao.type === "d" && transacao.cat !== "Investimentos").forEach(
    (transacao) => (porCategoria[transacao.cat] = (porCategoria[transacao.cat] || 0) + transacao.val),
  );
  return {
    n: listaTransacoes.length,
    receitas,
    consumo,
    investimentos,
    dividasMes,
    porCategoria,
    rec: receitas,
    cons: consumo,
    inv: investimentos,
    dev: dividasMes,
    por: porCategoria,
    saldo: receitas - consumo - investimentos,
    taxa: receitas > 0 ? ((receitas - consumo) / receitas) * 100 : null,
    comp: receitas > 0 ? (consumo / receitas) * 100 : null,
  };
}
function listarMeses(numero) {
  const resultado = [],
    data = new Date();
  data.setDate(1);
  for (let indice = numero - 1; indice >= 0; indice--) {
    const transacao = new Date(data.getFullYear(), data.getMonth() - indice, 1);
    resultado.push(transacao.getFullYear() + "-" + String(transacao.getMonth() + 1).padStart(2, "0"));
  }
  return resultado;
}
const nomeMes = (mesConsultado) =>
  new Date(mesConsultado + "-15").toLocaleDateString("pt-BR", {
    month: "short",
    year: "2-digit",
  });
function avaliarSaude(estatistica) {
  if (estatistica.n < 3 || estatistica.rec <= 0)
    return {
      t: "Dados insuficientes",
      d: "Registre sua renda e pelo menos algumas despesas do mês para receber uma análise. Não classificamos sem dados.",
    };
  if (estatistica.comp <= 70)
    return {
      t: "Situação estável",
      d: `Suas despesas de consumo usam ${percentual(estatistica.comp)} da renda do mês e sobram ${reais(estatistica.rec - estatistica.cons)}.`,
    };
  if (estatistica.comp <= 90)
    return {
      t: "Atenção aos gastos",
      d: `Suas despesas de consumo usam ${percentual(estatistica.comp)} da renda. A margem é pequena (${reais(estatistica.rec - estatistica.cons)}).`,
    };
  return {
    t: "Orçamento comprometido",
    d: `Suas despesas de consumo usam ${percentual(estatistica.comp)} da renda do mês.`,
  };
}
function gerarDica(estatistica) {
  const elemento = Object.entries(estatistica.por).sort((acumulador, corpo) => corpo[1] - acumulador[1])[0];
  if (!elemento || estatistica.rec <= 0) return "";
  const red = Math.round((elemento[1] * 0.1) / 10) * 10 || 10;
  return `<p><b>O que está acontecendo:</b> ${escaparHtml(elemento[0])} é sua maior categoria, com ${reais(elemento[1])} (${percentual((elemento[1] / estatistica.rec) * 100)} da renda).<br><b>Ação prática:</b> reduzir ${reais(red)} por mês nessa categoria.<br><b>Economia estimada:</b> ${reais(red * 12)} em 12 meses, sem considerar rendimentos.</p>`;
}
function renderizar() {
  document.body.classList.toggle("out", !usuarioAtual);
  if (!usuarioAtual) {
    selecionar("#app").innerHTML = autenticacao();
    ligarAutenticacao();
    ligarEventosGerais();
    return;
  }
  document
    .querySelectorAll("nav button[data-p]")
    .forEach((corpo) => corpo.classList.toggle("on", corpo.dataset.p === pagina));
  selecionar("#app").innerHTML = {
    painel,
    mov: movimentacoes,
    movimentacoes,
    orc: orcamento,
    orcamento,
    metas,
    inv: investimentos,
    investimentos,
    evo: evolucao,
    evolucao,
    config: configuracao,
    configuracao,
  }[pagina]();
  ligarEventosPagina();
  ligarEventosGerais();
}
function painel() {
  const estatistica = estatisticas(mesAtual),
    cabecalho = avaliarSaude(estatistica),
    listaMeses = listarMeses(6),
    situacao = listaMeses.map(estatisticas),
    valorMaximo = Math.max(1, ...situacao.map((transacao) => Math.max(transacao.rec, transacao.cons)));
  const total = Object.values(estatistica.por).reduce((acumulador, corpo) => acumulador + corpo, 0);
  let acumulado = 0;
  const entradasCategorias = Object.entries(estatistica.por).sort((acumulador, corpo) => corpo[1] - acumulador[1]);
  const gradienteConico = entradasCategorias
    .map(([categoria, valor]) => {
      const acumulador = (acumulado / total) * 100;
      acumulado += valor;
      return `${CORES[CATEGORIAS.indexOf(categoria)]} ${acumulador}% ${(acumulado / total) * 100}%`;
    })
    .join(",");
  const dividas = estado.goals
    .filter((gastosEssenciais) => gastosEssenciais.tipo === "divida")
    .reduce((acumulador, gastosEssenciais) => acumulador + Math.max(0, gastosEssenciais.target - gastosEssenciais.saved), 0);
  return `<h2>Painel</h2><p class="sub">Dados inseridos por você, calculados no seu navegador.</p>
  <label style="max-width:180px;margin-bottom:12px">Mês<input type="month" id="mes" value="${mesAtual}"></label>
  <div class="grid">
  <div class="card"><div class="k">Renda do mês</div><div class="v">${reais(estatistica.rec)}</div></div>
  <div class="card"><div class="k">Despesas de consumo</div><div class="v">${reais(estatistica.cons)}</div></div>
  <div class="card"><div class="k">Investido</div><div class="v">${reais(estatistica.inv)}</div></div>
  <div class="card"><div class="k">Saldo livre</div><div class="v ${estatistica.saldo < 0 ? "neg" : "pos"}">${reais(estatistica.saldo)}</div></div>
  <div class="card"><div class="k">Taxa de economia</div><div class="v">${estatistica.taxa === null ? "–" : percentual(estatistica.taxa)}</div></div>
  <div class="card"><div class="k">Renda comprometida</div><div class="v">${estatistica.comp === null ? "–" : percentual(estatistica.comp)}</div></div>
  <div class="card"><div class="k">Parcelas e dívidas no mês</div><div class="v">${reais(estatistica.dev)}</div></div>
  <div class="card"><div class="k">Dívidas pendentes (metas)</div><div class="v">${reais(dividas)}</div></div></div>
  ${cartaoReserva()}${alertasOrcamento(estatistica)}<div class="card"><b>Saúde financeira: <span class="badge">${cabecalho.t}</span></b><p>${cabecalho.d}</p>${gerarDica(estatistica)}
  <p class="note">Critério: despesas de consumo ÷ renda líquida do mês (até 70% estável, até 90% atenção, acima disso comprometido). Aportes em investimentos não contam como consumo. Renda baixa por si só não gera classificação negativa.</p></div>
  <div class="card"><b>Receitas x despesas (6 meses)</b>
  <svg viewBox="0 0 360 150" width="100%" role="img" aria-label="Receitas e despesas por mês">${listaMeses
    .map((mesConsultado, indice) => {
      const transacao = 10 + indice * 58,
        acumulador = (situacao[indice].rec / valorMaximo) * 100,
        corpo = (situacao[indice].cons / valorMaximo) * 100;
      return `<rect x="${transacao}" y="${120 - acumulador}" width="22" height="${acumulador}" fill="var(--gl)" rx="3"/><rect x="${transacao + 24}" y="${120 - corpo}" width="22" height="${corpo}" fill="var(--bad)" rx="3"/><text x="${transacao + 23}" y="140" font-size="10" text-anchor="middle" fill="var(--mut)">${nomeMes(mesConsultado)}</text>`;
    })
    .join("")}</svg>
  <span class="k"><i class="dot" style="background:var(--gl)"></i>Receitas <i class="dot" style="background:var(--bad);margin-left:10px"></i>Despesas de consumo</span></div>
  <div class="card"><b>Despesas por categoria</b><div class="row" style="margin-top:10px">${total ? `<div class="donut" style="background:conic-gradient(${gradienteConico})" role="img" aria-label="Distribuição por categoria"></div><div>${entradasCategorias.map(([categoria, valor]) => `<div><i class="dot" style="background:${CORES[CATEGORIAS.indexOf(categoria)]}"></i>${escaparHtml(categoria)}: ${reais(valor)} (${percentual((valor / total) * 100)})</div>`).join("")}</div>` : `<p class="k">Sem despesas neste mês. Registre uma em Movimentações.</p>`}</div></div>`;
}
function movimentacoes() {
  const elemento = edicao ? estado.tx.find((transacao) => transacao.id === edicao) : null;
  const list = [...estado.tx].sort((acumulador, corpo) => corpo.date.localeCompare(acumulador.date));
  return `<h2>Movimentações</h2><p class="sub">Entradas e saídas registradas manualmente. A plataforma não consulta seu banco.</p>
  <div class="card"><form id="fm"><label>Descrição<input name="desc" required maxlength="80" value="${elemento ? escaparHtml(elemento.desc) : ""}"></label>
  <label>Valor (R$)<input name="val" type="number" step="0.01" min="0.01" required value="${elemento ? elemento.val : ""}"></label>
  <label>Tipo<select name="type"><option value="d">Despesa</option><option value="r" ${elemento && elemento.type === "r" ? "selected" : ""}>Receita</option></select></label>
  <label>Categoria<select name="cat">${CATEGORIAS.map((categoria) => `<option ${elemento && elemento.cat === categoria ? "selected" : ""}>${categoria}</option>`).join("")}</select></label>
  <label>Data<input name="date" type="date" required value="${elemento ? elemento.date : dataHoje}"></label>
  <label>Natureza<select name="kind">${["variável", "fixa", "parcelada"].map((chave) => `<option ${elemento && elemento.kind === chave ? "selected" : ""}>${chave}</option>`).join("")}</select></label>
  <button class="btn">${elemento ? "Salvar alterações" : "Adicionar"}</button></form></div>
  <div class="card scroll"><input id="busca" placeholder="Buscar descrição" style="margin-bottom:10px;width:100%"><table><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Valor</th><th></th></tr>
  ${list.length ? list.map((transacao) => `<tr data-q="${escaparHtml(transacao.desc.toLowerCase())}"><td>${transacao.date.split("-").reverse().join("/")}</td><td>${escaparHtml(transacao.desc)}</td><td>${escaparHtml(transacao.cat)}</td><td class="${transacao.type === "r" ? "pos" : "neg"}">${transacao.type === "r" ? "+" : "−"}${reais(transacao.val)}</td><td><button class="btn s" data-e="${transacao.id}">Editar</button> <button class="btn s" data-x="${transacao.id}">Excluir</button></td></tr>`).join("") : `<tr><td colspan="5">Nenhuma movimentação ainda. Comece registrando sua renda do mês.</td></tr>`}</table></div>`;
}
function metas() {
  return `<h2>Metas</h2><p class="sub">Defina objetivos e veja quanto guardar por mês.</p>
  <div class="card"><form id="fg"><label>Nome<input name="name" required maxlength="60"></label><label>Valor desejado<input name="target" type="number" min="1" step="0.01" required></label><label>Já acumulado<input name="saved" type="number" min="0" step="0.01" value="0"></label><label>Prazo<input name="deadline" type="date" required></label>
  <label>Tipo<select name="tipo"><option value="meta">Meta</option><option value="divida">Dívida a quitar</option></select></label><button class="btn">Criar meta</button></form></div>
  ${
    estado.goals.length
      ? estado.goals
          .map((gastosEssenciais) => {
            const progresso = Math.min(100, (gastosEssenciais.saved / gastosEssenciais.target) * 100),
              mesesRestantes = Math.max(
                0,
                (new Date(gastosEssenciais.deadline) - new Date(dataHoje)) / 2629800000,
              ),
              falta = Math.max(0, gastosEssenciais.target - gastosEssenciais.saved);
            return `<div class="card"><b>${escaparHtml(gastosEssenciais.name)}</b> ${gastosEssenciais.tipo === "divida" ? '<span class="badge">dívida</span>' : ""}<div class="bar" style="margin:8px 0"><i style="width:${progresso}%"></i></div>
  <div class="k">${reais(gastosEssenciais.saved)} de ${reais(gastosEssenciais.target)} (${percentual(progresso)}). Faltam ${reais(falta)}.</div>
  <div>${falta === 0 ? "Meta atingida." : mesesRestantes < 1 ? "O prazo é menor que um mês: guarde o valor restante de uma vez ou estenda o prazo." : `Para chegar no prazo: <b>${reais(falta / Math.ceil(mesesRestantes))}</b> por mês durante ${Math.ceil(mesesRestantes)} meses.`}</div>
  <form data-a="${gastosEssenciais.id}" style="margin-top:8px;grid-template-columns:140px auto auto"><input name="add" type="number" step="0.01" min="0.01" placeholder="Valor" required><button class="btn">Adicionar valor</button><button type="button" class="btn s" data-gx="${gastosEssenciais.id}">Excluir</button></form></div>`;
          })
          .join("")
      : `<div class="card k">Nenhuma meta ainda. Crie a primeira acima, como uma reserva de emergência ou uma viagem.</div>`
  }`;
}
function investimentos() {
  return `<h2>Investimentos</h2><p class="sub">Simulador educativo. Não é recomendação de investimento nem promessa de ganho.</p>
  <div class="card"><b>Quanto cabe no seu orçamento</b><p id="cap"></p></div>
  <div class="card"><form id="fs"><label>Valor inicial (R$)<input name="ini" type="number" min="0" value="0"></label><label>Aporte mensal (R$)<input name="ap" type="number" min="0" value="300"></label><label>Prazo (anos)<input name="anos" type="number" min="1" max="50" value="5"></label><label>Inflação anual (%)<input name="inf" type="number" step="0.1" value="4.5"></label><button class="btn">Simular</button></form></div>
  <div class="card scroll" id="sim"></div>
  <div class="card"><b>Conceitos rápidos</b>
  <p><b>Juros compostos:</b> o rendimento de cada mês passa a render também. Quanto maior o prazo, maior o efeito.</p>
  <p><b>Reserva de emergência:</b> dinheiro de liquidez imediata, em geral de 3 a 6 meses de despesas essenciais, antes de assumir riscos.</p>
  <p><b>Risco, liquidez e rentabilidade:</b> raramente se maximiza os três ao mesmo tempo. Confira taxas, imposto de renda e prazos de resgate de cada produto.</p>
  <p class="note">Esta versão não consulta taxas de mercado. As taxas abaixo são hipóteses que você pode alterar: confirme valores atuais em fontes oficiais como Banco Central e Tesouro Direto.</p></div>`;
}
function simular(formulario) {
  const valorInicial = +formulario.ini.value || 0,
    aporteMensal = +formulario.ap.value || 0,
    numero = Math.round((+formulario.anos.value || 1) * 12),
    inf = +formulario.inf.value || 0;
  const cenarios = [
    ["Conservador", 6],
    ["Intermediário", 9],
    ["Otimista", 12],
  ];
  const linhasResultado = cenarios
    .map(([nomeCenario, acumulador]) => {
      const indice = Math.pow(1 + acumulador / 100, 1 / 12) - 1;
      let estatistica = valorInicial;
      for (let chave = 0; chave < numero; chave++) estatistica = estatistica * (1 + indice) + aporteMensal;
      const total = valorInicial + aporteMensal * numero,
        valorReal = estatistica / Math.pow(1 + inf / 100, numero / 12);
      return `<tr><td>${nomeCenario} (${acumulador}% a.a.)</td><td>${reais(total)}</td><td>${reais(estatistica - total)}</td><td><b>${reais(estatistica)}</b></td><td>${reais(valorReal)}</td></tr>`;
    })
    .join("");
  selecionar("#sim").innerHTML =
    `<table><tr><th>Cenário (hipótese)</th><th>Total aportado</th><th>Rendimento bruto</th><th>Saldo final bruto</th><th>Em valores de hoje</th></tr>${linhasResultado}</table><p class="note">Valores brutos, sem imposto de renda nem taxas, e não garantidos. A coluna final desconta a inflação informada.</p>`;
}
function evolucao() {
  const listaMeses = [...new Set(estado.tx.map((transacao) => transacao.date.slice(0, 7)))].sort();
  if (!listaMeses.length)
    return `<h2>Minha Evolução</h2><p class="sub">Sua linha do tempo aparece conforme você registra dados.</p><div class="card k">Ainda não há registros. Adicione movimentações para ver sua evolução.</div>`;
  const acumulador = estatisticas(listaMeses[0]),
    corpo = estatisticas(listaMeses[listaMeses.length - 1]),
    eventos = [];
  eventos.push([estado.created, "Entrada na plataforma"]);
  const transacoesOrdenadas = [...estado.tx].sort((transacao, y) => transacao.date.localeCompare(y.date));
  const resultado = transacoesOrdenadas.find((transacao) => transacao.type === "r"),
    data = transacoesOrdenadas.find((transacao) => transacao.type === "d");
  if (resultado) eventos.push([resultado.date, "Primeira receita registrada: " + escaparHtml(resultado.desc)]);
  if (data) eventos.push([data.date, "Primeira despesa registrada: " + escaparHtml(data.desc)]);
  const primeiroMesPositivo = listaMeses.find((mesConsultado) => estatisticas(mesConsultado).saldo > 0);
  if (primeiroMesPositivo)
    eventos.push([
      primeiroMesPositivo + "-01",
      "Primeiro mês com saldo positivo (" + nomeMes(primeiroMesPositivo) + ")",
    ]);
  estado.goals.forEach((gastosEssenciais) => {
    eventos.push([gastosEssenciais.created || estado.created, "Meta criada: " + escaparHtml(gastosEssenciais.name)]);
    if (gastosEssenciais.saved >= gastosEssenciais.target) eventos.push([dataHoje, "Meta atingida: " + escaparHtml(gastosEssenciais.name)]);
  });
  eventos.sort((transacao, y) => transacao[0].localeCompare(y[0]));
  const comparacao =
    listaMeses.length > 1
      ? `<table><tr><th></th><th>${nomeMes(listaMeses[0])}</th><th>${nomeMes(listaMeses[listaMeses.length - 1])}</th></tr><tr><td>Renda</td><td>${reais(acumulador.rec)}</td><td>${reais(corpo.rec)}</td></tr><tr><td>Despesas de consumo</td><td>${reais(acumulador.cons)}</td><td>${reais(corpo.cons)}</td></tr><tr><td>Investido</td><td>${reais(acumulador.inv)}</td><td>${reais(corpo.inv)}</td></tr><tr><td>Taxa de economia</td><td>${acumulador.taxa === null ? "–" : percentual(acumulador.taxa)}</td><td>${corpo.taxa === null ? "–" : percentual(corpo.taxa)}</td></tr></table>`
      : `<p class="k">Registre dados de outro mês para comparar com o primeiro.</p>`;
  return `<h2>Minha Evolução</h2><p class="sub">Calculada só com o que você registrou. Não há histórico anterior ao seu cadastro.</p><div class="card"><b>Primeiro mês x mês mais recente</b>${comparacao}</div><div class="card"><b>Linha do tempo</b><div class="tl" style="margin-top:12px">${eventos.map(([dt, listaTransacoes]) => `<div><b>${dt.split("-").reverse().join("/")}</b><br>${listaTransacoes}</div>`).join("")}</div></div>`;
}
const LOGO =
    "data:image/webp;base64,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",
  LOGON =
    "data:image/webp;base64,UklGRuISAABXRUJQVlA4INYSAACwTACdASrwAJYAPj0cjEQiIaGUKNV4IAPEsbdwuUh1zK7BTWHwPNetH+g3E04vdTnH/0vrm/SX/E9wf9Rf1d67XmD/of+i/ZL3jPSv/o/UA/vv+362b9t/Yr8uL9zPhc/tX/K9LTNPP6d2k/2P8nuy78+e0nN1iWfF/tt96/sP7gecr44/HD+69QX8Z/lv9p/JP8luQoAB+Pfz3/Af2/9zP77zv+IB+sf+i+3DnvPT/YA/nf9Q/5n92/Ij6X/6X/3/5Dz7/nf+I/6n+W+Aj+S/0z/bf3b/Mf+3/Sf/////ed7L/3Y9mj9tDXpZcy25/B7oy3q5kXLqPErfvRFbPeE8OAWcJRE92l9HXzMCrr22H9d/Fjy+T2IIQLKFI+qOe2TDza0Ilwi1GreKEnsM4X06GYv/iGdKHfOjVvFWssw82s242Y/vvGnBx93/wVn/9VJFHbM3vWMT99+cvybWhOv9X+4BIFfRNpEhU5na7yr0Srnjeu2zY8cRmeSx+Dm7Qtb6J5kkAqlwQnhCanEQPk690lOaRZwBLLAL5/XyE9jOWI+F7Q7nqsBZj8sD4tBsa7zdt+ylgMBEjVZZinLV7vTxN4vmyMOOZDtkPAz759BhzXCYKz+wFs53wTZsiMiSV2ZBeEZxc8DYy3Q7RisnndHgGMOU8slz6f/KXFsDWcOgZLiRA8+GVktElaDX7oZ5vDnkgejqcohN8ERt7OPLrPt1glg++fWz27YLB0tVC5wyDIzbkKzWqdyCkIVVCMvx3h/QD4q4WUshcRYQjyz6j9HTQIp5JAQdXYc2j7gz1JX3CnRMc6A2YIp561vpc3gAAP7/vAgFWM+T3QuJfbmAd7T8zgdMfTfFMR5yG6mWfBhi6kyoRIl0bYSisx7r5NUq706881xfrZNVaM9kHRgV68wdArhtPha26+E2L0siC7YddJVwKUrfDxfNl+h5YICBDpRFNyQrw8cF5jj9/2QZjQiBJjIbYGSPoAO/EX/F5rklV5+vRfNnIHA2OCyRfRMfnbi5YOMuNXIBEjIXjwyKzaXE1LCvD39PxmWX0aHG15t3Qdd4zI2X1+hNfbDKreKYBMY+Hxgakm0miVEPKS66zFbMM13LYiBQaz2eZQVwwj8+oi7BnWuOHjWNG7uIFVRG2UPE6vQgL+Kn6ImERJxU9ry+lyIzuEoYCZhl1bMecU1YcOY54IM+kvvpTme5PXnVlMTU0A+RwXOxJ/OrJfYlw7zlYROYVI1kO2LQyixCocXYKz7IDXjAUWYZx+MubXiHhD/tja1WfmFlJcsLmun7h7qZSu/otps1Q5Pj2oQG/KM5jS9tomI2jEA0TD4GJIHImnCCO54gIUXZHIygOhozgq5Y2dOoqsP566mX9A33hW61qV1o+/qgRcYsjtEh62EyPpVsIFn2OkULW8Fy6/rxbBl1arCYAkQWMpmQ/BFFRoE4l+wPDjTWwnrcOKVtNODRltHcJpBCzgD8Xf4BJHL+YmNJdrE2382D0cAWtlLuHQDhOVbr/mc1eybEXAIHZ/3kpFpFecZeKY/3O+AMwt0O28WlbeJW7WwoNECZOhUkS4tW+YPxw+Bz0+mMSrMRZdw5hDXHL1c743rf3fvMN8Jwmw0KIyvGRhyOCsdhE6mB42/YpHjOEWftvuyofphH6d/rUt2KS4rGY5f/RM1J5Xb6gRRAdGBHzjLPcbJsvFb4foUl4R/BReGo+2EXfmWYIYQHFRepHSOznRucfoismG0ymrDdrAvcrifWbzkelPfzlijeMCk+05WNFSWL/gSmxdn+mTgsL+uiv22qwfy2JF3E+/pm0Cl00rqvfpcblZWecbABYkJ5VBC+6bsSBFaLKCvNX4iK6eX3+A7mwRFd63u3GdXrh0O6GJddJ036XWE4jTUSpOZdiTxNX0ap/Ocd7o56S6FVLmTvDQX30WGNiJ/mmHE/aSA3547qSM85Wli2bgXEmGo1puoPvZg8YMRB1QqnK1wCzAfclRfYlNfYmsTk2yUgCw4TKQTjrTiDFXPkt+dE9D9nz0MQisdJ2OMsBOrickLuo5Ux/ak9A4boCb35Gt5fPhdXHwmWGf2WEHCG2mQnYPeawQyo27zBIA4MSL53OBO3uvo1jkQKhGK9y6kVV0LbPcDf+7FqdeVQ5wVUZLkwkLsv3e8gtgGdoItH+px0lnjyu0U4hUo77CC/JtDC/KPLtXdc8mz+V0zT1HoWp/4CSCyGhZ1hvZRm3C//seoWuWwncfiOCtsRIlQ4rikWzQ/l8PV7gVH+Oum2M0RiNKWjKFnDMlb9wIimMGphuHBHXiZCJ5WLEq+ss+Hl5ulfAmrbpQH717eho77/NSuwi/CUu+Qdi8DAKNvzqYa8rGGirICsCnIOW/TOkP5ajuUspibIB+jiXThoOC/HXUCTrSMUUAJNv9KqD2aHBUkSzztrneV8BIs06MgkMcKLSp6y+U16I6mdALeUrr62mDwJzri0x9KpNPRBd6kjKO+5+Vx3c53gpfkdfKQCja6+HOflVADA1WVleO84S/5xABcY0knkD4mCUygXXWLH9gchnOUjOxk/szUK2PCYyvCTmY8o8i/v9d+VbmNAOrpZvz0rYnXA7rKGwe0Z2fInZu7eUE2/0//5rV4YLntc/8LNfsae4JS068lsh7hq8v+3w7fMWcvaymvkZToA2ZHJ8gR/CLSZvO+JlnJyoSFEBUkQUB3bijlgUfrxglaFggAGPgSvEz9srRra4jXkzSXyVcVHv0m942JZBAS+udyqyWnno1sPWmUJDd6Vncw19XvcadO234C/r0NttA0gGVNR8nQhyKv8CCrar2JW18K/uG0uSPK5U8ZmtcZB+9z75sKRT+qitttSACSlIuiaqkLLD/aoU0vGUOM4BpGGAIdD5kzaJ+b+2mxQld1XUX+daEQPn3cgCCn2N9MDEHNI1CRqwuMCaTNAMVH6lU5mZ/xiU0kQ2kt6kvhJqPVljjM6yIa/H2Ft5Rn9UDfP/DIfKqyYyg4R7VAnsifZ/ZLMQoFral+RbbGpdrjUCF72WTTH4Ow/v4UQEOEKmhdue5yWMHpan76+b0+TzCT5HX6pcIzFdF+Wy9tfU7dYiFfmzjWo339JCxXQQwh7jfyShIVK588JSKjlhDJoAHXzM+XnikuF95QC31OtHACK6izfeLOW7ifylZoWG245cN9ULSmsPYwQpbtoOH6TNMBUj7lfOkvPr3NSSb3L2RjrShk8rGQQgwgxMHQsEmNSKjeBiQbrW3+G5F9GnOjZOkE04DtFUJfXK4zv4pVMWOL+uuQKAiKUDFBUrI49bR8pzUsQBFFuUNZDhzcOMMWw7hwg+9ZZoFxCxd3YIIu2E2QKWsP1PX38Zdevbz4GdH+139LRcbea9MfyeFJ+F7IarwOPtjCfRTMqMvrGjn3TzRWDD73WTBuzBNxjrWwW1kACTPwGeAjIj+1n2d7CmQb+VTvgHqq3fX5SagJDKVWTAIGkEa36//tAbvQSU5huSegzO5/L/QW3nG2T7SHh5fgIIsWwYbImQz0Cm0/AK1X/EaVshr7/y1I6hBb/+AytL/N1+P+bf5NNG+qazD6v98uWEyaS1nF6YZRFmSATS6ENYfhZ27x6NTxM8Vikm1yS7EtexsoJk8tQccRZljebsUSM6ucx9/VjsOqxsUyLCY25jiMdJdgM+Q4p4LfDRv/+Q8s6AF7g5GmBEDBiVnjjIjOtUuSKtSF6zQlbuzEeljk3JJzZDqIAbjpx7LIAX4SsMlotT8+1g/nGh1j8UbjWLXTWriEqAK51G99Z60dFVwJ9grff/n/PuZo3bPPrE1+RyH5T/ASnyCO4moH5tGOCOj+CBPFq0//0jdYKrrA5rf0/br2W+6buDm5dDsBFZRx/Dc8+CABMYrC+GasbOCc3r+Vo/M36hvlERyIVh7335wx1RRxMAx4Kh3P680CZOWk2LzOBK7jWKJiyYjZUbM9uJFmPmJfnO39xTW9HE+RbMNPZh+7M1D+suWOhm5BElEwQhXdUfkLwJz+JgJLxdnGE7WHXaKoS+gA9lh4OjUT5LZ1eAf88YeUojRCxw4t5kC3WWACZZOn9YqeLVDRQnLT9ZYBjLl0cN9PqFW1S/akGzjw18Eh7dLVXGj/+FPGhsHTXm+ZkXMO+RmLjwOW7qQo1yQtGMrOVjdh/9Y+OIxkeq9Mbgqhqd5HP8KtazDiN9YGZCSkCiDu/W60bWbQXsr5mQ//rrRzQ9atO5Yj3D7T3j63upDzSl/ACDdwzYkE+F9Bxk7Nid+Zkt+GoSOtZTkyAkVYzw0+V4Ag1Vr7Thd9p+SrQrLrXKC2dsG1d/5Qabngi9ggtkWSbn2/WHpCyX6S/CX3gntgsSpNiK0mzpHAp4fcFpbLngmy/gmgsVsCrCbQ5oun7UMsWt3lF0BxGTPs0qysyL+dqrltmZEX/KiCuQGt0F2Q5Tj9FK8/h3hGEwBHbe9Qmgc7JX8CSzc7p2cL3NvSMBszU7SlgS4q54bqOw90t5AlZ1syhfrJ129IJ0Mwrqoi4oaj9oglTMXBcdoOU0mkGSrY9vdOCI80laB1R1Huy0dn/vxLRyzaofjUwsJ85u7dw/5dcx091MNmLJis/uC42zMONWM8RcbHxMWvi1Scu7DhiGZlndOn8Z8Ja9/Ul0zvmePlEylPtJecr4EBGM6H0k8rTaswulx8Vfj4jXqqTKcL0Xo3LMrHxVFCCPvN9T336Vz0KbMitBWcEB2aWf2tECdyV6V94NdlqjfajkAXopk9nICY1txBW9Qa+U7L+j/j+KUjxujqE/i26q7s/DLXP2tYGtEmQv9BunePRNxEzmLTZUqSACOXt1aGE5E3QkbhASb750ed7OKC5uecwBJrDb3jtTf6ipaxrK5ZgE/hkYvJj36wd5E57VVErMFvQY46r9Y9Ouvbt0SSvyVJ2O6E0sJb0P/o+GcQhT0FmCjGkZ3PGeUtbm8kMS8hPUyMGnUJsXO617m+5WDhfZB8aIB96xLyvRvsZf9K1/rhVfVud46ng+6jbBvwqKzHcFsT47b67RnQAjmIB6F7InXr/g5YCrWehV11oJM1P29gSbW+/4GsC4wz4o3QTLN283/LuBXxIk0xKM+TAKu4As7+3q9efT7TKrrgqfBtwmTy96vHDLKI/6toU48qG+6dHjt96voljkqW8L6l1vkBNZ/hz12wIgPTeb1NtYsluCPoQcdiJW+7ODJkRtnZujbF544y1jEgPF/MtZ37dikMssfVYUm3TBp3w/8CWog8/wXc/lILe3zoi4EM84YGA+oVOcZk0bEtlYCyWGq4Wky8kFSLhbYah2XPBx+4BgdToiZUjt9IyzB66ooqz4GjCAwPOIHIUDznurqhqgoSmp5RcoPoCVu4J3tS51NMmHwznGJxhMrnU2ZOAEtgZb9nN/GkTG+YuhL5sDLBGDo9FdsZ4dv5kzE2VXfjZcw6W2/MZ4rD/uOa7oEDO4nsJQgUu4f8L7PDz6Dk06X5BMEXB0Kg7zss7z505NOwLwNjeqgLsEmDYcgmZ6cJgTO4ZXD5xMroVbgyEAVO8QwJJeWaHB7oHE1Mkua36uAtMVHO5X6dKgOlRIhF+JtIgx86PbFMEZ81d+giml5ve86/0UDMlb86YI+VtviyBlI64MSmUvLWQan7TK8L+x8Jz+mY63aZVRGZ0vQs7ZExQi1j7DRleCl2SEcK/QropXGdmLJVs4WyzM6o1a3B0GiepFaB3IC5Xzmwa5wX0ks2S17RvvMftnXLX62WJKjViVh9zmAq6GVze54iYlMZuGwezygTZsjDawZV74MmUh/dITfBCXVApKQ+3/5gL0p6gte8RnuU9DuzSXsKhqYfQFwTJKSVV3MEImG4v3ziguvz1RI0E25FlA65VagA4YWslfId4wuCB4vcJcXwxg4/daQBFB6QWXYhmhbfX/bfg/Na/s/N0mJBeckNZzbXmrPedO6X2d9YDSFHmu5YUtNHszBA57CPJOFBXh7OYn3ZgPN3GMPTXCHpuFvtSNDkNGet2niC7RmQyCiSXP/6pAg3KD1kQBN5TPJFn/1z3J9Hu6pLDEfIwMlNYxYDHaIbUOHP9+6+2w+tlgg+yjWKAkHuN7+w8YltlMY4f/4BCHw5r6a0ng4KxuWY1WM5kqLqNCrRLRDGkpMeuSpD+qRepv/Sh/Gwyz8D2dImjSrlmSJqszDq7NEVEToghzlXbUdlpE1vrUVVSsahzHhoBMRHGFdQHlRUNr0YQuH/5uzoTEbXZMAtBfEEHxQkQCMoY9UEpK8+56el41CNfMrM5/fzlP8HdWqSbb8eFNk5SL1XS1vyJTkbm9pnzZdfGRIY+nAGZEfnA/A9qLCouXZA9NR607ovmg91/HdaHY8iVFWlYqNCLvi4wSu7I/l/ugAYn83RZO7kiHnPZG1t0ycvBDE5wKjBvUQQAAAAAAAAA";
let modoAutenticacao = "login",
  tela = "home";
function inicio() {
  return `<div class="hero"><img class="hl" src="${LOGO}" alt="Equilibra – seu dinheiro em equilíbrio"><h2>Equilíbrio financeiro começa com organização.</h2><p class="sub">Registre o que entra e o que sai, acompanhe suas metas e entenda para onde vai o seu dinheiro, tudo em um só lugar.</p>
<div class="cta"><button class="btn" id="goin">Fazer login</button><button class="btn s" id="gocad">Cadastrar</button></div>
<div class="grid fe"><div class="card"><b>Controle de gastos</b><p class="k">Lance receitas e despesas por categoria e veja o saldo do mês atualizado na hora.</p></div><div class="card"><b>Saúde financeira</b><p class="k">Veja quanto da renda está comprometida e onde é possível economizar.</p></div><div class="card"><b>Metas</b><p class="k">Defina objetivos, acompanhe o progresso e saiba quanto guardar por mês.</p></div><div class="card"><b>Investimentos</b><p class="k">Simule aportes e cenários e entenda o básico antes de investir.</p></div></div>
<p class="note" style="max-width:560px;margin:0 auto;text-align:left">Os valores são digitados por você: o Equilibra não acessa sua conta bancária. Seus dados ficam guardados no servidor do Equilibra, ligados à sua conta.</p></div>`;
}
function autenticacao() {
  if (tela === "home") return inicio();
  const categoria = modoAutenticacao === "cad";
  return `<div class="card" style="max-width:400px;margin:6vh auto"><button class="btn s" id="volta">← Voltar</button><img src="${LOGON}" alt="Equilibra" style="display:block;width:150px;margin:6px auto 4px"><p class="k" style="text-align:center;margin:0 0 14px">Equilíbrio financeiro começa com organização.</p><p class="sub">${categoria ? "Crie sua conta para ter um histórico só seu." : "Entre na sua conta."}</p><form id="fa" style="grid-template-columns:1fr">${categoria ? '<label>Nome<input name="nome" required maxlength="50" autocomplete="name"></label>' : ""}<label>E-mail<input name="email" type="email" required autocomplete="email"></label><label>Senha${categoria ? " (mínimo 8 caracteres)" : ""}<input name="senha" type="password" required minlength="${categoria ? 8 : 1}" autocomplete="${categoria ? "new-password" : "current-password"}"></label><button class="btn">${categoria ? "Criar conta" : "Entrar"}</button></form><p id="erro" class="neg" role="alert"></p><p><button class="btn s" id="troca">${categoria ? "Já tenho conta" : "Criar conta"}</button></p><p class="note">Seus dados ficam guardados no servidor do Equilibra, ligados à sua conta. Ainda não há recuperação de senha por e-mail.</p></div>`;
}
function ligarAutenticacao() {
  if (tela === "home") {
    selecionar("#goin").onclick = () => {
      modoAutenticacao = "login";
      tela = "auth";
      renderizar();
    };
    selecionar("#gocad").onclick = () => {
      modoAutenticacao = "cad";
      tela = "auth";
      renderizar();
    };
    return;
  }
  selecionar("#volta").onclick = () => {
    tela = "home";
    renderizar();
  };
  selecionar("#troca").onclick = () => {
    modoAutenticacao = modoAutenticacao === "cad" ? "login" : "cad";
    renderizar();
  };
  selecionar("#fa").onsubmit = async (elemento) => {
    elemento.preventDefault();
    const formulario = new FormData(elemento.target),
      em = formulario.get("email").trim().toLowerCase(),
      se = formulario.get("senha"),
      erro = selecionar("#erro");
    erro.textContent = "";
    try {
      const cad = modoAutenticacao === "cad";
      if (cad && se.length < 8) {
        erro.textContent = "A senha precisa ter ao menos 8 caracteres.";
        return;
      }
      const resultado = await chamarApi(
        "POST",
        cad ? "/api/cadastro" : "/api/login",
        cad
          ? { nome: formulario.get("nome").trim(), email: em, senha: se }
          : { email: em, senha: se },
      );
      const estadoRecebido = await chamarApi("GET", "/api/estado");
      entrar(resultado.usuario, estadoRecebido);
    } catch (transacao) {
      erro.textContent = transacao.status
        ? transacao.message
        : "Não foi possível falar com o servidor. Verifique sua conexão.";
    }
  };
}
function configuracao() {
  const perfil = estado.perfil || {},
    usuario = { nome: NOME_USUARIO_API };
  const formulario = (numero, limite) =>
    `<label>${limite}<input name="${numero}" type="number" min="0" step="0.01" value="${perfil[numero] ?? ""}" placeholder="0,00"></label>`;
  return `<h2>Olá, ${escaparHtml(usuario.nome || "")}. Vamos começar?</h2><p class="sub">Informe valores aproximados do seu mês. Você pode salvar agora, completar depois e ajustar tudo em Movimentações.</p>
  <div class="card"><form id="fc">${formulario("renda", "Quanto você ganha por mês (líquido)")}${formulario("outras", "Outras rendas por mês")}${formulario("fixos", "Gastos fixos por mês (aluguel, contas, escola)")}${formulario("variaveis", "Gastos variáveis por mês (mercado, lazer, transporte)")}${formulario("parcelas", "Parcelas e dívidas por mês")}${formulario("caixa", "Dinheiro disponível hoje")}${formulario("reserva", "Reserva de emergência já guardada")}<button class="btn">Salvar</button></form></div>
  <p class="note">Ao salvar, criamos lançamentos de ${nomeMes(dataHoje.slice(0, 7))} com esses valores, marcados como “estimativa”, para alimentar o painel. Campos vazios são ignorados. <button class="btn s" data-go="painel">Pular por agora</button></p>`;
}
function cartaoReserva() {
  const perfil = estado.perfil;
  if (!perfil)
    return `<div class="card">Ainda não sabemos quanto você ganha e gasta. <button class="btn" data-go="config">Informar agora</button></div>`;
  const gastosEssenciais = (perfil.fixos || 0) + (perfil.variaveis || 0) + (perfil.parcelas || 0);
  const reservaSeguranca =
    perfil.reserva != null && gastosEssenciais > 0
      ? `Sua reserva cobre ${(perfil.reserva / gastosEssenciais).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} meses das despesas que você informou (referência comum: 3 a 6 meses).`
      : "";
  return perfil.caixa != null || reservaSeguranca
    ? `<div class="card"><div class="k">Dinheiro disponível informado</div><div class="v">${reais(perfil.caixa || 0)}</div><p>${reservaSeguranca} <button class="btn s" data-go="config">Editar minha renda e gastos</button></p></div>`
    : "";
}
function linhasOrcamento(estatistica) {
  const resultado = estado.orc || {};
  return CATEGORIAS.filter((categoria) => categoria !== "Investimentos" && resultado[categoria] > 0).map((categoria) => ({
    c,
    l: resultado[categoria],
    g: estatistica.por[categoria] || 0,
    p: ((estatistica.por[categoria] || 0) / resultado[categoria]) * 100,
  }));
}
function alertasOrcamento(estatistica) {
  const acumulador = linhasOrcamento(estatistica)
    .filter((transacao) => transacao.p >= 80)
    .sort((transacao, y) => y.p - transacao.p);
  if (!acumulador.length) return "";
  return `<div class="card" role="status"><b>Atenção ao orçamento</b>${acumulador.map((transacao) => `<p style="margin:6px 0 0"><b>${escaparHtml(transacao.c)}:</b> ${transacao.p >= 100 ? "limite ultrapassado em " + reais(transacao.g - transacao.l) : "você já usou " + percentual(transacao.p) + " do limite"} (${reais(transacao.g)} de ${reais(transacao.l)}). Confira os lançamentos dessa categoria em Movimentações.</p>`).join("")}</div>`;
}
function orcamento() {
  const estatistica = estatisticas(mesAtual),
    resultado = estado.orc || {};
  const linhasCsv = CATEGORIAS.filter((categoria) => categoria !== "Investimentos")
    .map((categoria) => {
      const limite = resultado[categoria] || 0,
        gastosEssenciais = estatistica.por[categoria] || 0,
        perfil = limite > 0 ? (gastosEssenciais / limite) * 100 : 0;
      const situacao =
        limite <= 0
          ? "Sem limite"
          : perfil >= 100
            ? "Limite ultrapassado"
            : perfil >= 80
              ? "Perto do limite"
              : "Dentro do limite";
      return `<tr><td>${escaparHtml(categoria)}</td><td><input type="number" min="0" step="0.01" data-lim="${escaparHtml(categoria)}" value="${limite || ""}" aria-label="Limite de ${escaparHtml(categoria)}" placeholder="0,00" style="width:110px"></td><td>${reais(gastosEssenciais)}</td><td>${limite > 0 ? reais(Math.max(0, limite - gastosEssenciais)) : "–"}</td><td>${limite > 0 ? `<div class="bar" style="min-width:90px"><i style="width:${Math.min(100, perfil)}%;${perfil >= 100 ? "background:var(--bad)" : ""}"></i></div>${percentual(perfil)} · ` : ""}<b>${situacao}</b></td></tr>`;
    })
    .join("");
  const totalLimites = Object.values(resultado).reduce((acumulador, corpo) => acumulador + (+corpo || 0), 0);
  return `<h2>Orçamento</h2><p class="sub">Defina quanto pretende gastar em cada categoria. Os limites valem para todos os meses e comparam com as despesas já lançadas; investimentos ficam de fora.</p>
  <label style="max-width:180px;margin-bottom:12px">Mês<input type="month" id="mes" value="${mesAtual}"></label>
  <div class="grid"><div class="card"><div class="k">Total planejado</div><div class="v">${reais(totalLimites)}</div></div><div class="card"><div class="k">Gasto no mês</div><div class="v">${reais(estatistica.cons)}</div></div><div class="card"><div class="k">Renda do mês</div><div class="v">${reais(estatistica.rec)}</div></div></div>
  ${estatistica.rec > 0 && totalLimites > estatistica.rec ? `<p class="note" role="status">Seus limites somam mais que a renda lançada neste mês (${reais(totalLimites - estatistica.rec)} a mais). Vale revisar os valores.</p>` : ""}
  <div class="card scroll"><table><tr><th>Categoria</th><th>Limite (R$)</th><th>Gasto</th><th>Ainda pode gastar</th><th>Situação</th></tr>${linhasCsv}</table></div>`;
}
function ligarEventosGerais() {
  document.querySelectorAll("form").forEach((formulario) => {
    const cabecalho = formulario.onsubmit;
    if (!cabecalho) return;
    formulario.onsubmit = (elemento) => {
      if (elemento) elemento.preventDefault();
      return false;
    };
    const run = (eventos) => {
      eventos.preventDefault();
      if (formulario.reportValidity && !formulario.reportValidity()) return;
      cabecalho.call(formulario, { preventDefault() {}, target: formulario });
    };
    formulario.querySelectorAll("button:not([type=button])").forEach((corpo) => {
      corpo.type = "button";
      corpo.onclick = run;
    });
    formulario.addEventListener("keydown", (eventos) => {
      if (eventos.key === "Enter" && eventos.target.tagName === "INPUT") run(eventos);
    });
  });
}
function ligarEventosPagina() {
  document.querySelectorAll("[data-go]").forEach(
    (corpo) =>
      (corpo.onclick = () => {
        pagina = corpo.dataset.go;
        renderizar();
      }),
  );
  document.querySelectorAll("[data-lim]").forEach(
    (indice) =>
      (indice.onchange = () => {
        estado.orc = estado.orc || {};
        const valor = Math.abs(+indice.value) || 0;
        if (valor > 0) estado.orc[indice.dataset.lim] = valor;
        else delete estado.orc[indice.dataset.lim];
        salvar();
        renderizar();
      }),
  );
  const fc = selecionar("#fc");
  if (fc)
    fc.onsubmit = (elemento) => {
      elemento.preventDefault();
      const formulario = new FormData(fc),
        perfil = {};
      [
        "renda",
        "outras",
        "fixos",
        "variaveis",
        "parcelas",
        "caixa",
        "reserva",
      ].forEach((chave) => {
        const valor = formulario.get(chave);
        perfil[chave] = valor === "" ? null : Math.abs(+valor);
      });
      estado.perfil = perfil;
      const mesConsultado = dataHoje.slice(0, 7);
      estado.tx = estado.tx.filter((transacao) => !(transacao.setup && transacao.date.slice(0, 7) === mesConsultado));
      const add = (valor, desc, type, cat, kind) => {
        if (valor > 0)
          estado.tx.push({
            id: Date.now() + Math.random(),
            desc,
            val: valor,
            type,
            cat,
            date: dataHoje,
            kind,
            setup: 1,
          });
      };
      add(perfil.renda, "Renda mensal (estimativa)", "r", "Outros", "fixa");
      add(perfil.outras, "Outras rendas (estimativa)", "r", "Outros", "variável");
      add(perfil.fixos, "Gastos fixos (estimativa)", "d", "Contas básicas", "fixa");
      add(
        perfil.variaveis,
        "Gastos variáveis (estimativa)",
        "d",
        "Outros",
        "variável",
      );
      add(
        perfil.parcelas,
        "Parcelas e dívidas (estimativa)",
        "d",
        "Dívidas e parcelas",
        "parcelada",
      );
      salvar();
      mesAtual = dataHoje.slice(0, 7);
      pagina = "painel";
      renderizar();
    };
  const mesConsultado = selecionar("#mes");
  if (mesConsultado)
    mesConsultado.onchange = (elemento) => {
      mesAtual = elemento.target.value || mesAtual;
      renderizar();
    };
  const fm = selecionar("#fm");
  if (fm)
    fm.onsubmit = (elemento) => {
      elemento.preventDefault();
      const formulario = new FormData(fm),
        resultado = {
          desc: formulario.get("desc").trim(),
          val: Math.abs(+formulario.get("val")),
          type: formulario.get("type"),
          cat: formulario.get("cat"),
          date: formulario.get("date"),
          kind: formulario.get("kind"),
        };
      if (!resultado.desc || !(resultado.val > 0)) return;
      if (edicao) {
        Object.assign(
          estado.tx.find((transacao) => transacao.id === edicao),
          resultado,
        );
        edicao = null;
      } else estado.tx.push({ id: Date.now(), ...resultado });
      salvar();
      renderizar();
    };
  document.querySelectorAll("[data-e]").forEach(
    (corpo) =>
      (corpo.onclick = () => {
        edicao = +corpo.dataset.e;
        renderizar();
        scrollTo(0, 0);
      }),
  );
  document.querySelectorAll("[data-x]").forEach(
    (corpo) =>
      (corpo.onclick = () => {
        if (confirm("Excluir esta movimentação?")) {
          estado.tx = estado.tx.filter((transacao) => transacao.id !== +corpo.dataset.x);
          salvar();
          renderizar();
        }
      }),
  );
  const bu = selecionar("#busca");
  if (bu)
    bu.oninput = () =>
      document
        .querySelectorAll("tr[data-q]")
        .forEach(
          (listaTransacoes) =>
            (listaTransacoes.style.display = listaTransacoes.dataset.q.includes(bu.value.toLowerCase())
              ? ""
              : "none"),
        );
  const fg = selecionar("#fg");
  if (fg)
    fg.onsubmit = (elemento) => {
      elemento.preventDefault();
      const formulario = new FormData(fg);
      estado.goals.push({
        id: Date.now(),
        name: formulario.get("name").trim(),
        target: +formulario.get("target"),
        saved: +formulario.get("saved") || 0,
        deadline: formulario.get("deadline"),
        tipo: formulario.get("tipo"),
        created: dataHoje,
      });
      salvar();
      renderizar();
    };
  document.querySelectorAll("form[data-a]").forEach(
    (fr) =>
      (fr.onsubmit = (elemento) => {
        elemento.preventDefault();
        estado.goals.find((gastosEssenciais) => gastosEssenciais.id === +fr.dataset.a).saved += +fr.add.value;
        salvar();
        renderizar();
      }),
  );
  document.querySelectorAll("[data-gx]").forEach(
    (corpo) =>
      (corpo.onclick = () => {
        if (confirm("Excluir esta meta?")) {
          estado.goals = estado.goals.filter((gastosEssenciais) => gastosEssenciais.id !== +corpo.dataset.gx);
          salvar();
          renderizar();
        }
      }),
  );
  const fs = selecionar("#fs");
  if (fs) {
    fs.onsubmit = (elemento) => {
      elemento.preventDefault();
      simular(fs);
    };
    simular(fs);
    const estatistica = estatisticas(mesAtual),
      sobra = estatistica.rec - estatistica.cons - estatistica.inv;
    selecionar("#cap").innerHTML =
      estatistica.rec > 0
        ? sobra > 0
          ? `Em ${nomeMes(mesAtual)} sobraram ${reais(sobra)} depois das despesas de consumo e dos aportes. Antes de investir, priorize despesas essenciais, dívidas caras e uma reserva de emergência. O valor a investir é uma escolha sua.`
          : `Neste mês não sobrou dinheiro depois das despesas. Foque em reorganizar o orçamento antes de investir.`
        : `Registre sua renda em Movimentações para estimar sua capacidade de investir.`;
  }
}
document.querySelectorAll("nav button[data-p]").forEach(
  (corpo) =>
    (corpo.onclick = () => {
      pagina = corpo.dataset.p;
      edicao = null;
      renderizar();
    }),
);
const modoEscuro = () => {
  const listaTransacoes = document.documentElement.dataset.theme;
  return listaTransacoes ? listaTransacoes === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
const definirTema = (listaTransacoes) => {
  if (listaTransacoes) {
    document.documentElement.dataset.theme = listaTransacoes;
    try {
      localStorage.setItem("folego_tema", listaTransacoes);
    } catch (elemento) {}
  }
  selecionar("#tema").textContent = modoEscuro() ? "Modo claro" : "Modo escuro";
};
selecionar("#tema").onclick = () => definirTema(modoEscuro() ? "light" : "dark");
try {
  definirTema(localStorage.getItem("folego_tema"));
} catch (elemento) {
  definirTema(null);
}
selecionar("#limpar").onclick = () => {
  if (confirm("Apagar todos os dados desta conta?")) {
    estado = estadoNovo();
    salvar();
    pagina = "config";
    renderizar();
  }
};
selecionar("#sair").onclick = async () => {
  try {
    await chamarApi("POST", "/api/logout");
  } catch (elemento) {}
  usuarioAtual = null;
  estado = null;
  modoAutenticacao = "login";
  tela = "home";
  renderizar();
};
selecionar("#csv").onclick = () => {
  const linhasCsv = [
    ["data", "descricao", "tipo", "categoria", "valor", "natureza"],
    ...estado.tx.map((transacao) => [
      transacao.date,
      '"' + transacao.desc.replace(/"/g, '""') + '"',
      transacao.type === "r" ? "receita" : "despesa",
      transacao.cat,
      transacao.val.toFixed(2).replace(".", ","),
      transacao.kind,
    ]),
  ];
  const acumulador = document.createElement("a");
  acumulador.href = URL.createObjectURL(
    new Blob(["\ufeff" + linhasCsv.map((resultado) => resultado.join(";")).join("\n")], {
      type: "text/csv",
    }),
  );
  acumulador.download = "equilibra.csv";
  acumulador.click();
};
selecionar("#navlogo").src = LOGON;
(async () => {
  try {
    const resultado = await chamarApi("GET", "/api/eu");
    const estadoRecebido = await chamarApi("GET", "/api/estado");
    entrar(resultado.usuario, estadoRecebido);
  } catch (elemento) {
    renderizar();
    indicarNuvem(
      elemento.status === 401 ? "Entre para salvar no banco" : "Servidor indisponível",
    );
  }
})();
