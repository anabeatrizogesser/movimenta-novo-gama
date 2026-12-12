// =====================================================================
// Teste automático das regras de negócio (RN01 a RN09) contra a API real.
// Uso:  1) inicie o servidor com MODO_DEMO=true (npm run start:demo)
//       2) em outro terminal: npm run testar
// O script cria dados de teste, confere as regras e remove tudo ao final.
// A saída no terminal pode ser usada como evidência no relatório.
// =====================================================================
require("dotenv").config({ quiet: true });
const mysql = require("mysql2/promise");

const BASE = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;
const SENHA = "Teste123";
const DOMINIO = "@exemplo.test";
const DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "movimenta_novo_gama",
  dateStrings: true,
  allowPublicKeyRetrieval: true
});

let ok = 0;
let falhas = 0;

async function chamar(metodo, rota, corpo, token) {
  const r = await fetch(BASE + rota, {
    method: metodo,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  let dados = {};
  try { dados = await r.json(); } catch { /* sem corpo */ }
  return { status: r.status, dados };
}

function conferir(descricao, condicao, detalhe = "") {
  if (condicao) { ok++; console.log(`  ✔ ${descricao}`); }
  else { falhas++; console.log(`  ✘ ${descricao} ${detalhe}`); }
}

function titulo(t) { console.log(`\n${t}`); }

function cpfAleatorio() {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += d[i] * (t + 1 - i);
    d.push(((soma * 10) % 11) % 10);
  }
  if (new Set(d).size === 1) return cpfAleatorio();
  return d.join("").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
}

const sufixo = Date.now().toString(36);
const novoUsuario = (apelido, extra = {}) => ({
  nome_completo: `Teste ${apelido}`,
  cpf: cpfAleatorio(),
  data_nascimento: "2000-05-10",
  telefone: "(61) 99999-1234",
  email: `teste.${apelido}.${sufixo}${DOMINIO}`,
  senha: SENHA,
  logradouro: "Rua 10, Quadra 04, Casa 12",
  bairro: "Pedregal",
  cidade: "Novo Gama",
  cep: "72860-000",
  aceite_lgpd: true,
  ...extra
});

async function limpar() {
  await db.query("DELETE p FROM presencas p JOIN agendamentos a ON a.id_agendamento = p.id_agendamento JOIN usuarios u ON u.id_usuario = a.id_usuario WHERE u.email LIKE ?", [`teste.%${DOMINIO}`]);
  await db.query("DELETE a FROM agendamentos a JOIN usuarios u ON u.id_usuario = a.id_usuario WHERE u.email LIKE ?", [`teste.%${DOMINIO}`]);
  await db.query("DELETE FROM turmas WHERE local_quadra LIKE '[TESTE]%'");
  await db.query("DELETE FROM usuarios WHERE email LIKE ?", [`teste.%${DOMINIO}`]);
}

async function login(email, senha = SENHA) {
  const r = await chamar("POST", "/api/login", { email, senha });
  return r.dados.token;
}

async function cadastrar(u) {
  const r = await chamar("POST", "/api/usuarios", u);
  return { ...r, token: r.dados.token, id: r.dados.id_usuario };
}

(async () => {
  console.log(`Testando API em ${BASE}`);
  await limpar();

  // ---------------- RN02 / RN03 ----------------
  titulo("RN02 · Campos obrigatórios e formatos válidos");
  conferir("cadastro vazio é recusado (400)", (await chamar("POST", "/api/usuarios", {})).status === 400);
  conferir("e-mail com formato inválido é recusado", (await chamar("POST", "/api/usuarios", novoUsuario("x1", { email: "sem-arroba" }))).status === 400);
  conferir("CPF inválido é recusado", (await chamar("POST", "/api/usuarios", novoUsuario("x2", { cpf: "111.111.111-11" }))).status === 400);
  conferir("senha curta/sem número é recusada", (await chamar("POST", "/api/usuarios", novoUsuario("x3", { senha: "abc" }))).status === 400);
  conferir("nome vazio é recusado", (await chamar("POST", "/api/usuarios", novoUsuario("x4", { nome_completo: "" }))).status === 400);

  titulo("RN03 · Aceite da LGPD obrigatório");
  conferir("cadastro sem aceite LGPD é recusado", (await chamar("POST", "/api/usuarios", novoUsuario("x5", { aceite_lgpd: false }))).status === 400);

  // ---------------- RN01 ----------------
  titulo("RN01 · E-mail e CPF únicos");
  const a = novoUsuario("a");
  const regA = await cadastrar(a);
  conferir("cadastro válido é gravado (201)", regA.status === 201, JSON.stringify(regA.dados));
  conferir("e-mail duplicado é recusado (409)", (await chamar("POST", "/api/usuarios", { ...novoUsuario("a2"), email: a.email })).status === 409);
  conferir("CPF duplicado é recusado (409)", (await chamar("POST", "/api/usuarios", { ...novoUsuario("a3"), cpf: a.cpf })).status === 409);

  // ---------------- RN04 ----------------
  titulo("RN04 · Acesso somente com login e senha");
  conferir("consulta sem login é bloqueada (401)", (await chamar("GET", "/api/dados-iniciais")).status === 401);
  conferir("senha errada é recusada (401)", (await chamar("POST", "/api/login", { email: a.email, senha: "errada123" })).status === 401);
  conferir("e-mail inexistente é recusado (401)", (await chamar("POST", "/api/login", { email: "nao.existe@exemplo.test", senha: SENHA })).status === 401);
  const tokenA = await login(a.email);
  conferir("login correto devolve token", Boolean(tokenA));
  const [[linha]] = await db.query("SELECT senha_hash FROM usuarios WHERE email = ?", [a.email]);
  conferir("senha gravada como hash bcrypt (não em texto)", linha.senha_hash.startsWith("$2") && linha.senha_hash !== SENHA);
  conferir("aluno não acessa chamada (403)", (await chamar("POST", "/api/chamada", { id_turma: 1, registros: [] }, tokenA)).status === 403);
  conferir("aluno não cria turma (403)", (await chamar("POST", "/api/turmas", {}, tokenA)).status === 403);

  // ---------------- turmas de teste ----------------
  const tokenAdmin = await login("admin.gama@exemplo.com", "123456");
  const tokenProf = await login("marina.prof@exemplo.com", "123456");
  conferir("administrador de demonstração consegue entrar", Boolean(tokenAdmin && tokenProf), "(rode o script SQL do projeto)");
  if (!tokenAdmin || !tokenProf) { await limpar(); process.exit(1); }

  const dia = DIAS[(new Date().getDay() + 3) % 7];
  const criarTurma = async (inicio, fim, extra = {}) => {
    const r = await chamar("POST", "/api/turmas", {
      id_modalidade: 1, dia_semana: dia, hora_inicio: inicio, hora_fim: fim, capacidade_maxima: 10,
      idade_minima: 12, idade_maxima: null, local_quadra: "[TESTE] Quadra", ...extra
    }, tokenAdmin);
    return r.dados.id_turma;
  };
  titulo("Painel admin · validação de turma");
  conferir("turma com término antes do início é recusada", (await chamar("POST", "/api/turmas", {
    id_modalidade: 1, dia_semana: dia, hora_inicio: "10:00", hora_fim: "09:00", capacidade_maxima: 5, idade_minima: 10, local_quadra: "[TESTE] x"
  }, tokenAdmin)).status === 400);
  const t1 = await criarTurma("06:00", "07:00");
  const t2 = await criarTurma("07:00", "08:00");
  const t3 = await criarTurma("08:00", "09:00");
  const tFila = await criarTurma("09:00", "10:00", { capacidade_maxima: 1 });
  conferir("admin cadastra turmas de teste", [t1, t2, t3, tFila].every(Boolean));

  const reservar = (token, idTurma) => chamar("POST", "/api/agendamentos", { id_turma: idTurma }, token);

  // ---------------- RN05 ----------------
  titulo("RN05 · Moradores de Novo Gama e faixa etária");
  const regC = await cadastrar(novoUsuario("c", { cidade: "Brasília" }));
  conferir("morador de outra cidade não reserva (403)", (await reservar(regC.token, t1)).status === 403);
  const regD = await cadastrar(novoUsuario("d", { data_nascimento: new Date(Date.now() - 11 * 365.25 * 864e5).toISOString().slice(0, 10) }));
  conferir("aluno abaixo da idade mínima não reserva (403)", (await reservar(regD.token, t1)).status === 403);

  // ---------------- RN06 / RN09 ----------------
  titulo("RN06 · Limite de 2 reservas confirmadas por semana · RN09 · sem duplicidade");
  const r1 = await reservar(tokenA, t1);
  const r2 = await reservar(tokenA, t2);
  conferir("1ª e 2ª reservas ficam CONFIRMADAS", r1.dados.status_reserva === "CONFIRMADO" && r2.dados.status_reserva === "CONFIRMADO");
  conferir("3ª reserva na mesma semana é recusada (409)", (await reservar(tokenA, t3)).status === 409);
  conferir("reserva repetida na mesma aula é recusada (409)", (await reservar(tokenA, t1)).status === 409);
  conferir("a data da aula é calculada no servidor e é futura", r1.dados.data_aula >= new Date().toISOString().slice(0, 10));

  // ---------------- RN08 ----------------
  titulo("RN08 · Fila de espera (FIFO) e promoção automática");
  const regB = await cadastrar(novoUsuario("b"));
  const regE = await cadastrar(novoUsuario("e"));
  const rb = await reservar(regB.token, tFila);
  const re = await reservar(regE.token, tFila);
  conferir("1º aluno fica CONFIRMADO na turma de 1 vaga", rb.dados.status_reserva === "CONFIRMADO");
  conferir("2º aluno entra na LISTA_ESPERA", re.dados.status_reserva === "LISTA_ESPERA");
  const dadosE1 = (await chamar("GET", "/api/dados-iniciais", null, regE.token)).dados;
  const agE = dadosE1.agendamentos.find((x) => x.id_turma === tFila);
  conferir("posição na fila é informada (1ª)", agE && Number(agE.posicao_fila) === 1);
  const agB = (await chamar("GET", "/api/dados-iniciais", null, regB.token)).dados.agendamentos.find((x) => x.id_turma === tFila);
  const cancelB = await chamar("POST", `/api/agendamentos/${agB.id_agendamento}/cancelar`, {}, regB.token);
  conferir("cancelamento com antecedência não gera bloqueio", cancelB.status === 200 && cancelB.dados.bloqueio_aplicado === false);
  conferir("vaga liberada promove o próximo da fila", cancelB.dados.vaga_promovida === true);
  const agE2 = (await chamar("GET", "/api/dados-iniciais", null, regE.token)).dados.agendamentos.find((x) => x.id_turma === tFila);
  conferir("aluno da fila passou a CONFIRMADO", agE2 && agE2.status_reserva === "CONFIRMADO");

  // ---------------- RN07 ----------------
  titulo("RN07 · Bloqueio de 7 dias (cancelamento tardio e falta)");
  const modoDemo = (await chamar("GET", "/api/dados-iniciais", null, tokenA)).dados.config.modo_demo;
  if (modoDemo) {
    const rb1 = await reservar(regB.token, t1);
    const cancelTarde = await chamar("POST", `/api/agendamentos/${(await chamar("GET", "/api/dados-iniciais", null, regB.token)).dados.agendamentos.find((x) => x.id_turma === t1 && x.status_reserva === "CONFIRMADO").id_agendamento}/cancelar`, { simular_tardio: true }, regB.token);
    conferir("cancelamento com menos de 2h aplica bloqueio", rb1.status === 201 && cancelTarde.dados.bloqueio_aplicado === true);
    const bloqueada = await reservar(regB.token, t2);
    conferir("aluno bloqueado não consegue reservar (403)", bloqueada.status === 403, bloqueada.dados.erro);
  } else {
    console.log("  - cancelamento tardio ignorado (inicie o servidor com MODO_DEMO=true)");
  }
  const chamadaAlunoSimples = await chamar("POST", "/api/chamada", { id_turma: tFila, registros: [{ id_agendamento: agE2.id_agendamento, situacao: "FALTA" }] }, tokenProf);
  conferir("professor registra FALTA na chamada", chamadaAlunoSimples.status === 200 && chamadaAlunoSimples.dados.faltas === 1, JSON.stringify(chamadaAlunoSimples.dados));
  const bloqueadoPorFalta = await reservar(regE.token, t3);
  conferir("aluno com falta fica bloqueado (403)", bloqueadoPorFalta.status === 403, bloqueadoPorFalta.dados.erro);
  const [[presenca]] = await db.query("SELECT situacao FROM presencas WHERE id_agendamento = ?", [agE2.id_agendamento]);
  conferir("presença gravada na tabela presencas", presenca && presenca.situacao === "FALTA");

  // ---------------- UPDATE / DELETE ----------------
  titulo("Atualização e exclusão (CRUD)");
  const upd = await chamar("PUT", "/api/usuarios/me", { telefone: "(61) 98888-7777", bairro: "Centro", logradouro: "Rua Nova, 99" }, tokenA);
  const [[tel]] = await db.query("SELECT telefone FROM usuarios WHERE email = ?", [a.email]);
  conferir("UPDATE do telefone persistido no MySQL", upd.status === 200 && tel.telefone === "(61) 98888-7777");
  conferir("turma com reservas não pode ser excluída (409)", (await chamar("DELETE", `/api/turmas/${t1}`, null, tokenAdmin)).status === 409);
  const t4 = await criarTurma("11:00", "12:00");
  conferir("turma sem reservas é excluída (DELETE)", (await chamar("DELETE", `/api/turmas/${t4}`, null, tokenAdmin)).status === 200);
  const tog = await chamar("PATCH", `/api/turmas/${t3}/status`, null, tokenAdmin);
  conferir("admin inativa turma (UPDATE de status)", tog.dados.status_turma === "INATIVA");

  await limpar();
  await db.end();
  console.log(`\nResultado: ${ok} verificações aprovadas, ${falhas} falha(s).`);
  process.exit(falhas ? 1 : 0);
})().catch(async (err) => {
  console.error("Erro ao executar os testes:", err.message);
  try { await limpar(); } catch { /* ignora */ }
  process.exit(1);
});
