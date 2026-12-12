// =====================================================================
// MOVIMENTA NOVO GAMA - Front-end do MVP (scripts.js)
// O front-end apenas exibe dados e dá feedback rápido. TODAS as regras de
// negócio são validadas e gravadas no servidor (server.js) / MySQL.
// =====================================================================

// Se a página for aberta pelo servidor (porta 3000) usa caminho relativo;
// se vier de outro lugar (ex.: Live Server) aponta para o back-end local.
const API_BASE = window.location.port === "3000" ? "" : "http://localhost:3000";

const state = {
  token: null,
  me: null, // usuário logado (+ endereço) vindo do MySQL
  config: { modo_demo: false },
  semana: null, // { inicio, fim } da semana de referência
  modalidades: [],
  turmas: [],
  agendamentos: [],
  currentPage: "turmas",
  modalityFilter: "TODAS",
  reservasTab: "ativas"
};

// =====================================================================
// COMUNICAÇÃO COM A API
// =====================================================================

async function api(rota, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  let resp;
  try {
    resp = await fetch(API_BASE + rota, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("Não foi possível conectar ao servidor. Verifique se ele está rodando (npm start).");
  }

  let dados = {};
  try {
    dados = await resp.json();
  } catch {
    /* resposta sem corpo */
  }

  if (resp.status === 401 && state.token) {
    encerrarSessaoLocal();
    showToast("Sua sessão expirou. Faça login novamente.");
    throw new Error(dados.erro || "Sessão expirada.");
  }
  if (!resp.ok) throw new Error(dados.erro || "Erro inesperado. Tente novamente.");
  return dados;
}

async function carregarDados() {
  const dados = await api("/api/dados-iniciais");
  state.config = dados.config;
  state.semana = dados.semana;
  state.me = dados.usuario;
  state.modalidades = dados.modalidades;
  state.turmas = dados.turmas;
  state.agendamentos = dados.agendamentos;
  renderAll();
}

// =====================================================================
// UTILITÁRIOS
// =====================================================================

// Evita injeção de HTML (XSS) em textos vindos do banco
function esc(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const el = (id) => document.getElementById(id);
const setText = (id, texto) => { el(id).textContent = texto; };
const pad = (n) => String(n).padStart(2, "0");
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function formatDateBR(dateStr) {
  const [y, m, d] = String(dateStr).split("T")[0].split("-");
  return `${d}/${m}/${y}`;
}

function formatDateTimeBR(dataHora) {
  const d = new Date(String(dataHora).replace(" ", "T"));
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function calcularIdade(dataNascimento, referencia) {
  const n = new Date(String(dataNascimento).split("T")[0] + "T00:00:00");
  const r = new Date(String(referencia).split("T")[0] + "T00:00:00");
  let idade = r.getFullYear() - n.getFullYear();
  const m = r.getMonth() - n.getMonth();
  if (m < 0 || (m === 0 && r.getDate() < n.getDate())) idade--;
  return idade;
}

function getInitials(nome) {
  return String(nome).split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

const getModalidade = (id) => state.modalidades.find((m) => m.id_modalidade === id) || { nome: "Modalidade", descricao: "" };
const getTurma = (id) => state.turmas.find((t) => t.id_turma === id);
const ehStaff = () => state.me && (state.me.perfil === "PROFESSOR" || state.me.perfil === "ADMIN");
const meusAgendamentos = () => state.agendamentos.filter((a) => a.id_usuario === state.me.id_usuario);

function getWeeklyConfirmedCount() {
  if (!state.semana) return 0;
  return meusAgendamentos().filter(
    (a) => a.status_reserva === "CONFIRMADO" && a.data_aula >= state.semana.inicio && a.data_aula <= state.semana.fim
  ).length;
}

// Validações iguais às do servidor, só para dar retorno imediato ao usuário
function cpfValido(cpf) {
  const d = String(cpf).replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(d[i]) * (t + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[t])) return false;
  }
  return true;
}

const mascaraCPF = (v) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length > 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length > 6) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  if (d.length > 3) return `${d.slice(0, 3)}.${d.slice(3)}`;
  return d;
};

const mascaraTelefone = (v) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length > 10) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length > 6) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length > 2) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return d;
};

