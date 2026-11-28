
const express = require("express");
const cors = require("cors");
const QRCode = require("qrcode");
const crypto = require("crypto");

const config = require("./config");
const portas = require("./portas");
const produtos = require("./produtos");

const { criarPix } = require("./mercadopago");

const {
  consultarESP32,
  confirmarESP32
} = require("./esp32");

const { processarWebhook } = require("./webhook");

const {
  pool,
  iniciarBanco
} = require("./db");

const app = express();

// ========================================
// CONFIGURAÇÕES DO SERVIDOR
// ========================================

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

// ========================================
// PÁGINA INICIAL
// ========================================

app.get("/", (req, res) => {
  res.send("Servidor VENDIBOX SMART PIX 3.0 funcionando!");
});

// ========================================
// PAINEL ADMINISTRATIVO
// ========================================

app.get("/admin", (req, res) => {
  res.sendFile(__dirname + "/public/admin.html");
});

// ========================================
// LISTAGEM DAS PORTAS E PRODUTOS
// ========================================

app.get("/portas", (req, res) => {
  Object.keys(produtos).forEach((id) => {
    if (portas[id]) {
      portas[id].produto.nome = produtos[id].nome;
      portas[id].produto.preco = produtos[id].valor;
    }
  });

  res.json(portas);
});

// ========================================
// CRIAR PAGAMENTO PIX
// ========================================

app.get("/pagar/:porta", async (req, res) => {
  try {
    const porta = String(req.params.porta);
    const produto = produtos[porta];

    if (!produto) {
      return res.status(404).send("Porta não cadastrada.");
    }

    const pix = await criarPix({
      porta,
      produto: produto.nome,
      valor: Number(produto.valor)
    });

    res.send(`
      <!DOCTYPE html>
      <html lang="pt-BR">

      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">

        <title>VENDIBOX - Porta ${porta}</title>

        <style>
          body {
            background: #050b14;
            color: white;
            font-family: Arial, sans-serif;
            text-align: center;
            padding: 30px 15px;
          }

          .box {
            max-width: 420px;
            margin: auto;
            border: 1px solid #00d9ff;
            border-radius: 16px;
            padding: 25px;
            box-shadow: 0 0 20px #00d9ff55;
          }

          h1 {
            color: #00d9ff;
          }

          img {
            width: 260px;
            max-width: 90%;
            background: white;
            padding: 10px;
            border-radius: 12px;
          }

          textarea {
            box-sizing: border-box;
            width: 100%;
            height: 120px;
            margin-top: 15px;
            border-radius: 10px;
            padding: 10px;
          }
        </style>
      </head>

      <body>
        <div class="box">

          <h1>VENDIBOX SMART PIX</h1>

          <h2>Porta ${porta}</h2>

          <h3>${produto.nome}</h3>

          <h2>R$ ${Number(produto.valor).toFixed(2)}</h2>

          <p>Escaneie o QR Code PIX abaixo:</p>

          <img
            src="data:image/png;base64,${pix.qrCodeBase64}"
            alt="QR Code PIX"
          />

          <p>Ou copie o código PIX:</p>

          <textarea readonly>${pix.qrCode}</textarea>

          <p>
            Após a confirmação do pagamento,
            a porta será liberada automaticamente.
          </p>

        </div>
      </body>
      </html>
    `);

  } catch (erro) {
    console.error("Erro ao gerar PIX:", erro.message);

    res.status(500).send(
      "Erro ao gerar PIX. Tente novamente."
    );
  }
});

// ========================================
// WEBHOOK OFICIAL DO MERCADO PAGO
// ========================================

app.post("/webhook-pix", processarWebhook);

// ========================================
// CONSULTA DE COMANDOS PELO ESP32
// IMPORTANTE: ESTA ERA A ROTA QUE FALTAVA
// ========================================

app.get("/esp32", consultarESP32);

// ========================================
// CONFIRMAÇÃO ACK DO ESP32
// ========================================

