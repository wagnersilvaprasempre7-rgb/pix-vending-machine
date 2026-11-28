
const { Pool } = require("pg");
const config = require("./config");

if (!config.databaseUrl) {
  throw new Error("DATABASE_URL não foi configurada no Render.");
}

const pool = new Pool({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
  max: 5
});

pool.on("error", (erro) => {
  console.error("Erro inesperado no PostgreSQL:", erro.message);
});

async function iniciarBanco() {
  await pool.query("SELECT NOW()");

  await pool.query(`
    CREATE TABLE IF NOT EXISTS comandos_abertura (
      id BIGSERIAL PRIMARY KEY,
      porta INTEGER NOT NULL CHECK (porta BETWEEN 1 AND 30),
      pagamento_id TEXT NOT NULL UNIQUE,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    ALTER TABLE comandos_abertura
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
  `);

  await pool.query(`
    ALTER TABLE comandos_abertura
    ADD COLUMN IF NOT EXISTS reservado_ate TIMESTAMPTZ;
  `);

  await pool.query(`
    ALTER TABLE comandos_abertura
    ADD COLUMN IF NOT EXISTS concluido_em TIMESTAMPTZ;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_comandos_porta_status
    ON comandos_abertura (porta, status, criado_em);
  `);

  console.log("PostgreSQL conectado.");
  console.log("Tabela comandos_abertura verificada.");
  console.log("Sistema de confirmação ACK habilitado.");
}

module.exports = {
  pool,
  iniciarBanco
};