const mascaraCEP = (v) => {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

function ligarMascara(id, fn) {
  const campo = el(id);
  campo.addEventListener("input", () => { campo.value = fn(campo.value); });
}

// =====================================================================
// NAVEGAÇÃO, PERFIS E SESSÃO
// =====================================================================

function aplicarVisibilidadePorPerfil() {
  const perfil = state.me ? state.me.perfil : "";
  document.querySelectorAll("[data-roles]").forEach((item) => {
    item.classList.toggle("hidden", !item.dataset.roles.split(",").includes(perfil));
  });
  const nav = document.querySelector(".mobile-bottom-nav");
  const visiveis = nav.querySelectorAll("button:not(.hidden)").length;
  nav.style.gridTemplateColumns = `repeat(${visiveis}, 1fr)`;
}

function navigateTo(page) {
  const perfil = state.me ? state.me.perfil : "";
  if ((page === "admin" && perfil !== "ADMIN") || (page === "chamada" && !ehStaff())) {
    showToast("Você não tem permissão para acessar esta área.");
    return;
  }

  state.currentPage = page;
  document.querySelectorAll(".page-section").forEach((sec) => sec.classList.add("hidden"));
  const alvo = el(`page-${page}`);
  if (alvo) alvo.classList.remove("hidden");

  document.querySelectorAll(".nav-item, .mobile-bottom-nav button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.page === page);
    btn.classList.toggle("selected", btn.dataset.page === page);
  });

  const titulos = {
    turmas: "Turmas Disponíveis",
    reservas: "Minhas Reservas",
    perfil: "Meu Perfil",
    chamada: "Chamada (Professor)",
    admin: "Painel Administrativo"
  };
  setText("breadcrumb-title", titulos[page] || "Movimenta Novo Gama");

  toggleMobileSidebar(false);
  renderAll();
}

function toggleMobileSidebar(open) {
  el("sidebar").classList.toggle("mobile-open", open);
  el("mobile-backdrop").classList.toggle("hidden", !open);
}

function openAuthView(mode = "login") {
  el("main-app").classList.add("hidden");
  el("auth-view").classList.remove("hidden");
  toggleAuthMode(mode);
}

function showMainApp() {
  el("auth-view").classList.add("hidden");
  el("main-app").classList.remove("hidden");
  aplicarVisibilidadePorPerfil();
  navigateTo("turmas");
}

function toggleAuthMode(mode) {
  el("login-box").classList.toggle("hidden", mode !== "login");
  el("register-box").classList.toggle("hidden", mode !== "register");
}

function encerrarSessaoLocal() {
  state.token = null;
  state.me = null;
  state.turmas = [];
  state.agendamentos = [];
  el("login-senha").value = "";
  closeModal();
  openAuthView("login");
}

async function logout() {
  try {
    await api("/api/logout", { method: "POST" });
  } catch {
    /* mesmo com erro, encerra a sessão local */
  }
  encerrarSessaoLocal();
  showToast("Você saiu da conta.");
}

async function iniciarSessao(token, mensagem) {
  state.token = token;
  await carregarDados();
  showMainApp();
  showToast(mensagem);
}

// =====================================================================
// LOGIN (POST /api/login) - RN04
// =====================================================================

el("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = el("login-email").value.trim().toLowerCase();
  const senha = el("login-senha").value;

  if (!email || !senha) {
    showToast("Informe e-mail e senha.");
    return;
  }

  try {
    const dados = await api("/api/login", { method: "POST", body: { email, senha } });
    await iniciarSessao(dados.token, `Bem-vindo(a), ${dados.nome}!`);
  } catch (err) {
    showToast(err.message);
  }
});

// =====================================================================
// CADASTRO DE MORADOR (POST /api/usuarios) - RN01, RN02, RN03
// =====================================================================

