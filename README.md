# Movimenta Novo Gama · Sistema de Agendamento Esportivo Municipal

> **Atividade Prática 3 – Desenvolvimento do MVP Funcional**
> Primeira versão funcional (Minimum Viable Product) para gestão e agendamento gratuito de aulas esportivas comunitárias no município de Novo Gama – GO.

---

## 1. Descrição do Projeto

* **Nome do Sistema:** Movimenta Novo Gama
* **Objetivo:** Disponibilizar uma plataforma web gratuita para que moradores de Novo Gama consultem turmas esportivas (Futsal, Vôlei e Basquete), reservem vagas semanais online, acompanhem sua posição na fila de espera e para que professores e administradores gerenciem chamadas e ofertas de vagas.
* **Problema Resolvido:** Substitui controles manuais e presenciais de inscrição nas quadras e ginásios comunitários, evitando superlotação, falta de controle de frequência, inscrições fora da faixa etária e ausência de transparência sobre vagas disponíveis.
* **Público-Alvo:**
  * **Alunos / Moradores de Novo Gama:** cidadãos interessados em participar gratuitamente das modalidades esportivas do município.
  * **Professores:** registram presença/falta das turmas confirmadas.
  * **Administradores:** abrem, editam, inativam e excluem turmas e acompanham a ocupação.

---

## 2. Funcionalidades Implementadas no MVP

| Requisito da atividade | O que foi implementado |
| :--- | :--- |
| **1.1 Interface** | Login, cadastro, vitrine de turmas, minhas reservas, perfil, chamada (professor) e painel administrativo, com navegação entre telas, layout responsivo, botões funcionais e mensagens de retorno (*toast*). Menus de gestão aparecem apenas para o perfil autorizado. |
| **1.2 Cadastro** | Cadastro de moradores (`usuarios` + `enderecos`) e de turmas (`turmas`), com validação de campos obrigatórios e formatos (CPF, e-mail, telefone, CEP, senha), tratamento de erros e mensagens de confirmação. |
| **1.3 Consulta** | Listagem de turmas direto do MySQL, com filtro por modalidade, busca por texto (modalidade/quadra) e filtro por turno; ocupação e fila de espera em tempo real; histórico de reservas e posição na fila. |
| **1.4 Regras de negócio** | 9 regras (RN01–RN09), todas validadas no **servidor** (ver seção 3) e cobertas por teste automático. |
| **1.5 Banco de dados** | `INSERT` (cadastro, reserva, turma, presença), `SELECT` (consultas), `UPDATE` (perfil, cancelamento, status da turma) e `DELETE` (exclusão de turma) usando dados reais do MySQL. |

---

## 3. Regras de Negócio Implementadas

| Código | Regra de Negócio | Como foi implementada |
| :--- | :--- | :--- |
| **RN01** | Não permitir cadastro de **e-mail ou CPF duplicados** | Restrições `UNIQUE` em `usuarios.email` e `usuarios.cpf` + consulta prévia na API (resposta 409 com mensagem clara). CPF é normalizado (`000.000.000-00`) para evitar duplicidade por formatação. |
| **RN02** | Não permitir **campos obrigatórios vazios** nem formatos inválidos | Validação no front-end (retorno imediato) **e** no servidor: nome, CPF com dígitos verificadores, data de nascimento, telefone, CEP, e-mail e senha (mín. 6 caracteres com letras e números). Colunas `NOT NULL` no banco. |
| **RN03** | Exigir **aceite da LGPD** no cadastro | Checkbox obrigatório; a API recusa o cadastro sem `aceite_lgpd = true` e grava o aceite em `usuarios.aceite_lgpd`. |
| **RN04** | Permitir acesso **somente com login e senha** | `POST /api/login` confere a senha com **bcrypt**; a API devolve um token de sessão (8h) exigido em todas as rotas, e o front só abre o sistema após o login. Senhas nunca são gravadas em texto. Rotas de chamada e administração exigem perfil PROFESSOR/ADMIN. |
| **RN05** | Reservas só para **moradores de Novo Gama** dentro da **faixa etária** da turma | Servidor consulta `enderecos.morador_novo_gama` e calcula a idade pela data de nascimento na data da aula. |
| **RN06** | Máximo de **2 reservas confirmadas por semana** | Servidor conta reservas `CONFIRMADO` do aluno na semana (segunda a domingo) da aula e recusa a 3ª (409). |
| **RN07** | **Bloqueio de 7 dias** por falta ou cancelamento tardio (< 2h) | Falta registrada na chamada ou cancelamento com menos de 2h grava `usuarios.bloqueado_ate`; novas reservas são recusadas (403) enquanto durar. |
| **RN08** | **Fila de espera (FIFO)** e promoção automática | Turma lotada gera `LISTA_ESPERA`; ao cancelar uma vaga confirmada, o primeiro da fila elegível (sem bloqueio e abaixo do limite semanal) é promovido. A posição na fila é exibida ao aluno. |
| **RN09** | Só reservar **aulas futuras** e sem **duplicidade** | A data da aula é calculada pelo servidor (próxima ocorrência futura do dia/horário da turma) e há `UNIQUE (id_usuario, id_turma, data_aula)`. |

