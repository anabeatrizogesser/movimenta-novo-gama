
CREATE DATABASE IF NOT EXISTS movimenta_novo_gama
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE movimenta_novo_gama;

-- ---------------------------------------------------------------------
-- USUARIOS
-- Mudanças: aceite_lgpd sem DEFAULT (consentimento precisa ser explícito)
--           e CHECK nos valores de perfil.
-- ---------------------------------------------------------------------
CREATE TABLE usuarios (
  id_usuario      INT AUTO_INCREMENT PRIMARY KEY, 
  nome_completo   VARCHAR(120) NOT NULL, 
  cpf             VARCHAR(14)  NOT NULL, 
  data_nascimento DATE         NOT NULL, 
  telefone        VARCHAR(20)  NOT NULL, 
  email           VARCHAR(120) NOT NULL, 
  senha_hash      VARCHAR(255) NOT NULL,              
  perfil          ENUM('ALUNO','PROFESSOR','ADMIN') NOT NULL DEFAULT 'ALUNO', 
  bloqueado_ate   DATETIME NULL,                      -- RN07: bloqueio temporário de 7 dias 
  aceite_lgpd     BOOLEAN  NOT NULL DEFAULT 0,    -- RN03 
  CONSTRAINT uq_usuarios_email UNIQUE (email),        -- RN01 
  CONSTRAINT uq_usuarios_cpf   UNIQUE (cpf)           -- RN01 
) ENGINE=InnoDB; 

