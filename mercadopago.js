
const { MercadoPagoConfig, Payment } = require("mercadopago");
const config = require("./config");

if (!config.mercadoPagoAccessToken) {
  throw new Error("MP_ACCESS_TOKEN não configurado.");
}

const client = new MercadoPagoConfig({
  accessToken: config.mercadoPagoAccessToken
});

const payment = new Payment(client);

async function criarPix({ porta, produto, valor }) {
  const numeroPorta = Number(porta);
  const preco = Number(valor);

  if (
    !Number.isInteger(numeroPorta) ||
    numeroPorta < 1 ||
    numeroPorta > 30
  ) {
    throw new Error("Número de porta inválido.");
  }

  if (!produto || !Number.isFinite(preco) || preco <= 0) {
    throw new Error("Produto ou valor inválido.");
  }

  const body = {
    transaction_amount: Number(preco.toFixed(2)),
    description: `VENDIBOX - Porta ${numeroPorta} - ${produto}`,
    payment_method_id: "pix",
    notification_url: `${config.baseUrl}/webhook-pix`,
    external_reference: `PORTA_${numeroPorta}`,
    payer: {
      email: `cliente.porta${numeroPorta}@vendibox.com`
    }
  };

  const response = await payment.create({ body });

  const dadosPix =
    response.point_of_interaction?.transaction_data;

  if (!response.id || !dadosPix?.qr_code) {
    throw new Error("Mercado Pago não retornou os dados do PIX.");
  }

  return {
    idPagamento: response.id,
    porta: numeroPorta,
    produto,
    valor: preco,
    status: response.status,
    qrCode: dadosPix.qr_code,
    qrCodeBase64: dadosPix.qr_code_base64
  };
}

async function consultarPagamento(id) {
  if (!id) {
    throw new Error("ID do pagamento não informado.");
  }

  return await payment.get({
    id: String(id)
  });
}

module.exports = {
  criarPix,
  consultarPagamento
};

