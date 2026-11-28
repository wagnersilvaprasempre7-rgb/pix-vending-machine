
const crypto = require("crypto");
const { pool } = require("./db");
const { consultarPagamento } = require("./mercadopago");
const config = require("./config");
const produtos = require("./produtos");

// Valida a assinatura oficial enviada pelo Mercado Pago.
function validarAssinatura(req) {
  const secret = config.webhookSecret;

  if (!secret) {
    console.error("MP_WEBHOOK_SECRET não configurado no Render.");
    return false;
  }

  const assinatura = req.headers["x-signature"];
  const requestId = req.headers["x-request-id"];
  const dataId = req.query["data.id"];

  if (!assinatura || !requestId || !dataId) {
    console.error("Dados necessários para validar o webhook ausentes.");
    return false;
  }

  let timestamp = "";
  let hashRecebido = "";

  for (const parte of assinatura.split(",")) {
    const [chave, ...valores] = parte.trim().split("=");

    if (chave === "ts") {
      timestamp = valores.join("=");
    }

    if (chave === "v1") {
      hashRecebido = valores.join("=");
    }
  }

  if (!timestamp || !hashRecebido) {
    console.error("Formato da assinatura inválido.");
    return false;
  }

  const manifesto =
    `id:${String(dataId).toLowerCase()};` +
    `request-id:${requestId};` +
    `ts:${timestamp};`;

  const hashCalculado = crypto
    .createHmac("sha256", secret)
    .update(manifesto)
    .digest("hex");

  const hashA = Buffer.from(hashCalculado, "hex");
  const hashB = Buffer.from(hashRecebido, "hex");

  if (
    hashA.length !== hashB.length ||
    !crypto.timingSafeEqual(hashA, hashB)
  ) {
    console.error("Assinatura do webhook inválida.");
    return false;
  }

  return true;
}

async function processarWebhook(req, res) {
  try {
    console.log("Notificação do Mercado Pago recebida.");

    // Primeiro autentica a notificação.
    if (!validarAssinatura(req)) {
      return res.status(401).json({
        recebido: false,
        erro: "Assinatura inválida ou ausente"
      });
    }

    const paymentId = req.query["data.id"];

    if (!paymentId) {
      return res.status(200).json({ recebido: true });
    }

    // Consulta o pagamento diretamente na API oficial.
    const pagamento = await consultarPagamento(paymentId);

    console.log("Pagamento consultado:", pagamento.id);
    console.log("Status:", pagamento.status);
    console.log("Referência:", pagamento.external_reference);

    if (pagamento.status !== "approved") {
      return res.status(200).json({
        recebido: true,
        status: pagamento.status
      });
    }

    if (pagamento.payment_method_id !== "pix") {
      console.log("Pagamento não realizado por PIX.");

      return res.status(200).json({
        recebido: true,
        erro: "Método de pagamento inválido"
      });
    }

    // Identifica a porta.
    const referencia = pagamento.external_reference || "";
    const correspondencia = referencia.match(/^PORTA_(\d{1,2})$/);

    if (!correspondencia) {
      console.log("Referência inválida:", referencia);

      return res.status(200).json({
        recebido: true,
        erro: "Referência inválida"
      });
    }

    const porta = Number(correspondencia[1]);
    const produto = produtos[porta];

    if (!produto || porta < 1 || porta > 30) {
      return res.status(200).json({
        recebido: true,
        erro: "Porta ou produto não cadastrado"
      });
    }

    // Confere o valor pago.
    const valorPago = Number(pagamento.transaction_amount);
    const valorEsperado = Number(produto.valor);

    if (
      !Number.isFinite(valorPago) ||
      !Number.isFinite(valorEsperado) ||
      Math.abs(valorPago - valorEsperado) > 0.01
    ) {
      console.log("Valor do pagamento não confere.");

      return res.status(200).json({
        recebido: true,
        erro: "Valor do pagamento diferente do produto"
      });
    }

    // Registra o comando no PostgreSQL sem duplicar pagamentos.
    const resultado = await pool.query(
      `INSERT INTO comandos_abertura (porta, pagamento_id)
       VALUES ($1, $2)
       ON CONFLICT (pagamento_id) DO NOTHING
       RETURNING id`,
      [porta, String(pagamento.id)]
    );

    if (resultado.rowCount === 0) {
      console.log("Pagamento já registrado anteriormente.");
    } else {
      console.log(
        `PAGAMENTO APROVADO: comando registrado para porta ${porta}.`
      );
    }

    return res.status(200).json({
      recebido: true,
      pagamento: String(pagamento.id),
      status: pagamento.status,
      porta,
      liberacaoRegistrada: true,
      comandoNovo: resultado.rowCount > 0
    });

  } catch (erro) {
    console.error("Erro no webhook:", erro.message);

    return res.status(500).json({
      recebido: false,
      erro: "Erro interno ao processar notificação"
    });
  }
}

module.exports = {
  processarWebhook
};

