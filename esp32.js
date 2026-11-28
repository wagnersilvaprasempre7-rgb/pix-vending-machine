

const config = require("./config");
const { pool } = require("./db");

async function consultarESP32(req, res) {
  try {
    const token = req.query.token;
    const porta = Number(req.query.porta);

    if (!config.esp32Token || token !== config.esp32Token) {
      return res.status(403).json({
        abrir: false,
        erro: "Token inválido"
      });
    }

    if (!Number.isInteger(porta) || porta < 1 || porta > 30) {
      return res.status(400).json({
        abrir: false,
        erro: "Porta inválida"
      });
    }

    const resultado = await pool.query(
      `WITH proximo AS (
         SELECT id
         FROM comandos_abertura
         WHERE porta = $1
           AND (
             status = 'pending'
             OR (
               status = 'processing'
               AND reservado_ate < NOW()
             )
           )
         ORDER BY criado_em ASC, id ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE comandos_abertura AS c
       SET status = 'processing',
           reservado_ate = NOW() + INTERVAL '30 seconds'
       FROM proximo
       WHERE c.id = proximo.id
       RETURNING c.id, c.porta, c.pagamento_id`,
      [porta]
    );

    if (resultado.rowCount === 0) {
      return res.status(200).json({
        abrir: false,
        porta
      });
    }

    const comando = resultado.rows[0];

    console.log(
      `Comando ${comando.id} entregue para porta ${comando.porta}.`
    );

    return res.status(200).json({
      abrir: true,
      porta: comando.porta,
      comandoId: String(comando.id),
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

async function confirmarESP32(req, res) {
  try {
    const autorizacao = req.headers.authorization || "";
    const token = autorizacao.replace(/^Bearer\s+/i, "");
    const comandoId = req.body?.comandoId;
    const porta = Number(req.body?.porta);

    if (!config.esp32Token || token !== config.esp32Token) {
      return res.status(403).json({
        sucesso: false,
        erro: "Token inválido"
      });
    }

    if (!comandoId || !/^\d+$/.test(String(comandoId)) ||
        !Number.isInteger(porta) || porta < 1 || porta > 30) {
      return res.status(400).json({
        sucesso: false,
        erro: "Identificador ou porta inválidos"
      });
    }

    const resultado = await pool.query(
      `UPDATE comandos_abertura
       SET status = 'completed',
           concluido_em = NOW(),
           reservado_ate = NULL
       WHERE id = $1
         AND porta = $2
         AND status IN ('processing', 'completed')
       RETURNING id`,
      [String(comandoId), porta]
    );

    if (resultado.rowCount === 0) {
      return res.status(404).json({
        sucesso: false,
        erro: "Comando não encontrado"
      });
    }

    console.log(
      `ACK recebido: comando ${comandoId}, porta ${porta}.`
    );

    return res.status(200).json({
      sucesso: true,
      confirmado: true,
      comandoId: String(comandoId)
    });

  } catch (erro) {
    console.error("Erro na confirmação ACK:", erro.message);

    return res.status(500).json({
      sucesso: false,
      erro: "Erro ao confirmar comando"
    });
  }
}

module.exports = {
  consultarESP32,
  confirmarESP32
};