el("register-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const dados = {
    nome_completo: el("reg-nome").value.trim(),
    cpf: el("reg-cpf").value.trim(),
    data_nascimento: el("reg-nascimento").value,
    telefone: el("reg-telefone").value.trim(),
    cep: el("reg-cep").value.trim(),
    bairro: el("reg-bairro").value.trim(),
    cidade: el("reg-cidade").value,
    logradouro: el("reg-logradouro").value.trim(),
    email: el("reg-email").value.trim().toLowerCase(),
    senha: el("reg-senha").value,
    aceite_lgpd: el("reg-lgpd").checked
  };

  // Retorno imediato (o servidor valida tudo de novo)
  const erros = [];
  if (dados.nome_completo.length < 3) erros.push("Informe o nome completo.");
  if (!cpfValido(dados.cpf)) erros.push("CPF inválido.");
  if (!dados.data_nascimento) erros.push("Informe a data de nascimento.");
  if (dados.telefone.replace(/\D/g, "").length < 10) erros.push("Telefone inválido.");
  if (dados.cep.replace(/\D/g, "").length !== 8) erros.push("CEP inválido.");
  if (!dados.bairro || !dados.logradouro) erros.push("Preencha bairro e logradouro.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(dados.email)) erros.push("E-mail com formato inválido.");
  if (dados.senha.length < 6 || !/[A-Za-z]/.test(dados.senha) || !/\d/.test(dados.senha)) {
    erros.push("A senha deve ter ao menos 6 caracteres, com letras e números.");
  }
  if (!dados.aceite_lgpd) erros.push("É obrigatório aceitar o termo da LGPD.");
  if (erros.length) {
    showToast(erros.join(" "));
    return;
  }

  try {
    const resp = await api("/api/usuarios", { method: "POST", body: dados });
    el("register-form").reset();
    el("reg-cep").value = "72860-000";
    await iniciarSessao(resp.token, "Cadastro realizado e salvo no MySQL com sucesso!");
  } catch (err) {
    showToast(err.message);
  }
});

// =====================================================================
// AGENDAMENTO (POST /api/agendamentos) - RN05 a RN09 validadas no servidor
// =====================================================================

function abrirConfirmacaoAgendamento(idTurma) {
  const user = state.me;
  const turma = getTurma(idTurma);
  const mod = getModalidade(turma.id_modalidade);
  const lotada = turma.ocupadas >= turma.capacidade_maxima;

  openModal(`
    <div class="modal-icon">${lotada ? "⏳" : "🏟️"}</div>
    <p class="section-kicker">${lotada ? "TURMA LOTADA · FILA DE ESPERA" : "CONFIRMAR RESERVA"}</p>
    <h2>${esc(mod.nome)} · ${esc(turma.periodo)}</h2>
    <p class="muted">
      ${
        lotada
          ? "Todas as vagas confirmadas estão preenchidas. Deseja entrar na Fila de Espera (ordem de chegada)?"
          : "Confirme sua participação gratuita nesta turma do ginásio comunitário."
      }
    </p>
    <div class="modal-details">
      <strong>${esc(turma.dia_semana)}, ${formatDateBR(turma.data_proxima_aula)}</strong>
      <span>Horário: ${esc(turma.hora_inicio)} às ${esc(turma.hora_fim)}</span>
      <span>Local: ${esc(turma.local_quadra)}</span>
      <span>Aluno: ${esc(user.nome_completo)} (${calcularIdade(user.data_nascimento, turma.data_proxima_aula)} anos)</span>
    </div>
    <p class="small-note">
      Lembrete: cancelamentos devem ser feitos com pelo menos 2 horas de antecedência.
    </p>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" onclick="closeModal()">Voltar</button>
      <button type="button" class="btn btn-dark" onclick="executarAgendamento(${turma.id_turma})">
        ${lotada ? "Entrar na fila de espera" : "Confirmar agendamento"}
      </button>
    </div>
  `);
}

async function executarAgendamento(idTurma) {
  try {
    const resp = await api("/api/agendamentos", { method: "POST", body: { id_turma: idTurma } });
    closeModal();
    await carregarDados();
    showToast(
      resp.status_reserva === "CONFIRMADO"
        ? "Agendamento confirmado e salvo no MySQL!"
        : "Turma lotada! Você entrou na Fila de Espera."
    );
  } catch (err) {
    closeModal();
    showToast(err.message);
  }
}

// =====================================================================
// CANCELAMENTO (POST /api/agendamentos/:id/cancelar) - RN07 e RN08
// =====================================================================

async function cancelarAgendamento(idAgendamento, simularTardio = false) {
  try {
    const resp = await api(`/api/agendamentos/${idAgendamento}/cancelar`, {
      method: "POST",
      body: { simular_tardio: simularTardio }
    });
    await carregarDados();
    showToast(resp.mensagem);
  } catch (err) {
    showToast(err.message);
  }
}

// =====================================================================
// CHAMADA / FREQUÊNCIA DO PROFESSOR (POST /api/chamada)
// =====================================================================

let chamadaDraft = {};

function marcarFrequenciaDraft(idAgendamento, situacao) {
  chamadaDraft[idAgendamento] = situacao;
  renderChamada();
}

