
const { pool } = require("./db");
const { consultarPagamento } = require("./mercadopago");
const produtos = require("./produtos");

async function processarWebhook(req, res) {
  try {
    console.log("Notificação do Mercado Pago recebida.");

    const paymentId =
      req.body?.data?.id ||
      req.query["data.id"] ||
      req.query.id;

    if (!paymentId) {
      console.log("Notificação sem ID de pagamento.");
      return res.status(200).json({ recebido: true });
    }

    // Confirma o pagamento diretamente na API do Mercado Pago.
    const pagamento = await consultarPagamento(paymentId);

    console.log("ID:", pagamento.id);
    console.log("Status:", pagamento.status);
    console.log("Referência:", pagamento.external_reference);

    // Somente pagamentos aprovados podem liberar portas.
    if (pagamento.status !== "approved") {
      return res.status(200).json({
        recebido: true,
        status: pagamento.status
      });
    }

    // Confere se o pagamento foi feito por PIX.
    if (pagamento.payment_method_id !== "pix") {
      console.log("Pagamento não realizado por PIX.");
      return res.status(200).json({
        recebido: true,
        erro: "Método de pagamento inválido"
      });
    }

    // Identifica a porta vinculada ao pagamento.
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

    // Confere o valor efetivamente pago com o preço cadastrado.
    const valorPago = Number(pagamento.transaction_amount);
    const valorEsperado = Number(produto.valor);

    if (
      !Number.isFinite(valorPago) ||
      Math.abs(valorPago - valorEsperado) > 0.01
    ) {
      console.log("Valor do pagamento não confere.");
      return res.status(200).json({
        recebido: true,
        erro: "Valor do pagamento diferente do produto"
      });
    }

    // Registra o comando no banco, sem duplicar o pagamento.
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
        `Pagamento aprovado. Comando registrado para a porta ${porta}.`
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

