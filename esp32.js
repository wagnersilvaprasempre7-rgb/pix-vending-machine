
const config = require("./config");
const { pool } = require("./db");

async function consultarESP32(req, res) {
  try {
    const token = req.query.token;
    const portaSolicitada = Number(req.query.porta);

    if (!config.esp32Token || token !== config.esp32Token) {
      return res.status(403).json({
        abrir: false,
        erro: "Token inválido"
      });
    }

    if (
      !Number.isInteger(portaSolicitada) ||
      portaSolicitada < 1 ||
      portaSolicitada > 30
    ) {
      return res.status(400).json({
        abrir: false,
        erro: "Informe uma porta válida entre 1 e 30"
      });
    }

    // Retira um único comando pendente dessa porta.
    // A operação é atômica no PostgreSQL.
    const resultado = await pool.query(
      `DELETE FROM comandos_abertura
       WHERE id = (
         SELECT id
         FROM comandos_abertura
         WHERE porta = $1
         ORDER BY criado_em ASC, id ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING porta, pagamento_id`,
      [portaSolicitada]
    );

    if (resultado.rowCount === 0) {
      return res.status(200).json({
        abrir: false,
        porta: portaSolicitada
      });
    }

    const comando = resultado.rows[0];

    console.log(
      `Comando entregue ao ESP32: porta ${comando.porta}, pagamento ${comando.pagamento_id}`
    );

    return res.status(200).json({
      abrir: true,
      porta: comando.porta,
      pagamento: comando.pagamento_id
    });
  } catch (erro) {
    console.error("Erro na consulta do ESP32:", erro.message);

    return res.status(500).json({
      abrir: false,
      erro: "Erro ao consultar comando"
    });
  }
}

module.exports = { consultarESP32 };