async function salvarChamada() {
  const idTurma = Number(el("chamada-turma-select").value);
  const turma = getTurma(idTurma);
  if (!turma) return;

  const confirmados = state.agendamentos.filter(
    (a) => a.id_turma === idTurma && a.data_aula === turma.data_proxima_aula && a.status_reserva === "CONFIRMADO"
  );
  const registros = confirmados.map((a) => ({
    id_agendamento: a.id_agendamento,
    situacao: chamadaDraft[a.id_agendamento] || a.presenca || "PRESENTE"
  }));

  try {
    const resp = await api("/api/chamada", { method: "POST", body: { id_turma: idTurma, registros } });
    chamadaDraft = {};
    await carregarDados();
    showToast(resp.mensagem);
  } catch (err) {
    showToast(err.message);
  }
}

// =====================================================================
// PAINEL ADMINISTRATIVO (INSERT / UPDATE / DELETE em turmas)
// =====================================================================

function openNewTurmaModal() {
  openModal(`
    <div class="modal-icon">➕</div>
    <p class="section-kicker">GESTÃO DE OFERTAS</p>
    <h2>Cadastrar Nova Turma</h2>
    <p class="muted">A data da próxima aula é calculada automaticamente a partir do dia da semana.</p>
    <form id="new-turma-form" style="margin-top: 16px;" novalidate>
      <div class="form-row">
        <label>
          Modalidade
          <select id="nt-modalidade">
            ${state.modalidades.map((m) => `<option value="${m.id_modalidade}">${esc(m.nome)}</option>`).join("")}
          </select>
        </label>
        <label>
          Dia da semana
          <select id="nt-dia">
            <option value="Segunda-feira">Segunda-feira</option>
            <option value="Terça-feira">Terça-feira</option>
            <option value="Quarta-feira">Quarta-feira</option>
            <option value="Quinta-feira">Quinta-feira</option>
            <option value="Sexta-feira">Sexta-feira</option>
            <option value="Sábado">Sábado</option>
          </select>
        </label>
      </div>

      <div class="form-row">
        <label>
          Hora início
          <input type="time" id="nt-inicio" value="10:00" required />
        </label>
        <label>
          Hora término
          <input type="time" id="nt-fim" value="11:00" required />
        </label>
      </div>

      <div class="form-row">
        <label>
          Capacidade máxima
          <input type="number" id="nt-capacidade" min="1" max="200" value="15" required />
        </label>
        <label>
          Idade mínima
          <input type="number" id="nt-min" min="0" max="90" value="12" required />
        </label>
      </div>

      <div class="form-row">
        <label>
          Idade máxima (opcional)
          <input type="number" id="nt-max" min="0" max="99" placeholder="Livre" />
        </label>
        <label>
          Local / Quadra
          <input type="text" id="nt-local" value="Centro Esportivo · Quadra 02" required />
        </label>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn-dark">Salvar Turma</button>
      </div>
    </form>
  `);

  el("new-turma-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const maxVal = el("nt-max").value;
    const payload = {
      id_modalidade: Number(el("nt-modalidade").value),
      dia_semana: el("nt-dia").value,
      hora_inicio: el("nt-inicio").value,
      hora_fim: el("nt-fim").value,
      capacidade_maxima: Number(el("nt-capacidade").value),
      idade_minima: Number(el("nt-min").value),
      idade_maxima: maxVal === "" ? null : Number(maxVal),
      local_quadra: el("nt-local").value.trim()
    };

    try {
      const resp = await api("/api/turmas", { method: "POST", body: payload });
      closeModal();
      await carregarDados();
      showToast(resp.mensagem);
    } catch (err) {
      showToast(err.message);
    }
  });
}

async function toggleTurmaStatus(idTurma) {
  try {
    const resp = await api(`/api/turmas/${idTurma}/status`, { method: "PATCH" });
    await carregarDados();
    showToast(`Status da turma alterado para ${resp.status_turma}.`);
  } catch (err) {
    showToast(err.message);
  }
}

function confirmarExclusaoTurma(idTurma) {
  const turma = getTurma(idTurma);
  const mod = getModalidade(turma.id_modalidade);
  openModal(`
    <div class="modal-icon">🗑️</div>
    <p class="section-kicker">EXCLUIR TURMA</p>
    <h2>Excluir ${esc(mod.nome)} · ${esc(turma.dia_semana)} ${esc(turma.hora_inicio)}?</h2>
    <p class="muted">Esta ação remove a turma do banco de dados e não pode ser desfeita. Turmas com reservas não podem ser excluídas.</p>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" onclick="closeModal()">Voltar</button>
      <button type="button" class="btn btn-dark" onclick="excluirTurma(${turma.id_turma})">Excluir</button>
    </div>
  `);
}

