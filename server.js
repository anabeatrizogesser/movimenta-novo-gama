// =====================================================================
// MOVIMENTA NOVO GAMA - Servidor Node.js/Express + MySQL
// Todas as regras de negócio são validadas AQUI (o front-end só exibe e
// dá feedback rápido). Credenciais do banco vêm do arquivo .env.
// =====================================================================
require("dotenv").config({ quiet: true });
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const path = require("path");

const PORT = Number(process.env.PORT) || 3000;
const MODO_DEMO = process.argv.includes("--demo") || String(process.env.MODO_DEMO).toLowerCase() === "true";
const LIMITE_SEMANAL = 2; // RN06
const BLOQUEIO_DIAS = 7; // RN07
const ANTECEDENCIA_MIN_HORAS = 2; // RN07
const SESSAO_HORAS = 8;

if (process.env.DB_PASSWORD === undefined) {
  console.warn("Aviso: DB_PASSWORD não definido. Copie .env.example para .env e preencha.");
}

const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "movimenta_novo_gama",
  waitForConnections: true,
    connectionLimit: 10,
  dateStrings: true, 
  allowPublicKeyRetrieval: true  
});

const app = express();
app.use(cors());
app.use(express.json());

// Serve apenas as pastas públicas (nunca a raiz: .env e server.js ficam protegidos)
app.use("/styles", express.static(path.join(__dirname, "styles")));
app.use("/scripts", express.static(path.join(__dirname, "scripts")));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));

// ---------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------
class RegraError extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