-- ---------------------------------------------------------------------
-- ENDERECOS
-- ---------------------------------------------------------------------
CREATE TABLE enderecos (
  id_endereco       INT AUTO_INCREMENT PRIMARY KEY, 
  id_usuario        INT          NOT NULL, 
  logradouro        VARCHAR(150) NOT NULL, 
  numero            VARCHAR(10)  NOT NULL DEFAULT 'S/N', 
  bairro            VARCHAR(80)  NOT NULL, 
  cidade            VARCHAR(80)  NOT NULL, 
  uf                CHAR(2)      NOT NULL, 
  cep               VARCHAR(9)   NOT NULL, 
  morador_novo_gama BOOLEAN   NOT NULL DEFAULT 0,  -- RN05 
  CONSTRAINT fk_end_usuario FOREIGN KEY (id_usuario) 
    REFERENCES usuarios (id_usuario) ON DELETE CASCADE 
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- MODALIDADES
-- ---------------------------------------------------------------------
CREATE TABLE modalidades (
  id_modalidade INT AUTO_INCREMENT PRIMARY KEY, 
  nome          VARCHAR(60)  NOT NULL, 
  descricao     VARCHAR(255) NULL, 
  ativa         BOOLEAN    NOT NULL DEFAULT 1 
) ENGINE=InnoDB; 
-- ---------------------------------------------------------------------
-- TURMAS
-- ---------------------------------------------------------------------
CREATE TABLE turmas (
  id_turma          INT AUTO_INCREMENT PRIMARY KEY, 
  id_modalidade     INT         NOT NULL, 
  id_professor      INT         NOT NULL, 
  dia_semana        VARCHAR(20) NOT NULL, 
  hora_inicio       TIME        NOT NULL, 
  hora_fim          TIME        NOT NULL, 
  periodo           VARCHAR(10) NOT NULL, 
  capacidade_maxima INT         NOT NULL, 
  idade_minima      INT         NOT NULL, 
  idade_maxima      INT         NULL, 
  local_quadra      VARCHAR(100) NOT NULL, 
  status_turma      VARCHAR(10) NOT NULL DEFAULT 'ATIVA', 
  CONSTRAINT fk_turma_modalidade FOREIGN KEY (id_modalidade) REFERENCES modalidades (id_modalidade), 
  CONSTRAINT fk_turma_professor  FOREIGN KEY (id_professor)  REFERENCES usuarios (id_usuario) 
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- AGENDAMENTOS
-- ---------------------------------------------------------------------
CREATE TABLE agendamentos (
  id_agendamento         INT AUTO_INCREMENT PRIMARY KEY, 
  id_usuario             INT         NOT NULL, 
  id_turma               INT         NOT NULL, 
  data_aula              DATE        NOT NULL, 
  data_hora_reserva      DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP, 
  status_reserva         VARCHAR(15) NOT NULL DEFAULT 'CONFIRMADO',  -- CONFIRMADO | LISTA_ESPERA | CANCELADO 
  data_hora_cancelamento DATETIME    NULL, 
  CONSTRAINT uq_agendamento UNIQUE (id_usuario, id_turma, data_aula), -- RN09: sem reserva duplicada 
  CONSTRAINT fk_ag_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario), 
  CONSTRAINT fk_ag_turma   FOREIGN KEY (id_turma)   REFERENCES turmas (id_turma) 
) ENGINE=InnoDB; 

-- ---------------------------------------------------------------------
-- PRESENCAS
-- ---------------------------------------------------------------------
CREATE TABLE presencas (
  id_presenca    INT AUTO_INCREMENT PRIMARY KEY, 
  id_agendamento INT         NOT NULL, 
  registrado_por INT         NOT NULL, 
  situacao       VARCHAR(10) NOT NULL,                -- PRESENTE | FALTA 
  data_registro  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP, 
  CONSTRAINT uq_presenca UNIQUE (id_agendamento), 
  CONSTRAINT fk_pres_ag  FOREIGN KEY (id_agendamento) REFERENCES agendamentos (id_agendamento), 
  CONSTRAINT fk_pres_usr FOREIGN KEY (registrado_por) REFERENCES usuarios (id_usuario) 
) ENGINE=InnoDB;

-- =====================================================================
-- DADOS DE EXEMPLO-- CARGA INICIAL (usuários de demonstração: senha "123456", guardada como hash bcrypt) 
-- =====================================================================
INSERT IGNORE INTO usuarios (id_usuario, nome_completo, cpf, data_nascimento, telefone, email, senha_hash, perfil, aceite_lgpd) VALUES 
(1, 'Gabriel Silva', '111.222.333-44', '2012-06-15', '(61) 99999-0000', 'gabriel.silva@exemplo.com', '$2b$10$HURZYG4IV6vJLcnj8HdI4uMHGUarqSsLfJ9pLz9y61cy6FmUnDJlu', 'ALUNO',     1), 
(2, 'Marina Costa',  '222.333.444-55', '1992-03-10', '(61) 98888-1111', 'marina.prof@exemplo.com',     '$2b$10$HURZYG4IV6vJLcnj8HdI4uMHGUarqSsLfJ9pLz9y61cy6FmUnDJlu', 'PROFESSOR', 1), 
(3, 'Carlos Admin',  '333.444.555-66', '1988-11-20', '(61) 97777-2222', 'admin.gama@exemplo.com',      '$2b$10$HURZYG4IV6vJLcnj8HdI4uMHGUarqSsLfJ9pLz9y61cy6FmUnDJlu', 'ADMIN',     1), 
(4, 'Ana Souza',     '444.555.666-77', '1998-09-02', '(61) 96666-3333', 'ana.souza@exemplo.com',       '$2b$10$HURZYG4IV6vJLcnj8HdI4uMHGUarqSsLfJ9pLz9y61cy6FmUnDJlu', 'ALUNO',     1);

UPDATE usuarios 
   SET senha_hash = '$2b$10$HURZYG4IV6vJLcnj8HdI4uMHGUarqSsLfJ9pLz9y61cy6FmUnDJlu' 
WHERE id_usuario IN (1,2,3,4) AND senha_hash LIKE '%exemplo_hash%'; 

INSERT IGNORE INTO enderecos (id_endereco, id_usuario, logradouro, numero, bairro, cidade, uf, cep, morador_novo_gama) VALUES 
(1, 1, 'Rua 12, Quadra 05', '120', 'Pedregal',            'Novo Gama', 'GO', '72860-000', 1), 
(2, 4, 'Rua 08, Quadra 11', '45',  'Parque Estrela Dalva', 'Novo Gama', 'GO', '72860-000', 1); 

INSERT IGNORE INTO modalidades (id_modalidade, nome, descricao, ativa) VALUES 
(1, 'Futsal',   'Aulas de futsal comunitário com foco em trabalho em equipe', 1), 
(2, 'Vôlei',    'Aulas de voleibol para diferentes faixas etárias', 1), 
(3, 'Basquete', 'Treinamento básico e recreativo de basquete', 1); 

INSERT IGNORE INTO turmas (id_turma, id_modalidade, id_professor, dia_semana, hora_inicio, hora_fim, periodo, capacidade_maxima, idade_minima, idade_maxima, local_quadra, status_turma) VALUES 
(1, 1, 2, 'Segunda-feira', '08:00:00', '09:00:00', 'Manhã', 20, 12, 17,   'Centro Esportivo · Quadra 01', 'ATIVA'), 
(2, 2, 2, 'Segunda-feira', '16:00:00', '17:00:00', 'Tarde',  2, 16, NULL, 'Centro Esportivo · Quadra 02', 'ATIVA'), 
(3, 3, 2, 'Terça-feira',   '19:00:00', '20:00:00', 'Noite', 20, 14, NULL, 'Centro Esportivo · Quadra 01', 'ATIVA'); 

-- --------------------------------------------------------------------- 
-- CONSULTAS DE VERIFICAÇÃO ( 
-- --------------------------------------------------------------------- 
SELECT id_usuario, nome_completo, email, perfil, LEFT(senha_hash, 7) AS prefixo_hash FROM usuarios; 
SHOW GRANTS FOR 'movimenta'@'localhost';
SELECT * FROM agendamentos; 