### Como testar as regras

**Automático** (recomendado como evidência). Com o servidor em modo demonstração:

```bash
npm run start:demo        # terminal 1
npm run testar            # terminal 2
```

O script cria usuários e turmas de teste, confere cada regra (RN01 a RN09 + CRUD) e remove tudo ao final. A saída esperada termina com `Resultado: 40 verificações aprovadas, 0 falha(s).`

**Manual (pela interface):**

| Regra | Passo |
| :--- | :--- |
| RN01 | Cadastre dois moradores com o mesmo e-mail (ou CPF) → mensagem de duplicidade. |
| RN02/RN03 | Envie o cadastro com campo vazio, CPF inválido ou sem marcar a LGPD → mensagem de erro. |
| RN04 | Tente entrar com senha errada → "E-mail ou senha incorretos". |
| RN05 | Entre como `ana.souza@exemplo.com` e tente a turma de 12 a 17 anos → "Idade incompatível". |
| RN06 | Reserve duas turmas da mesma semana e tente a terceira → "Limite semanal atingido". |
| RN07 | Em modo demo, use "Simular cancel. <2h" em uma reserva confirmada → bloqueio de 7 dias. |
| RN08 | Preencha as 2 vagas da turma de Vôlei com 2 alunos e reserve com um 3º → o 3º entra na fila; cancele um e veja a promoção. |

---

## 4. Tecnologias Utilizadas

| Tecnologia | Finalidade |
| :--- | :--- |
| **HTML5** | Estrutura das telas (Login, Cadastro, Vitrine de Turmas, Minhas Reservas, Perfil, Chamada e Painel Admin). |
| **CSS3** | Estilização responsiva, grade de turmas, formulários, modais e notificações. |
| **JavaScript (ES6+)** | Interface dinâmica, máscaras, validações de retorno imediato e consumo da API com `fetch`. |
| **Node.js + Express** | Servidor (porta `3000`) que serve a aplicação, aplica as regras de negócio e expõe a API REST. |
| **MySQL** | Banco relacional `movimenta_novo_gama` (usuários, endereços, modalidades, turmas, agendamentos, presenças). |
| **bcryptjs** | Hash seguro das senhas. |
| **dotenv** | Credenciais do banco fora do código (arquivo `.env`). |
| **Git & GitHub** | Controle de versão e hospedagem do código-fonte e da documentação. |

---

## 5. Estrutura do Sistema

```text
movimenta-novo-gama/
├── index.html                 # Interface (autenticação e painéis)
├── server.js                  # API Express: autenticação, regras de negócio e acesso ao MySQL
├── package.json               # Dependências e scripts (start, start:demo, dev, testar)
├── .env.example               # Modelo de configuração (copie para .env)
├── .gitignore                 # Ignora node_modules/ e .env
├── README.md                  # Documentação técnica
├── database/
│   └── movimenta_novo_gama.sql   # Criação das tabelas e carga inicial
├── styles/
│   └── styles.css             # Estilos responsivos
├── scripts/
│   └── scripts.js             # Front-end: telas, validações de retorno imediato e chamadas à API
└── testes/
    └── testar-regras.js       # Teste automático das regras de negócio
```

**Arquitetura (3 camadas):** `index.html + scripts.js` (apresentação) → `server.js` (API REST e regras de negócio) → MySQL (persistência). O front-end nunca decide sozinho: toda regra é validada e gravada no servidor.

**Principais rotas da API**