async function comTransacao(fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    return resultado;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const DIAS_SEMANA = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const pad = (n) => String(n).padStart(2, "0");
const fmtData = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (t) => String(t).slice(0, 5);
const inicioDaAula = (dataStr, hora) => new Date(`${String(dataStr).slice(0, 10)}T${hhmm(hora)}:00`);

function fmtBR(dataHora) {
  const [d, h] = String(dataHora).split(/[ T]/);
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y} ${String(h || "").slice(0, 5)}`.trim();
}

// Próxima ocorrência futura de uma turma (a data da aula é calculada no servidor)
function proximaDataAula(turma, agora = new Date()) {
  const alvo = DIAS_SEMANA.indexOf(turma.dia_semana);
  if (alvo < 0) return null;
  for (let i = 0; i <= 7; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i);
    if (d.getDay() === alvo) {
      const data = fmtData(d);
      if (inicioDaAula(data, turma.hora_inicio) > agora) return data;
    }
  }
  return null;
}

// Semana de segunda a domingo que contém a data informada
function limitesDaSemana(dataStr) {
  const d = new Date(`${String(dataStr).slice(0, 10)}T00:00:00`);
  const seg = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const dom = new Date(seg.getFullYear(), seg.getMonth(), seg.getDate() + 6);
  return { inicio: fmtData(seg), fim: fmtData(dom) };
}

function calcularIdade(nascimento, referencia) {
  const n = new Date(`${String(nascimento).slice(0, 10)}T00:00:00`);
  const r = new Date(`${String(referencia).slice(0, 10)}T00:00:00`);
  let idade = r.getFullYear() - n.getFullYear();
  const m = r.getMonth() - n.getMonth();
  if (m < 0 || (m === 0 && r.getDate() < n.getDate())) idade--;
  return idade;
}

const periodoDaHora = (hora) => (hora < "12:00" ? "Manhã" : hora < "18:00" ? "Tarde" : "Noite");

// ---------------------------------------------------------------------
// Validações de entrada (RN02)
// ---------------------------------------------------------------------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const soDigitos = (s) => String(s ?? "").replace(/\D/g, "");

function cpfValido(cpf) {
  const d = soDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(d[i]) * (t + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[t])) return false;
  }
  return true;
}

const formatarCPF = (cpf) => soDigitos(cpf).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
const formatarCEP = (cep) => soDigitos(cep).replace(/(\d{5})(\d{3})/, "$1-$2");

const CIDADES = { "Novo Gama": "GO", "Valparaíso de Goiás": "GO", "Brasília": "DF" };

function validarCadastro(b) {
  const erros = [];
  const nome = String(b.nome_completo ?? "").trim();
  const email = String(b.email ?? "").trim().toLowerCase();
  const senha = String(b.senha ?? "");
  const telefone = soDigitos(b.telefone);
  const cep = soDigitos(b.cep);
  const logradouro = String(b.logradouro ?? "").trim();
  const bairro = String(b.bairro ?? "").trim();
  const cidade = String(b.cidade ?? "").trim();
  const nasc = String(b.data_nascimento ?? "").slice(0, 10);

  if (nome.length < 3) erros.push("Informe o nome completo.");
  if (!cpfValido(b.cpf)) erros.push("CPF inválido.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nasc) || isNaN(new Date(nasc)) || new Date(nasc) > new Date() || nasc < "1900-01-01") {
    erros.push("Data de nascimento inválida.");
  }
  if (telefone.length < 10 || telefone.length > 11) erros.push("Telefone inválido (use DDD + número).");
  if (cep.length !== 8) erros.push("CEP inválido.");
  if (!logradouro) erros.push("Informe o logradouro e número.");
  if (!bairro) erros.push("Informe o bairro.");
  if (!CIDADES[cidade]) erros.push("Cidade inválida.");
  if (!EMAIL_RE.test(email)) erros.push("E-mail com formato inválido.");
  if (senha.length < 6 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha)) {
    erros.push("A senha deve ter ao menos 6 caracteres, com letras e números.");
  }
  if (b.aceite_lgpd !== true) erros.push("É obrigatório aceitar o termo da LGPD."); // RN03

  return {
    erros,
    dados: {
      nome, email, senha, nasc, logradouro, bairro, cidade,
      cpf: formatarCPF(b.cpf),
      telefone: b.telefone ? String(b.telefone).trim() : "",
      cep: formatarCEP(cep),
      uf: CIDADES[cidade]
    }
  };
}

// ---------------------------------------------------------------------
// Sessão e autenticação (RN04)
// ---------------------------------------------------------------------
const sessoes = new Map();

function criarSessao(idUsuario) {
  const token = crypto.randomBytes(32).toString("hex");
  sessoes.set(token, { idUsuario, expira: Date.now() + SESSAO_HORAS * 3600 * 1000 });
  return token;
}

const SQL_USUARIO = `SELECT id_usuario, nome_completo, cpf, data_nascimento, telefone, email, perfil, bloqueado_ate,
  (bloqueado_ate IS NOT NULL AND bloqueado_ate > NOW()) AS bloqueado FROM usuarios`;

const autenticar = ah(async (req, res, next) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const sessao = sessoes.get(token);
  if (!sessao || sessao.expira < Date.now()) {
    sessoes.delete(token);
    throw new RegraError("Acesso restrito: faça login para continuar.", 401);
  }
  const [[usuario]] = await db.query(`${SQL_USUARIO} WHERE id_usuario = ?`, [sessao.idUsuario]);
  if (!usuario) throw new RegraError("Sessão inválida. Faça login novamente.", 401);
  usuario.bloqueado = Boolean(usuario.bloqueado);
  req.user = usuario;
  req.token = token;
  next();
});

const exigirPerfil = (...perfis) => (req, res, next) =>
  perfis.includes(req.user.perfil)
    ? next()
    : next(new RegraError("Você não tem permissão para esta ação.", 403));

// Hash usado só para igualar o tempo de resposta quando o e-mail não existe
const HASH_FALSO = bcrypt.hashSync("senha-inexistente", 10);

app.post("/api/login", ah(async (req, res) => {
  const email = String(req.body.email ?? "").trim().toLowerCase();
  const senha = String(req.body.senha ?? "");
  if (!email || !senha) throw new RegraError("Informe e-mail e senha.", 400);

  const [[u]] = await db.query("SELECT id_usuario, nome_completo, perfil, senha_hash FROM usuarios WHERE email = ?", [email]);
  let ok = false;
  if (!u) {
    await bcrypt.compare(senha, HASH_FALSO);
  } else if (/^\$2[aby]\$/.test(u.senha_hash)) {
    ok = await bcrypt.compare(senha, u.senha_hash);
  } else if (u.senha_hash === senha) {
    // Migração transitória: conta antiga com senha em texto puro -> converte para hash no 1º login
    ok = true;
    await db.query("UPDATE usuarios SET senha_hash = ? WHERE id_usuario = ?", [await bcrypt.hash(senha, 10), u.id_usuario]);
  }
  if (!ok) throw new RegraError("E-mail ou senha incorretos.", 401);

  res.json({ token: criarSessao(u.id_usuario), nome: u.nome_completo, perfil: u.perfil });
}));

app.post("/api/logout", autenticar, (req, res) => {
  sessoes.delete(req.token);
  res.json({ mensagem: "Sessão encerrada." });
});

// ---------------------------------------------------------------------
// Cadastro de morador (INSERT em usuarios + enderecos) - RN01, RN02, RN03
// ---------------------------------------------------------------------
app.post("/api/usuarios", ah(async (req, res) => {
  const { erros, dados } = validarCadastro(req.body);
  if (erros.length) {
    return res.status(400).json({ erro: erros.join(" "), erros });
  }

  const [existentes] = await db.query("SELECT email, cpf FROM usuarios WHERE email = ? OR cpf = ?", [dados.email, dados.cpf]);
  if (existentes.some((e) => e.email === dados.email)) throw new RegraError("Este e-mail já está cadastrado.", 409);
  if (existentes.length) throw new RegraError("Este CPF já está cadastrado.", 409);

  const senhaHash = await bcrypt.hash(dados.senha, 10);
  try {
    const idUsuario = await comTransacao(async (conn) => {
      const [r] = await conn.query(
        `INSERT INTO usuarios (nome_completo, cpf, data_nascimento, telefone, email, senha_hash, perfil, aceite_lgpd)
         VALUES (?, ?, ?, ?, ?, ?, 'ALUNO', 1)`,
        [dados.nome, dados.cpf, dados.nasc, dados.telefone, dados.email, senhaHash]
      );
      await conn.query(
        `INSERT INTO enderecos (id_usuario, logradouro, numero, bairro, cidade, uf, cep, morador_novo_gama)
         VALUES (?, ?, 'S/N', ?, ?, ?, ?, ?)`,
        [r.insertId, dados.logradouro, dados.bairro, dados.cidade, dados.uf, dados.cep, dados.cidade === "Novo Gama" ? 1 : 0]
      );
      return r.insertId;
    });
    res.status(201).json({ mensagem: "Cadastro realizado com sucesso!", id_usuario: idUsuario, token: criarSessao(idUsuario) });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") throw new RegraError("E-mail ou CPF já cadastrado.", 409);
    throw err;
  }
}));

// Atualização de contato (UPDATE) - o usuário só altera os próprios dados
app.put("/api/usuarios/me", autenticar, ah(async (req, res) => {
  const telefone = String(req.body.telefone ?? "").trim();
  const bairro = String(req.body.bairro ?? "").trim();
  const logradouro = String(req.body.logradouro ?? "").trim();
  const d = soDigitos(telefone);
  if (d.length < 10 || d.length > 11) throw new RegraError("Telefone inválido (use DDD + número).", 400);
  if (!bairro || !logradouro) throw new RegraError("Bairro e logradouro são obrigatórios.", 400);

  await comTransacao(async (conn) => {
    await conn.query("UPDATE usuarios SET telefone = ? WHERE id_usuario = ?", [telefone, req.user.id_usuario]);
    await conn.query("UPDATE enderecos SET bairro = ?, logradouro = ? WHERE id_usuario = ?", [bairro, logradouro, req.user.id_usuario]);
  });
  res.json({ mensagem: "Dados de contato atualizados." });
}));

// ---------------------------------------------------------------------
// Consulta geral (SELECT) - só retorna o que o perfil pode ver
// ---------------------------------------------------------------------
const SQL_POSICAO_FILA = `CASE WHEN a.status_reserva = 'LISTA_ESPERA' THEN (
    SELECT COUNT(*) FROM agendamentos b
     WHERE b.id_turma = a.id_turma AND b.data_aula = a.data_aula AND b.status_reserva = 'LISTA_ESPERA'
       AND (b.data_hora_reserva < a.data_hora_reserva
            OR (b.data_hora_reserva = a.data_hora_reserva AND b.id_agendamento <= a.id_agendamento))
  ) ELSE NULL END AS posicao_fila`;

app.get("/api/dados-iniciais", autenticar, ah(async (req, res) => {
  const u = req.user;
  const agora = new Date();
  const hoje = fmtData(agora);
  const ehStaff = u.perfil === "PROFESSOR" || u.perfil === "ADMIN";

  const [[end]] = await db.query(
    "SELECT logradouro, numero, bairro, cidade, uf, cep, morador_novo_gama FROM enderecos WHERE id_usuario = ? LIMIT 1",
    [u.id_usuario]
  );
  const [modalidades] = await db.query("SELECT * FROM modalidades ORDER BY id_modalidade");
  const [turmasDb] = await db.query("SELECT * FROM turmas ORDER BY id_turma");

  const turmas = await Promise.all(turmasDb.map(async (t) => {
    const data = proximaDataAula(t, agora);
    let ocupadas = 0;
    let fila = 0;
    if (data) {
      const [[c]] = await db.query(
        `SELECT COALESCE(SUM(status_reserva = 'CONFIRMADO'), 0) AS conf, COALESCE(SUM(status_reserva = 'LISTA_ESPERA'), 0) AS fila
           FROM agendamentos WHERE id_turma = ? AND data_aula = ?`,
        [t.id_turma, data]
      );
      ocupadas = Number(c.conf);
      fila = Number(c.fila);
    }
    return { ...t, hora_inicio: hhmm(t.hora_inicio), hora_fim: hhmm(t.hora_fim), data_proxima_aula: data, ocupadas, fila };
  }));

  // Semana de referência = semana da aula ativa mais próxima
  const datas = turmas.filter((t) => t.status_turma === "ATIVA" && t.data_proxima_aula).map((t) => t.data_proxima_aula).sort();
  const semana = limitesDaSemana(datas[0] || hoje);

  const [agendamentos] = ehStaff
    ? await db.query(
        `SELECT a.*, us.nome_completo, p.situacao AS presenca, ${SQL_POSICAO_FILA}
           FROM agendamentos a
           JOIN usuarios us ON us.id_usuario = a.id_usuario
           LEFT JOIN presencas p ON p.id_agendamento = a.id_agendamento
          WHERE a.data_aula >= ? ORDER BY a.data_hora_reserva, a.id_agendamento`,
        [hoje]
      )
    : await db.query(
        `SELECT a.*, ${SQL_POSICAO_FILA} FROM agendamentos a
          WHERE a.id_usuario = ? ORDER BY a.data_aula DESC, a.id_agendamento DESC`,
        [u.id_usuario]
      );

  res.json({
    config: { modo_demo: MODO_DEMO, limite_semanal: LIMITE_SEMANAL },
    semana,
    usuario: { ...u, endereco: end ? { ...end, morador_novo_gama: Boolean(end.morador_novo_gama) } : null },
    modalidades,
    turmas,
    agendamentos
  });
}));

// ---------------------------------------------------------------------
// Agendamento - RN05, RN06, RN07, RN08, RN09
// ---------------------------------------------------------------------
const contarConfirmadasNaSemana = async (conn, idUsuario, semana) => {
  const [[{ total }]] = await conn.query(
    `SELECT COUNT(*) AS total FROM agendamentos
      WHERE id_usuario = ? AND status_reserva = 'CONFIRMADO' AND data_aula BETWEEN ? AND ?`,
    [idUsuario, semana.inicio, semana.fim]
  );
  return Number(total);
};

app.post("/api/agendamentos", autenticar, ah(async (req, res) => {
  const idTurma = Number(req.body.id_turma);
  if (!Number.isInteger(idTurma)) throw new RegraError("Turma inválida.", 400);
  const u = req.user;

  const resultado = await comTransacao(async (conn) => {
    const [[turma]] = await conn.query("SELECT * FROM turmas WHERE id_turma = ? FOR UPDATE", [idTurma]);
    if (!turma) throw new RegraError("Turma não encontrada.", 404);
    if (turma.status_turma !== "ATIVA") throw new RegraError("Esta turma não está ativa para agendamentos.", 409);

    const dataAula = proximaDataAula(turma); // RN09: sempre uma aula futura
    if (!dataAula) throw new RegraError("Não há próxima aula disponível para esta turma.", 409);

    if (u.bloqueado) { // RN07
      throw new RegraError(`Conta bloqueada até ${fmtBR(u.bloqueado_ate)} por falta ou cancelamento tardio.`, 403);
    }

    const [[end]] = await conn.query("SELECT morador_novo_gama FROM enderecos WHERE id_usuario = ? LIMIT 1", [u.id_usuario]);
    if (!end || !end.morador_novo_gama) { // RN05
      throw new RegraError("Reservas são exclusivas para moradores de Novo Gama - GO.", 403);
    }

    const idade = calcularIdade(u.data_nascimento, dataAula);
    if (idade < turma.idade_minima || (turma.idade_maxima !== null && idade > turma.idade_maxima)) { // RN05
      const faixa = turma.idade_maxima !== null ? `${turma.idade_minima} a ${turma.idade_maxima} anos` : `a partir de ${turma.idade_minima} anos`;
      throw new RegraError(`Idade incompatível (${idade} anos). Esta turma exige ${faixa}.`, 403);
    }

    const [[existente]] = await conn.query(
      "SELECT id_agendamento, status_reserva FROM agendamentos WHERE id_usuario = ? AND id_turma = ? AND data_aula = ?",
      [u.id_usuario, idTurma, dataAula]
    );
    if (existente && existente.status_reserva !== "CANCELADO") { // RN09
      throw new RegraError("Você já possui reserva ativa ou está na fila de espera para esta aula.", 409);
    }

    const [[{ ocupadas }]] = await conn.query(
      "SELECT COUNT(*) AS ocupadas FROM agendamentos WHERE id_turma = ? AND data_aula = ? AND status_reserva = 'CONFIRMADO'",
      [idTurma, dataAula]
    );
    const status = Number(ocupadas) >= turma.capacidade_maxima ? "LISTA_ESPERA" : "CONFIRMADO"; // RN08

    if (status === "CONFIRMADO") { // RN06
      const semana = limitesDaSemana(dataAula);
      if ((await contarConfirmadasNaSemana(conn, u.id_usuario, semana)) >= LIMITE_SEMANAL) {
        throw new RegraError(`Limite semanal de ${LIMITE_SEMANAL} aulas confirmadas atingido.`, 409);
      }
    }

    if (existente) {
      await conn.query(
        `UPDATE agendamentos SET status_reserva = ?, data_hora_reserva = NOW(), data_hora_cancelamento = NULL
          WHERE id_agendamento = ?`,
        [status, existente.id_agendamento]
      );
    } else {
      await conn.query(
        "INSERT INTO agendamentos (id_usuario, id_turma, data_aula, status_reserva, data_hora_reserva) VALUES (?, ?, ?, ?, NOW())",
        [u.id_usuario, idTurma, dataAula, status]
      );
    }
    return { status_reserva: status, data_aula: dataAula };
  });

  res.status(201).json(resultado);
}));

// Promove o primeiro da fila (FIFO) que ainda esteja elegível - RN08
async function promoverDaFila(conn, idTurma, dataAula) {
  const [fila] = await conn.query(
    `SELECT a.id_agendamento, a.id_usuario, (u.bloqueado_ate IS NOT NULL AND u.bloqueado_ate > NOW()) AS bloqueado
       FROM agendamentos a JOIN usuarios u ON u.id_usuario = a.id_usuario
      WHERE a.id_turma = ? AND a.data_aula = ? AND a.status_reserva = 'LISTA_ESPERA'
      ORDER BY a.data_hora_reserva, a.id_agendamento`,
    [idTurma, dataAula]
  );
  const semana = limitesDaSemana(dataAula);
  for (const c of fila) {
    if (c.bloqueado) continue;
    if ((await contarConfirmadasNaSemana(conn, c.id_usuario, semana)) >= LIMITE_SEMANAL) continue;
    await conn.query("UPDATE agendamentos SET status_reserva = 'CONFIRMADO' WHERE id_agendamento = ?", [c.id_agendamento]);
    return true;
  }
  return false;
}

app.post("/api/agendamentos/:id/cancelar", autenticar, ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new RegraError("Reserva inválida.", 400);

  const r = await comTransacao(async (conn) => {
    const [[ag]] = await conn.query(
      `SELECT a.*, t.hora_inicio FROM agendamentos a JOIN turmas t ON t.id_turma = a.id_turma
        WHERE a.id_agendamento = ? FOR UPDATE`,
      [id]
    );
    if (!ag) throw new RegraError("Reserva não encontrada.", 404);
    if (ag.id_usuario !== req.user.id_usuario && req.user.perfil !== "ADMIN") {
      throw new RegraError("Você só pode cancelar as suas próprias reservas.", 403);
    }
    if (ag.status_reserva === "CANCELADO") throw new RegraError("Esta reserva já foi cancelada.", 409);

    const agora = new Date();
    const inicio = inicioDaAula(ag.data_aula, ag.hora_inicio);
    if (inicio <= agora) throw new RegraError("Não é possível cancelar uma aula já iniciada ou passada.", 409);

    let horas = (inicio - agora) / 36e5;
    if (MODO_DEMO && req.body.simular_tardio === true) horas = 1; // só para demonstrar a RN07
    const tardio = ag.status_reserva === "CONFIRMADO" && horas < ANTECEDENCIA_MIN_HORAS;

    await conn.query(
      "UPDATE agendamentos SET status_reserva = 'CANCELADO', data_hora_cancelamento = NOW() WHERE id_agendamento = ?",
      [id]
    );
    if (tardio) { // RN07
      await conn.query("UPDATE usuarios SET bloqueado_ate = DATE_ADD(NOW(), INTERVAL ? DAY) WHERE id_usuario = ?", [BLOQUEIO_DIAS, ag.id_usuario]);
    }
    const promovido = ag.status_reserva === "CONFIRMADO" ? await promoverDaFila(conn, ag.id_turma, ag.data_aula) : false;
    return { tardio, promovido };
  });

  let mensagem = "Agendamento cancelado com sucesso.";
  if (r.tardio) mensagem = `Cancelamento com menos de ${ANTECEDENCIA_MIN_HORAS}h: bloqueio de ${BLOQUEIO_DIAS} dias aplicado.`;
  if (r.promovido) mensagem += " A vaga foi repassada ao próximo da fila de espera.";
  res.json({ mensagem, bloqueio_aplicado: r.tardio, vaga_promovida: r.promovido });
}));

// ---------------------------------------------------------------------
// Chamada (professor/admin) - falta gera bloqueio - RN07
// ---------------------------------------------------------------------
app.post("/api/chamada", autenticar, exigirPerfil("PROFESSOR", "ADMIN"), ah(async (req, res) => {
  const idTurma = Number(req.body.id_turma);
  const registros = Array.isArray(req.body.registros) ? req.body.registros : [];
  if (!Number.isInteger(idTurma)) throw new RegraError("Turma inválida.", 400);

  const r = await comTransacao(async (conn) => {
    const [[turma]] = await conn.query("SELECT * FROM turmas WHERE id_turma = ?", [idTurma]);
    if (!turma) throw new RegraError("Turma não encontrada.", 404);
    const dataAula = proximaDataAula(turma);

    const [confirmados] = await conn.query(
      "SELECT id_agendamento, id_usuario FROM agendamentos WHERE id_turma = ? AND data_aula = ? AND status_reserva = 'CONFIRMADO' FOR UPDATE",
      [idTurma, dataAula]
    );
    if (!confirmados.length) throw new RegraError("Não há alunos confirmados nesta turma para lançar chamada.", 409);

    const mapa = new Map(registros.map((x) => [Number(x.id_agendamento), x.situacao]));
    let faltas = 0;
    for (const ag of confirmados) {
      const situacao = mapa.get(ag.id_agendamento) === "FALTA" ? "FALTA" : "PRESENTE";
      const [[anterior]] = await conn.query("SELECT id_presenca, situacao FROM presencas WHERE id_agendamento = ?", [ag.id_agendamento]);
      if (anterior) {
        await conn.query("UPDATE presencas SET situacao = ?, registrado_por = ?, data_registro = NOW() WHERE id_presenca = ?",
          [situacao, req.user.id_usuario, anterior.id_presenca]);
      } else {
        await conn.query("INSERT INTO presencas (id_agendamento, registrado_por, situacao, data_registro) VALUES (?, ?, ?, NOW())",
          [ag.id_agendamento, req.user.id_usuario, situacao]);
      }
      if (situacao === "FALTA" && (!anterior || anterior.situacao !== "FALTA")) {
        faltas++;
        await conn.query("UPDATE usuarios SET bloqueado_ate = DATE_ADD(NOW(), INTERVAL ? DAY) WHERE id_usuario = ?", [BLOQUEIO_DIAS, ag.id_usuario]);
      }
    }
    return { total: confirmados.length, faltas };
  });

  res.json({
    mensagem: r.faltas > 0
      ? `Chamada salva! ${r.faltas} falta(s) registrada(s) com bloqueio de ${BLOQUEIO_DIAS} dias.`
      : "Chamada salva com sucesso! Todos os alunos presentes.",
    ...r
  });
}));

// ---------------------------------------------------------------------
// Painel administrativo (INSERT / UPDATE / DELETE em turmas)
// ---------------------------------------------------------------------
app.post("/api/turmas", autenticar, exigirPerfil("ADMIN"), ah(async (req, res) => {
  const b = req.body;
  const idModalidade = Number(b.id_modalidade);
  const capacidade = Number(b.capacidade_maxima);
  const idadeMin = Number(b.idade_minima);
  const idadeMax = b.idade_maxima === null || b.idade_maxima === undefined || b.idade_maxima === "" ? null : Number(b.idade_maxima);
  const local = String(b.local_quadra ?? "").trim();
  const erros = [];

  const [[modalidade]] = await db.query("SELECT id_modalidade FROM modalidades WHERE id_modalidade = ?", [idModalidade]);
  if (!modalidade) erros.push("Modalidade inválida.");
  if (!DIAS_SEMANA.includes(b.dia_semana)) erros.push("Dia da semana inválido.");
  if (!/^\d{2}:\d{2}$/.test(b.hora_inicio ?? "") || !/^\d{2}:\d{2}$/.test(b.hora_fim ?? "") || b.hora_fim <= b.hora_inicio) {
    erros.push("Horário inválido: o término deve ser depois do início.");
  }
  if (!Number.isInteger(capacidade) || capacidade < 1 || capacidade > 200) erros.push("Capacidade deve ser entre 1 e 200.");
  if (!Number.isInteger(idadeMin) || idadeMin < 0) erros.push("Idade mínima inválida.");
  if (idadeMax !== null && (!Number.isInteger(idadeMax) || idadeMax < idadeMin)) erros.push("Idade máxima deve ser maior ou igual à mínima.");
  if (!local) erros.push("Informe o local/quadra.");
  if (erros.length) return res.status(400).json({ erro: erros.join(" "), erros });

  let idProfessor = req.user.perfil === "PROFESSOR" ? req.user.id_usuario : null;
  if (!idProfessor) {
    const [[prof]] = await db.query("SELECT id_usuario FROM usuarios WHERE perfil = 'PROFESSOR' ORDER BY id_usuario LIMIT 1");
    if (!prof) throw new RegraError("Cadastre um professor antes de criar turmas.", 409);
    idProfessor = prof.id_usuario;
  }

  const [r] = await db.query(
    `INSERT INTO turmas (id_modalidade, id_professor, dia_semana, hora_inicio, hora_fim, periodo, capacidade_maxima,
                         idade_minima, idade_maxima, local_quadra, status_turma)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ATIVA')`,
    [idModalidade, idProfessor, b.dia_semana, b.hora_inicio, b.hora_fim, periodoDaHora(b.hora_inicio), capacidade, idadeMin, idadeMax, local]
  );
  res.status(201).json({ id_turma: r.insertId, mensagem: "Turma cadastrada com sucesso." });
}));

