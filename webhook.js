
const crypto = require("crypto");
const config = require("./config");
const { pool } = require("./db");
const { consultarPagamento } = require("./mercadopago");

function validarAssinatura(req) {
  const secret = config.webhookSecret;

  if (!secret) {
    console.error("MP_WEBHOOK_SECRET não configurado.");
    return false;
  }

  const signature = req.headers["x-signature"];
  const requestId = req.headers["x-request-id"];
  const dataId = req.body?.data?.id || req.query["data.id"] || req.query.id;

  if (!signature || !requestId || !dataId) {
    return false;
  }

  let timestamp = "";
  let receivedHash = "";

  for (const part of signature.split(",")) {
    const [key, ...valueParts] = part.trim().split("=");
    const value = valueParts.join("=");

    if (key === "ts") timestamp = value;
    if (key === "v1") receivedHash = value;
  }

  if (!timestamp || !receivedHash) return false;

  const manifest =
    `id:${String(dataId).toLowerCase()};` +
    `request-id:${requestId};` +
    `ts:${timestamp};`;

  const expectedHash = crypto
    .createHmac("sha256", secret)
    .update(manifest)
    .digest("hex");

  try {
    const received = Buffer.from(receivedHash, "hex");
    const expected = Buffer.from(expectedHash, "hex");

    return (
      received.length === expected.length &&
      crypto.timingSafeEqual(received, expected)
    );
  } catch {
    return false;
  }
}

async function processarWebhook(req, res) {
  try {
    console.log("Notificação do Mercado Pago recebida.");

    if (!validarAssinatura(req)) {
      console.error("Assinatura do webhook inválida ou ausente.");
      return res.status(401).json({
        recebido: false,
        erro: "Assinatura inválida"
      });
    }

    const paymentId =
      req.body?.data?.id ||
      req.query["data.id"] ||
      req.query.id;

    if (!paymentId) {
      return res.status(200).json({ recebido: true });
    }

    const pagamento = await consultarPagamento(paymentId);

    console.log("Pagamento:", pagamento.id);
    console.log("Status:", pagamento.status);
    console.log("Referência:", pagamento.external_reference);

    if (pagamento.status !== "approved") {
      return res.status(200).json({
        recebido: true,
        status: pagamento.status
      });
    }

    const referencia = pagamento.external_reference || "";
    const correspondencia = referencia.match(/^PORTA_(\d{1,2})$/);

    if (!correspondencia) {
      console.error("Referência de porta inválida:", referencia);
      return res.status(200).json({
        recebido: true,
        erro: "Referência de porta inválida"
      });
    }

    const porta = Number(correspondencia[1]);

    if (porta < 1 || porta > 30) {
      return res.status(200).json({
        recebido: true,
        erro: "Número de porta inválido"
      });
    }

    await pool.query(
      `INSERT INTO comandos_abertura (porta, pagamento_id)
       VALUES ($1, $2)
       ON CONFLICT (pagamento_id) DO NOTHING`,
      [porta, String(pagamento.id)]
    );

    console.log(`Comando registrado no PostgreSQL para a porta ${porta}.`);

    return res.status(200).json({
      recebido: true,
      pagamento: String(pagamento.id),
      porta,
      liberacaoRegistrada: true
    });
  } catch (erro) {
    console.error("Erro ao processar webhook:", erro.message);

    return res.status(500).json({
      recebido: false,
      erro: "Erro interno ao processar notificação"
    });
  }
}

module.exports = {
  processarWebhook,
  validarAssinatura
};