| Rota | Função | Acesso |
| :--- | :--- | :--- |
| `POST /api/login` · `POST /api/logout` | Autenticação | Público / logado |
| `POST /api/usuarios` | Cadastro de morador | Público |
| `PUT /api/usuarios/me` | Atualizar contato | Logado |
| `GET /api/dados-iniciais` | Consulta de turmas, reservas e perfil | Logado |
| `POST /api/agendamentos` · `POST /api/agendamentos/:id/cancelar` | Reservar e cancelar | Logado |
| `POST /api/chamada` | Registrar presença/falta | Professor/Admin |
| `POST/PATCH/DELETE /api/turmas` | Gestão de turmas | Admin |

---

## 6. Instruções de Execução

### Pré-requisitos
* **Node.js** 18 ou superior;
* **MySQL Server** (porta `3306`) e **MySQL Workbench** (ou MariaDB);
* **Git** e navegador atualizado.

### Configuração do Banco de Dados
1. Abra o **MySQL Workbench**, conecte-se a `localhost:3306` e abra o arquivo `database/movimenta_novo_gama.sql`.
2. Execute o script inteiro (ícone de raio). Ele cria o banco `movimenta_novo_gama`, as 6 tabelas e os dados de demonstração. Pode ser executado novamente sem apagar dados.
3. Usuário do banco: recomenda-se criar um usuário próprio em vez de usar o `root`:
   ```sql
   CREATE USER 'movimenta'@'localhost' IDENTIFIED BY 'escolha_uma_senha';
   GRANT SELECT, INSERT, UPDATE, DELETE ON movimenta_novo_gama.* TO 'movimenta'@'localhost';
   ```

### Passos para Executar o Projeto
```bash
git clone https://github.com/anabeatrizogesser/movimenta-novo-gama.git
cd movimenta-novo-gama
npm install
cp .env.example .env        # no Windows (PowerShell): copy .env.example .env
# edite o .env com o usuário e a senha do seu MySQL
npm start
```
Acesse **http://localhost:3000**. Se o MySQL estiver fora do ar ou o `.env` estiver incorreto, o servidor informa o problema ao iniciar.

### Contas de demonstração (senha `123456`)

| Perfil | E-mail |
| :--- | :--- |
| Aluno (14 anos) | `gabriel.silva@exemplo.com` |
| Aluna (adulta) | `ana.souza@exemplo.com` |
| Professora | `marina.prof@exemplo.com` |
| Administrador | `admin.gama@exemplo.com` |

> Essas contas existem apenas para demonstração. Novos moradores se cadastram pela tela de cadastro (CPF precisa ser válido).

---

## 7. Segurança e Privacidade (LGPD)

* Senhas guardadas com **bcrypt**; credenciais do banco no `.env` (fora do Git).
* Todas as rotas (exceto login e cadastro) exigem sessão; ações de professor/admin conferem o perfil no servidor.
* O servidor serve apenas as pastas públicas (`styles/`, `scripts/` e `index.html`), nunca a raiz do projeto.
* Textos vindos do banco são escapados na tela (proteção contra XSS) e as consultas usam parâmetros (proteção contra SQL Injection).
* A API não devolve CPF, hash nem dados de outros alunos a quem não precisa deles; a chamada mostra apenas o nome do aluno.

---

## 8. Evidências de Funcionamento

Salve os arquivos de evidência na pasta `docs/` do repositório.

- [ ] **Banco com registros:** resultado de `SELECT * FROM usuarios;` (com `senha_hash` começando por `$2b$`) e de `SELECT * FROM agendamentos;`. Antes do print, oculte CPF, telefone e e-mail pessoais.
- [ ] **Telas do sistema:** login, vitrine de turmas, reserva confirmada, fila de espera, painel admin e chamada.
- [ ] **Teste das regras:** saída do `npm run testar` (40 verificações aprovadas).
- [ ] **Link do repositório GitHub** (público ou compartilhado com o avaliador).
- [ ] **Histórico de commits:** print da aba *Commits* do GitHub (`github.com/anabeatrizogesser/movimenta-novo-gama/commits/main`).

---

## 9. Limitações conhecidas e próximos passos

* A chamada refere-se à **próxima aula** da turma (não há seleção de data passada).
* As sessões ficam em memória: reiniciar o servidor exige novo login.
* Não há recuperação de senha nem limite de tentativas de login.
* Próximos passos: recuperação de senha, edição de turmas, relatórios de frequência e publicação em servidor.