async function excluirTurma(idTurma) {
  try {
    const resp = await api(`/api/turmas/${idTurma}`, { method: "DELETE" });
    closeModal();
    await carregarDados();
    showToast(resp.mensagem);
  } catch (err) {
    closeModal();
    showToast(err.message);
  }
}

// =====================================================================
// PERFIL (PUT /api/usuarios/me)
// =====================================================================

async function saveProfileChanges() {
  try {
    const resp = await api("/api/usuarios/me", {
      method: "PUT",
      body: {
        telefone: el("prof-telefone").value.trim(),
        bairro: el("prof-bairro").value.trim(),
        logradouro: el("prof-logradouro").value.trim()
      }
    });
    await carregarDados();
    showToast(resp.mensagem);
  } catch (err) {
    showToast(err.message);
  }
}

// =====================================================================
// RENDERIZAÇÃO DAS TELAS
// =====================================================================

function saudacao() {
  const h = new Date().getHours();
  return h < 12 ? "· Bom dia" : h < 18 ? "· Boa tarde" : "· Boa noite";
}

function renderAll() {
  const user = state.me;
  if (!user) return;

  setText("welcome-name", user.nome_completo);
  setText("greeting-period", saudacao());
  setText("header-avatar", getInitials(user.nome_completo));
  setText("current-role-badge", `PERFIL: ${user.perfil}`);

  if (state.semana) {
    setText("week-reference-label", `Semana de referência: ${formatDateBR(state.semana.inicio)} a ${formatDateBR(state.semana.fim)}`);
    setText("weekly-range", `${formatDateBR(state.semana.inicio).slice(0, 5)} – ${formatDateBR(state.semana.fim).slice(0, 5)}`);
  }

  const ativasUser = meusAgendamentos().filter((a) => a.status_reserva !== "CANCELADO");
  setText("nav-reservas-count", ativasUser.length);

  const confirmadasSemana = getWeeklyConfirmedCount();
  el("weekly-counter").innerHTML = `${confirmadasSemana} <span>/ 2</span>`;
  el("weekly-progress-bar").style.width = `${Math.min(confirmadasSemana * 50, 100)}%`;
  setText(
    "weekly-status-text",
    confirmadasSemana >= 2 ? "Limite semanal atingido (2/2)" : `${2 - confirmadasSemana} vaga(s) disponível(is) nesta semana`
  );

  const banner = el("blocked-banner");
  if (user.bloqueado) {
    banner.classList.remove("hidden");
    setText("blocked-banner-text", `⚠️ Atenção: sua conta está com bloqueio temporário até ${formatDateTimeBR(user.bloqueado_ate)} por falta ou cancelamento fora do prazo.`);
  } else {
    banner.classList.add("hidden");
  }

  renderTurmas();
  renderReservas();
  renderPerfil();
  if (ehStaff()) {
    renderChamadaSelect();
    renderChamada();
  }
  if (user.perfil === "ADMIN") renderAdmin();
}

function setModalityFilter(mod) {
  state.modalityFilter = mod;
  document.querySelectorAll("#modality-chips .filter-chip").forEach((chip) => {
    chip.classList.toggle("selected", chip.dataset.modality === mod);
  });
  renderTurmas();
}

