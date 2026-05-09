require("dotenv").config();

const axios = require("axios");
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");

const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const app = express();

app.use(helmet());

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
  })
);

app.use(cors());
app.use(express.json());

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

function autenticar(
  req,
  res,
  next
) {

  const auth =
    req.headers.authorization;

  if (!auth) {

    return res
      .status(401)
      .json({
        error:
          "Token obrigatório"
      });
  }

  const token =
    auth.split(" ")[1];

  try {

    const decoded =
      jwt.verify(
        token,
        process.env.JWT_SECRET
      );

    req.usuario =
      decoded;

    next();

  } catch {

    return res
      .status(401)
      .json({
        error:
          "Token inválido"
      });
  }
}
app.post("/login",  async (req, res) => {

  try {

    const {
      usuario,
      senha
    } = req.body;

    const result =
      await pool.query(
        `
        SELECT *
        FROM "Usuario"

        WHERE usuario = $1
        `,
        [usuario]
      );

    if (!result.rows.length) {

      return res
        .status(401)
        .json({
          error: "Usuário inválido"
        });
    }

    const user =
      result.rows[0];

    const senhaCorreta =
      await bcrypt.compare(
        senha,
        user.senha
      );

    if (!senhaCorreta) {

      return res
        .status(401)
        .json({
          error: "Senha inválida"
        });
    }

    const token =
      jwt.sign(
        {
          id: user.id
        },
        process.env.JWT_SECRET,
        {
          expiresIn: "7d"
        }
      );

    res.json({
      token
    });

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});
/* =========================
   TESTE API
========================= */

app.get("/",autenticar, async (req, res) => {

  try {

    const result = await pool.query(`
      SELECT NOW()
    `);

    res.json(result.rows);

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   CRIAR CLIENTE
========================= */

app.post("/clientes",autenticar, async (req, res) => {

  try {

    const {
      nome,
      endereco,
      telefone,
      cpf,
      rg,
    } = req.body;

    const result = await pool.query(
      `
      INSERT INTO "Cliente"
      (nome, endereco, telefone, cpf, rg)

      VALUES ($1,$2,$3,$4,$5)

      RETURNING *
      `,
      [
        nome,
        endereco,
        telefone,
        cpf,
        rg,
      ]
    );

    res.json(result.rows[0]);

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   LISTAR CLIENTES
========================= */

app.get("/clientes",autenticar, async (req, res) => {

  try {

    const result = await pool.query(`
      SELECT *
      FROM "Cliente"
      ORDER BY id DESC
    `);

    res.json(result.rows);

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   CRIAR FINANCEIRO
========================= */

app.post("/financeiro",autenticar, async (req, res) => {

  try {

    const {
      descricao,
      valor,
      parcelas,
      vencimento,
      clienteId,
    } = req.body;

    const quantidade = Number(parcelas);

    const [ano, mes, dia] =
      vencimento.split("-");

    for (let i = 1; i <= quantidade; i++) {

      const novaData = new Date(
        Number(ano),
        Number(mes) - 1 + (i - 1),
        Number(dia)
      );

      await pool.query(
        `
        INSERT INTO "Financeiro"
        (
          descricao,
          valor,
          "parcelaAtual",
          "totalParcelas",
          vencimento,
          status,
          "clienteId"
        )

        VALUES
        ($1,$2,$3,$4,$5,$6,$7)
        `,
        [
          descricao,
          valor,
          i,
          quantidade,
          novaData,
          "pendente",
          clienteId,
        ]
      );
    }

    res.json({
      message: "Financeiro criado",
    });

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   LISTAR FINANCEIRO
========================= */

app.get(
  "/financeiro/:clienteId",autenticar,
  async (req, res) => {

    try {

      const { clienteId } = req.params;

      const result = await pool.query(
        `
        SELECT *
        FROM "Financeiro"

        WHERE "clienteId" = $1

        ORDER BY vencimento ASC
        `,
        [clienteId]
      );

      res.json(result.rows);

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);
/* =========================
   MARCAR PAGO
========================= */

app.put(
  "/financeiro/pago/:id",autenticar,
  async (req, res) => {

    try {

      const { id } = req.params;

      await pool.query(
        `
        UPDATE "Financeiro"

        SET status = 'pago'

        WHERE id = $1
        `,
        [id]
      );

      res.json({
        message: "Pago",
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);
/* =========================
   CANCELAR
========================= */

app.delete(
  "/financeiro/:id",autenticar,
  async (req, res) => {

    try {

      const { id } = req.params;

      await pool.query(
        `
        DELETE FROM "Financeiro"

        WHERE id = $1
        `,
        [id]
      );

      res.json({
        message: "Cancelado",
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);

/* =========================
   CONTAS A RECEBER
========================= */

app.get("/contas",autenticar, async (req, res) => {

  try {

    const { inicio, fim } = req.query;

    const result = await pool.query(
      `
      SELECT
        f.*,
        c.nome

      FROM "Financeiro" f

      INNER JOIN "Cliente" c
      ON c.id = f."clienteId"

      WHERE DATE(f.vencimento)
      BETWEEN DATE($1) AND DATE($2)

      ORDER BY f.vencimento ASC
      `,
      [inicio, fim]
    );

    res.json(result.rows);

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   CRIAR DESPESA
========================= */

app.post("/despesas",autenticar, async (req, res) => {

  try {

    const {
      descricao,
      valor,
    } = req.body;

    const result = await pool.query(
      `
      INSERT INTO "Despesa"
      (descricao, valor)

      VALUES ($1,$2)

      RETURNING *
      `,
      [descricao, valor]
    );

    res.json(result.rows[0]);

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   LISTAR DESPESAS
========================= */

app.get("/despesas",autenticar, async (req, res) => {

  try {

    const result = await pool.query(`
      SELECT *
      FROM "Despesa"

      ORDER BY id DESC
    `);

    res.json(result.rows);

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

/* =========================
   DASHBOARD
========================= */

app.get("/dashboard", autenticar,async (req, res) => {

  try {

    const hoje = new Date();

    const ano = hoje.getFullYear();

    const mes =
      String(
        hoje.getMonth() + 1
      ).padStart(2,"0");

    const dia =
      String(
        hoje.getDate()
      ).padStart(2,"0");

    const dataHoje =
      `${ano}-${mes}-${dia}`;

    /* VENCEM HOJE */

    const vencemHoje =
      await pool.query(
        `
        SELECT COUNT(*)
        FROM "Financeiro"

        WHERE
          DATE(vencimento) = $1
          AND status = 'pendente'
        `,
        [dataHoje]
      );

    /* ATRASADOS */

    const atrasados =
      await pool.query(
        `
        SELECT COUNT(*)
        FROM "Financeiro"

        WHERE
          DATE(vencimento) < $1
          AND status = 'pendente'
        `,
        [dataHoje]
      );

    /* TOTAL MÊS */

    const totalMes =
      await pool.query(
        `
        SELECT COALESCE(
          SUM(valor),
          0
        ) as total

        FROM "Financeiro"

        WHERE
          EXTRACT(MONTH FROM vencimento) = $1
          AND EXTRACT(YEAR FROM vencimento) = $2
        `,
        [
          hoje.getMonth() + 1,
          hoje.getFullYear(),
        ]
      );

    /* DESPESAS */

    const despesas =
      await pool.query(
        `
        SELECT COALESCE(
          SUM(valor),
          0
        ) as total

        FROM "Despesa"
        `
      );

    res.json({

      vencemHoje:
        vencemHoje.rows[0].count,

      atrasados:
        atrasados.rows[0].count,

      totalMes:
        totalMes.rows[0].total,

      despesas:
        despesas.rows[0].total,
    });

  } catch (error) {

    console.log(error);

    res.status(500).json(error);
  }
});

app.get(
  "/dashboard/vencem-hoje",autenticar,
  async (req, res) => {

    try {

      const hoje = new Date();

      const ano =
        hoje.getFullYear();

      const mes =
        String(
          hoje.getMonth() + 1
        ).padStart(2,"0");

      const dia =
        String(
          hoje.getDate()
        ).padStart(2,"0");

      const dataHoje =
        `${ano}-${mes}-${dia}`;

      const result =
        await pool.query(
          `
          SELECT
            f.*,
            c.nome

          FROM "Financeiro" f

          INNER JOIN "Cliente" c
          ON c.id = f."clienteId"

          WHERE
            DATE(f.vencimento) = $1
            AND f.status = 'pendente'
          `,
          [dataHoje]
        );

      res.json(result.rows);

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);

app.get(
  "/dashboard/atrasados",autenticar,
  async (req, res) => {

    try {

      const hoje = new Date();

      const ano =
        hoje.getFullYear();

      const mes =
        String(
          hoje.getMonth() + 1
        ).padStart(2,"0");

      const dia =
        String(
          hoje.getDate()
        ).padStart(2,"0");

      const dataHoje =
        `${ano}-${mes}-${dia}`;

      const result =
        await pool.query(
          `
          SELECT
            f.*,
            c.nome

          FROM "Financeiro" f

          INNER JOIN "Cliente" c
          ON c.id = f."clienteId"

          WHERE
            DATE(f.vencimento) < $1
            AND f.status = 'pendente'
          `,
          [dataHoje]
        );

      res.json(result.rows);

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);

async function enviarWhats(
  telefone,
  mensagem
) {

  try {

    const numero = telefone
      .replace(/\D/g, "");

    const numeroFinal =
      numero.startsWith("55")
        ? numero
        : `55${numero}`;

    await axios.post(
      "http://localhost:21465/api/crm/send-message",
      {
        phone: numeroFinal,

        message: mensagem
      },
      {
        headers: {
          Authorization:
            "Bearer $2b$10$LOqaObqE392ghU5yuZDoWe.DBvFy2aWVMHQZwBc6IQby4R5A_J3u6"
        },

        timeout: 30000
      }
    );

    return {
      sucesso: true
    };

  } catch (error) {

    console.log(error.message);

    return {
      sucesso: false
    };
  }
}

app.post(
  "/cobrar-atrasados",autenticar,
  async (req, res) => {

    try {

      const result =
        await pool.query(`
          SELECT DISTINCT
            c.id,
            c.nome,
            c.telefone

          FROM "Financeiro" f

          INNER JOIN "Cliente" c
          ON c.id = f."clienteId"

          WHERE
            f.status = 'pendente'
            AND DATE(f.vencimento)
            < CURRENT_DATE
        `);

      const resultados = [];

      for (const cliente of result.rows) {

        try {

          if (!cliente.telefone) {

            resultados.push({
              nome: cliente.nome,
              telefone: "Sem telefone",
              status: "Erro ❌"
            });

            continue;
          }

         const envio =
  await enviarWhats(
    cliente.telefone,
    `Olá ${cliente.nome}, sua mensalidade está atrasada 🚨`
  );

          resultados.push({
            nome: cliente.nome,
            telefone: cliente.telefone,
           status:
  envio.sucesso
    ? "Enviado ✅"
    : "Erro ❌"
          });

        } catch (error) {

          resultados.push({
            nome: cliente.nome,
            telefone: cliente.telefone,
            status: "Erro ❌"
          });
        }
      }

      res.json({
        resultados
      });

    } catch (error) {

      console.log(error);

      res.status(500).send(error);
    }
});

app.post(
  "/lembrar-vencimento",autenticar,
  async (req, res) => {

    try {

      const result =
        await pool.query(`
          SELECT DISTINCT
            c.id,
            c.nome,
            c.telefone

          FROM "Financeiro" f

          INNER JOIN "Cliente" c
          ON c.id = f."clienteId"

          WHERE
            DATE(f.vencimento)
            = CURRENT_DATE
            AND f.status = 'pendente'
        `);

      const resultados = [];

      for (const cliente of result.rows) {

        try {

          if (!cliente.telefone) {

            resultados.push({
              nome: cliente.nome,
              telefone: "Sem telefone",
              status: "Erro ❌"
            });

            continue;
          }

          await enviarWhats(
            cliente.telefone,
            `Olá ${cliente.nome}, sua mensalidade vence hoje 📅`
          );

          resultados.push({
            nome: cliente.nome,
            telefone: cliente.telefone,
            status: "Enviado ✅"
          });

        } catch (error) {

          resultados.push({
            nome: cliente.nome,
            telefone: cliente.telefone,
            status: "Erro ❌"
          });
        }
      }

      res.json({
        resultados
      });

    } catch (error) {

      console.log(error);

      res.status(500).send(error);
    }
});

app.get(
  "/whatsapp/qrcode",autenticar,
  async (req, res) => {

    try {

      const response =
        await axios.get(
          "http://localhost:21465/api/crm/qrcode-session",
          {
            headers: {
              Authorization:
                "Bearer $2b$10$LOqaObqE392ghU5yuZDoWe.DBvFy2aWVMHQZwBc6IQby4R5A_J3u6"
            },
            responseType: "arraybuffer"
          }
        );

      const tipo =
        response.headers["content-type"];

      if (
        tipo.includes("image")
      ) {

        const base64 =
          Buffer.from(
            response.data
          ).toString("base64");

        return res.json({
          conectado: false,
          qr:
            `data:image/png;base64,${base64}`
        });
      }

      const texto =
        response.data.toString();

      if (
        texto.includes("CONNECTED")
      ) {

        return res.json({
          conectado: true
        });
      }

      res.json({
        conectado: false
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
});

app.post(
  "/whatsapp/logout",autenticar,
  async (req, res) => {

    try {

      await axios.post(
        "http://localhost:21465/api/crm/close-session",
        {},
        {
          headers: {
            Authorization:
              "Bearer $2b$10$LOqaObqE392ghU5yuZDoWe.DBvFy2aWVMHQZwBc6IQby4R5A_J3u6"
          }
        }
      );

      res.json({
        message:
          "WhatsApp desconectado"
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
});

app.post(
  "/whatsapp/start",autenticar,
  async (req, res) => {

    try {

      await axios.post(
        "http://localhost:21465/api/crm/start-session",
        {
          waitQrCode: true
        },
        {
          headers: {
            Authorization:
              "Bearer $2b$10$LOqaObqE392ghU5yuZDoWe.DBvFy2aWVMHQZwBc6IQby4R5A_J3u6"
          }
        }
      );

      res.json({
        message:
          "Sessão iniciada"
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
});

let iniciando = false;

async function iniciarWhats() {

  if (iniciando) return;

  iniciando = true;

  try {

    await axios.post(
      "http://localhost:21465/api/crm/start-session",
      {
        waitQrCode: false
      },
      {
        headers: {
          Authorization:
            "Bearer $2b$10$LOqaObqE392ghU5yuZDoWe.DBvFy2aWVMHQZwBc6IQby4R5A_J3u6"
        }
      }
    );

    console.log(
      "WhatsApp iniciado 🚀"
    );

  } catch (error) {

    console.log(
      "WPP ainda iniciando..."
    );

  } finally {

    iniciando = false;
  }
}

setTimeout(() => {
  iniciarWhats();
}, 10000);



/* =========================
   EXCLUIR DESPESA
========================= */

app.delete(
  "/despesas/:id",autenticar,
  async (req, res) => {

    try {

      const { id } = req.params;

      await pool.query(
        `
        DELETE FROM "Despesa"

        WHERE id = $1
        `,
        [id]
      );

      res.json({
        message:
          "Despesa removida"
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);


/* =========================
   EXCLUIR CLIENTE
========================= */

app.delete(
  "/clientes/:id",autenticar,
  async (req, res) => {

    try {

      const { id } = req.params;

      /* APAGA FINANCEIRO */

      await pool.query(
        `
        DELETE FROM "Financeiro"

        WHERE "clienteId" = $1
        `,
        [id]
      );

      /* APAGA CLIENTE */

      await pool.query(
        `
        DELETE FROM "Cliente"

        WHERE id = $1
        `,
        [id]
      );

      res.json({
        message:
          "Cliente removido"
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);

/* =========================
   FECHAR PERÍODO
========================= */

app.post(
  "/fechar-periodo",autenticar,
  async (req, res) => {

    try {

      /* RECEBIDO */

      const recebido =
        await pool.query(
          `
          SELECT COALESCE(
            SUM(valor),
            0
          ) as total

          FROM "Financeiro"

          WHERE status = 'pago'
          `
        );

      /* DESPESAS */

      const despesas =
        await pool.query(
          `
          SELECT COALESCE(
            SUM(valor),
            0
          ) as total

          FROM "Despesa"
          `
        );

      const totalRecebido =
        Number(
          recebido.rows[0].total
        );

      const totalDespesas =
        Number(
          despesas.rows[0].total
        );

      const lucro =
        totalRecebido -
        totalDespesas;

      /* SALVA HISTÓRICO */

      await pool.query(
        `
        INSERT INTO "Fechamento"
        (
          recebido,
          despesas,
          lucro
        )

        VALUES ($1,$2,$3)
        `,
        [
          totalRecebido,
          totalDespesas,
          lucro
        ]
      );

      /* LIMPA PAGOS */

      await pool.query(
        `
        DELETE FROM "Financeiro"

        WHERE status = 'pago'
        `
      );

      /* LIMPA DESPESAS */

      await pool.query(
        `
        DELETE FROM "Despesa"
        `
      );

      res.json({
        recebido:
          totalRecebido,

        despesas:
          totalDespesas,

        lucro
      });

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);

/* =========================
   HISTÓRICO FECHAMENTO
========================= */

app.get(
  "/historico-fechamentos",autenticar,
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT *

          FROM "Fechamento"

          ORDER BY id DESC
          `
        );

      res.json(result.rows);

    } catch (error) {

      console.log(error);

      res.status(500).json(error);
    }
  }
);

app.listen(3000, () => {
  console.log("Servidor rodando na porta 3000");
});