app.patch("/api/turmas/:id/status", autenticar, exigirPerfil("ADMIN"), ah(async (req, res) => {
  const [r] = await db.query(
    "UPDATE turmas SET status_turma = IF(status_turma = 'ATIVA', 'INATIVA', 'ATIVA') WHERE id_turma = ?",
    [Number(req.params.id)]
  );
  if (!r.affectedRows) throw new RegraError("Turma não encontrada.", 404);
  const [[t]] = await db.query("SELECT status_turma FROM turmas WHERE id_turma = ?", [Number(req.params.id)]);
  res.json({ status_turma: t.status_turma });
}));

app.delete("/api/turmas/:id", autenticar, exigirPerfil("ADMIN"), ah(async (req, res) => {
  const id = Number(req.params.id);
  const [[{ total }]] = await db.query("SELECT COUNT(*) AS total FROM agendamentos WHERE id_turma = ?", [id]);
  if (Number(total) > 0) throw new RegraError("A turma possui reservas registradas. Inative-a em vez de excluir.", 409);
  const [r] = await db.query("DELETE FROM turmas WHERE id_turma = ?", [id]);
  if (!r.affectedRows) throw new RegraError("Turma não encontrada.", 404);
  res.json({ mensagem: "Turma excluída." });
}));

// ---------------------------------------------------------------------
// Tratamento de erros (nunca devolve detalhes internos do banco)
// ---------------------------------------------------------------------
app.use("/api", (req, res) => res.status(404).json({ erro: "Rota não encontrada." }));

app.use((err, req, res, next) => {
  if (err instanceof RegraError) return res.status(err.status).json({ erro: err.message });
  if (err.type === "entity.parse.failed") return res.status(400).json({ erro: "JSON inválido." });
  console.error(err);
  res.status(500).json({ erro: "Erro interno do servidor. Tente novamente." });
});

db.query("SELECT 1")
  .then(() => app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}${MODO_DEMO ? "  (MODO_DEMO ativo)" : ""}`);
  }))
  .catch((err) => {
    console.error(`Não foi possível conectar ao MySQL (${err.code || err.message}).`);
    console.error("Verifique se o MySQL está rodando, se o banco foi criado (database/movimenta_novo_gama.sql) e se o .env está correto.");
    process.exit(1);
  });