function renderTurmas() {
  if (!state.me) return;
  const busca = el("search-input").value.trim().toLowerCase();
  const periodo = el("period-filter").value;

  const filtradas = state.turmas
    .filter((t) => {
      if (t.status_turma !== "ATIVA") return false;
      const mod = getModalidade(t.id_modalidade);
      if (state.modalityFilter !== "TODAS" && mod.nome !== state.modalityFilter) return false;
      if (periodo !== "TODOS" && t.periodo !== periodo) return false;
      if (busca && !mod.nome.toLowerCase().includes(busca) && !t.local_quadra.toLowerCase().includes(busca)) return false;
      return true;
    })
    .sort((a, b) => String(a.data_proxima_aula).localeCompare(String(b.data_proxima_aula)) || a.hora_inicio.localeCompare(b.hora_inicio));

  setText("results-count", filtradas.length);

  const grid = el("turmas-grid");
  if (filtradas.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <h3>Nenhuma turma encontrada</h3>
        <p>Tente limpar os filtros de modalidade, turno ou busca.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtradas
    .map((t) => {
      const mod = getModalidade(t.id_modalidade);
      const lotada = t.ocupadas >= t.capacidade_maxima;
      const pct = Math.min(Math.round((t.ocupadas / t.capacidade_maxima) * 100), 100);
      const faixa = t.idade_maxima !== null ? `${t.idade_minima} a ${t.idade_maxima} anos` : `${t.idade_minima}+ anos`;

      const minhaReserva = meusAgendamentos().find(
        (a) => a.id_turma === t.id_turma && a.data_aula === t.data_proxima_aula && a.status_reserva !== "CANCELADO"
      );

      let btnText = lotada ? "Entrar na Lista de Espera" : "Reservar Vaga";
      let btnClass = lotada ? "btn btn-outline class-action" : "btn btn-dark class-action";
      let disabled = "";
      if (minhaReserva) {
        btnText = minhaReserva.status_reserva === "CONFIRMADO" ? "✔ Vaga Confirmada" : "⏳ Na Lista de Espera";
        btnClass = "btn class-action";
        disabled = "disabled";
      }

      return `
        <article class="class-card">
          <div class="class-card-top">
            <div class="sport-square">🏅</div>
            <span class="status-pill ${lotada ? "full-status" : ""}">
              <span></span>
              ${lotada ? `Lotada (${t.fila} na fila)` : `${t.capacidade_maxima - t.ocupadas} vagas livres`}
            </span>
            <div class="court-decoration"><span></span><span></span><span></span></div>
          </div>

          <div class="class-card-body">
            <div class="class-title-row">
              <h3>${esc(mod.nome)}</h3>
              <span class="period-label">${esc(t.periodo)}</span>
            </div>
            <p class="class-subtitle">${esc(mod.descricao)}</p>

            <div class="class-details">
              <div>📅 <span>${esc(t.dia_semana)} <b>•</b> ${formatDateBR(t.data_proxima_aula)}</span></div>
              <div>⏰ <span>${esc(t.hora_inicio)} às ${esc(t.hora_fim)}</span></div>
              <div>📍 <span>${esc(t.local_quadra)}</span></div>
              <div>👤 <span>Faixa etária: ${faixa}</span></div>
            </div>

            <div class="capacity-row">
              <span>Ocupação: <strong>${t.ocupadas}/${t.capacidade_maxima}</strong></span>
              <span>${pct}%</span>
            </div>
            <div class="capacity-bar"><span style="width: ${pct}%;"></span></div>

            <button type="button" class="${btnClass}" ${disabled} onclick="abrirConfirmacaoAgendamento(${t.id_turma})">
              <span>${btnText}</span>
              ${disabled ? "" : "<span>→</span>"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");
}

function setReservasTab(tab) {
  state.reservasTab = tab;
  document.querySelectorAll(".tabs button").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.tab === tab);
  });
  renderReservas();
}

function renderReservas() {
  if (!state.me) return;
  const minhas = meusAgendamentos();
  const ativas = minhas.filter((a) => a.status_reserva !== "CANCELADO");
  const historico = minhas.filter((a) => a.status_reserva === "CANCELADO");

  setText("tab-count-ativas", ativas.length);
  setText("tab-count-historico", historico.length);

  const lista = state.reservasTab === "ativas" ? ativas : historico;
  const container = el("reservas-list");

  if (lista.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Nenhuma reserva nesta aba</h3>
        <p>Explore as turmas disponíveis para realizar seu agendamento gratuito.</p>
        <button type="button" class="btn btn-dark" onclick="navigateTo('turmas')">Ver turmas disponíveis</button>
      </div>
    `;
    return;
  }

  container.innerHTML = lista
    .map((a) => {
      const turma = getTurma(a.id_turma);
      if (!turma) return "";
      const mod = getModalidade(turma.id_modalidade);
      const naFila = a.status_reserva === "LISTA_ESPERA";
      const rotuloFila = a.posicao_fila ? `Lista de Espera · ${a.posicao_fila}º da fila` : "Lista de Espera";

      return `
        <div class="booking-card">
          <div class="booking-sport">🏟️</div>
          <div class="booking-info">
            <p>${esc(turma.dia_semana)}, ${formatDateBR(a.data_aula)} • ${esc(turma.hora_inicio)} às ${esc(turma.hora_fim)}</p>
            <h3>${esc(mod.nome)} (${esc(turma.periodo)})</h3>
            <p>${esc(turma.local_quadra)}</p>
          </div>

          ${
            a.status_reserva === "CANCELADO"
              ? `<span class="history-status">Cancelado</span>`
              : `
                <span class="status-pill ${naFila ? "full-status" : ""}">
                  <span></span>
                  ${naFila ? rotuloFila : "Confirmado"}
                </span>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <button type="button" class="btn btn-outline" onclick="cancelarAgendamento(${a.id_agendamento}, false)">
                    Cancelar reserva
                  </button>
                  ${
                    state.config.modo_demo && !naFila
                      ? `<button type="button" class="btn btn-outline" style="border-color:#dc2626;color:#dc2626;" onclick="cancelarAgendamento(${a.id_agendamento}, true)" title="Disponível só em modo de demonstração (MODO_DEMO=true)">
                          Simular cancel. &lt;2h (demo)
                        </button>`
                      : ""
                  }
                </div>
              `
          }
        </div>
      `;
    })
    .join("");
}

function renderPerfil() {
  const user = state.me;
  if (!user) return;
  const end = user.endereco;
  const idade = calcularIdade(user.data_nascimento, hojeISO());

  setText("profile-big-avatar", getInitials(user.nome_completo));
  setText("profile-card-name", user.nome_completo);
  setText("profile-card-role", `${user.perfil} · ${idade} anos`);
  setText(
    "profile-residency-status",
    end && end.morador_novo_gama ? "✔ Morador de Novo Gama - GO" : "⚠️ Endereço fora de Novo Gama"
  );

  el("prof-nome").value = user.nome_completo;
  el("prof-cpf").value = user.cpf;
  el("prof-nascimento").value = String(user.data_nascimento).split("T")[0];
  el("prof-email").value = user.email;
  el("prof-telefone").value = user.telefone;
  el("prof-bairro").value = end ? end.bairro : "";
  el("prof-logradouro").value = end ? end.logradouro : "";
}

function renderChamadaSelect() {
  const select = el("chamada-turma-select");
  const valorAtual = select.value;
  select.innerHTML = state.turmas
    .map((t) => {
      const mod = getModalidade(t.id_modalidade);
      return `<option value="${t.id_turma}">${esc(mod.nome)} · ${esc(t.dia_semana)} (${formatDateBR(t.data_proxima_aula)}) · ${esc(t.hora_inicio)}</option>`;
    })
    .join("");
  if (valorAtual) select.value = valorAtual;
}

function renderChamada() {
  const select = el("chamada-turma-select");
  if (!select.value) return;
  const idTurma = Number(select.value);
  const turma = getTurma(idTurma);
  if (!turma) return;

  const mod = getModalidade(turma.id_modalidade);
  setText("chamada-subtitulo", `${mod.nome} · ${turma.dia_semana}, ${formatDateBR(turma.data_proxima_aula)} · ${turma.local_quadra}`);

  const confirmados = state.agendamentos.filter(
    (a) => a.id_turma === idTurma && a.data_aula === turma.data_proxima_aula && a.status_reserva === "CONFIRMADO"
  );

  el("chamada-total-badge").innerHTML = `<span></span> ${confirmados.length} aluno(s)`;
  const lista = el("chamada-lista");

  if (confirmados.length === 0) {
    lista.innerHTML = `<div class="student-row"><span class="muted">Nenhum aluno confirmado nesta turma.</span></div>`;
    return;
  }

  // A chamada mostra só o nome (minimização de dados - LGPD)
  lista.innerHTML = confirmados
    .map((ag, idx) => {
      const sit = chamadaDraft[ag.id_agendamento] || ag.presenca || "PRESENTE";
      return `
        <div class="student-row">
          <div class="student-name">
            <span class="student-number">${pad(idx + 1)}</span>
            <div class="small-avatar">${esc(getInitials(ag.nome_completo))}</div>
            <div><strong>${esc(ag.nome_completo)}</strong></div>
          </div>

          <div class="attendance-toggle">
            <button type="button" class="${sit === "PRESENTE" ? "chosen" : ""}" onclick="marcarFrequenciaDraft(${ag.id_agendamento}, 'PRESENTE')">
              ✔ Presente
            </button>
            <button type="button" class="${sit === "FALTA" ? "chosen absent" : ""}" onclick="marcarFrequenciaDraft(${ag.id_agendamento}, 'FALTA')">
              ✕ Falta
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderAdmin() {
  const ativas = state.turmas.filter((t) => t.status_turma === "ATIVA").length;
  const confirmadas = state.agendamentos.filter((a) => a.status_reserva === "CONFIRMADO").length;
  const fila = state.agendamentos.filter((a) => a.status_reserva === "LISTA_ESPERA").length;

  setText("stat-turmas-ativas", ativas);
  setText("stat-reservas-confirmadas", confirmadas);
  setText("stat-fila-espera", fila);

  el("admin-turmas-tbody").innerHTML = state.turmas
    .map((t) => {
      const mod = getModalidade(t.id_modalidade);
      const pct = Math.min(Math.round((t.ocupadas / t.capacidade_maxima) * 100), 100);
      const faixa = t.idade_maxima !== null ? `${t.idade_minima} a ${t.idade_maxima} anos` : `${t.idade_minima}+ anos`;

      return `
        <tr>
          <td>
            <div class="table-sport">
              <div>
                <strong>${esc(mod.nome)}</strong>
                <span class="table-secondary">${esc(t.local_quadra)}</span>
              </div>
            </div>
          </td>
          <td>${esc(t.dia_semana)} · ${esc(t.hora_inicio)} (${esc(t.periodo)})</td>
          <td>${faixa}</td>
          <td>
            ${t.ocupadas} / ${t.capacidade_maxima} vagas
            <div class="table-progress"><span style="width:${pct}%"></span></div>
          </td>
          <td>
            <span class="status-pill ${t.status_turma !== "ATIVA" ? "full-status" : ""}">
              <span></span> ${esc(t.status_turma)}
            </span>
          </td>
          <td>
            <div class="table-actions">
              <button type="button" onclick="toggleTurmaStatus(${t.id_turma})">
                ${t.status_turma === "ATIVA" ? "Inativar" : "Ativar"}
              </button>
              <button type="button" onclick="confirmarExclusaoTurma(${t.id_turma})">Excluir</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

// =====================================================================
// MODAIS E TOAST
// =====================================================================

function openModal(html) {
  el("modal-content").innerHTML = html;
  el("modal-overlay").classList.remove("hidden");
}

function closeModal() {
  el("modal-overlay").classList.add("hidden");
}

function closeModalOnBackdrop(e) {
  if (e.target.id === "modal-overlay") closeModal();
}

function openRulesModal() {
  openModal(`
    <div class="modal-icon">📋</div>
    <p class="section-kicker">REGULAMENTO DO SISTEMA</p>
    <h2>Regras de Negócio do MVP</h2>
    <div class="rules-list">
      <div><strong>RN01 · E-mail e CPF únicos</strong><p>Não é possível cadastrar e-mail ou CPF já existentes.</p></div>
      <div><strong>RN02 · Campos obrigatórios e formatos válidos</strong><p>Nome, CPF, e-mail, telefone, CEP e senha (mín. 6, letras e números) são validados.</p></div>
      <div><strong>RN03 · Aceite da LGPD</strong><p>O cadastro só é concluído com o aceite do termo de tratamento de dados.</p></div>
      <div><strong>RN04 · Acesso por login e senha</strong><p>O sistema só abre para usuários autenticados; senhas são guardadas com hash.</p></div>
      <div><strong>RN05 · Residência e faixa etária</strong><p>Apenas moradores de Novo Gama, dentro da idade da turma, podem reservar.</p></div>
      <div><strong>RN06 · Limite semanal</strong><p>No máximo 2 reservas confirmadas por semana (segunda a domingo).</p></div>
      <div><strong>RN07 · Bloqueio de 7 dias</strong><p>Falta na chamada ou cancelamento com menos de 2h bloqueia novos agendamentos.</p></div>
      <div><strong>RN08 · Fila de espera (FIFO)</strong><p>Turma lotada gera fila; vaga liberada promove o próximo elegível.</p></div>
      <div><strong>RN09 · Aula futura e sem duplicidade</strong><p>Não é possível reservar aula já iniciada nem duplicar a mesma reserva.</p></div>
    </div>
    <button type="button" class="btn btn-dark full" onclick="closeModal()">Entendi</button>
  `);
}

let toastTimer = null;
function showToast(mensagem) {
  setText("toast-message", mensagem);
  el("toast").classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5500);
}

function hideToast() {
  el("toast").classList.add("hidden");
}

// =====================================================================
// INICIALIZAÇÃO
// =====================================================================

ligarMascara("reg-cpf", mascaraCPF);
ligarMascara("reg-telefone", mascaraTelefone);
ligarMascara("reg-cep", mascaraCEP);
ligarMascara("prof-telefone", mascaraTelefone);

openAuthView("login");