app.post("/esp32/ack", confirmarESP32);

// ========================================
// LIBERAÇÃO MANUAL PROTEGIDA POR TOKEN
// ========================================

app.get("/liberar/:porta", async (req, res) => {
  try {
    const token = req.query.token;
    const porta = Number(req.params.porta);

    if (!config.esp32Token || token !== config.esp32Token) {
      return res.status(403).send("Token inválido.");
    }

    if (
      !Number.isInteger(porta) ||
      porta < 1 ||
      porta > 30 ||
      !produtos[porta]
    ) {
      return res.status(404).send("Porta inexistente.");
    }

    const identificador =
      `MANUAL-${crypto.randomUUID()}`;

    await pool.query(
      `INSERT INTO comandos_abertura
       (porta, pagamento_id)
       VALUES ($1, $2)`,
      [porta, identificador]
    );

    console.log(
      `Liberação manual registrada para a porta ${porta}.`
    );

    return res.json({
      sucesso: true,
      mensagem: `Comando de abertura registrado para a porta ${porta}.`,
      porta
    });

  } catch (erro) {
    console.error(
      "Erro na liberação manual:",
      erro.message
    );

    return res.status(500).json({
      sucesso: false,
      erro: "Não foi possível registrar a liberação."
    });
  }
});

// ========================================
// QR CODES DAS 30 PORTAS
// ========================================

app.get("/qrcodes", async (req, res) => {
  try {
    let html = `
      <!DOCTYPE html>
      <html lang="pt-BR">

      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">

        <title>QR Codes VENDIBOX</title>

        <style>
          body {
            background: #08131f;
            color: white;
            font-family: Arial, sans-serif;
            padding: 20px;
          }

          h1 {
            text-align: center;
            color: #00d9ff;
          }

          .grid {
            display: grid;
            grid-template-columns:
              repeat(auto-fill, minmax(250px, 1fr));
            gap: 20px;
          }

          .card {
            background: #0f1c2d;
            border: 1px solid #00d9ff;
            border-radius: 15px;
            padding: 20px;
            text-align: center;
            overflow-wrap: anywhere;
          }

          img {
            width: 180px;
            max-width: 90%;
            background: white;
            padding: 10px;
            border-radius: 10px;
          }

          a {
            color: #00d9ff;
          }
        </style>
      </head>

      <body>

        <h1>VENDIBOX SMART PIX</h1>

        <div class="grid">
    `;

    for (const porta of Object.keys(produtos)) {
      const produto = produtos[porta];

      const url =
        `${config.baseUrl}/pagar/${porta}`;

      const qr = await QRCode.toDataURL(url);

      html += `
        <div class="card">

          <h2>Porta ${porta}</h2>

          <h3>${produto.nome}</h3>

          <h2>
            R$ ${Number(produto.valor).toFixed(2)}
          </h2>

          <img
            src="${qr}"
            alt="QR Code da porta ${porta}"
          >

          <br><br>

          <a href="${url}">${url}</a>

        </div>
      `;
    }

    html += `
        </div>
      </body>
      </html>
    `;

    return res.send(html);

  } catch (erro) {
    console.error(
      "Erro ao gerar QR Codes:",
      erro.message
    );

    return res.status(500).send(
      "Erro ao gerar os QR Codes."
    );
  }
});

// ========================================
// INICIALIZAÇÃO DO SERVIDOR
// ========================================

async function iniciarServidor() {
  try {
    await iniciarBanco();

    app.listen(config.port, () => {
      console.log("==================================");
      console.log("VENDIBOX SMART PIX 3.0 INICIADO");
      console.log("PostgreSQL conectado");
      console.log("Rotas ESP32 e ACK habilitadas");
      console.log(`Porta HTTP: ${config.port}`);
      console.log("==================================");
    });

  } catch (erro) {
    console.error(
      "Falha ao iniciar VENDIBOX:",
      erro.message
    );

    process.exit(1);
  }
}

iniciarServidor();

