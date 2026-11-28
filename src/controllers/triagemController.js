import { sequelize } from "../db.js";
import { Especialidade } from "../models/Especialidade.js";
import { Paciente } from "../models/Paciente.js";
import { Triagem } from "../models/Triagem.js";
import { TriagemEspecialidade } from "../models/TriagemEspecialidade.js";
import { TriagemMensagem } from "../models/TriagemMensagem.js";
import {
  AVISO_MEDICO_PADRAO,
  analisarConversaTriagem,
  gerarMensagemBoasVindas,
  verificarStatusIA,
} from "../services/triagemIAService.js";

const MENSAGEM_ALERTA_EMERGENCIA =
  "Sinais de emergência foram identificados e a pré-triagem foi encerrada. Procure atendimento em uma UPA ou pronto-socorro imediatamente. Se necessário, ligue para o SAMU pelo 192. Não aguarde uma resposta por este chat.";

const formatarEspecialidades = (especialidades = []) =>
  especialidades
    .map((esp) => ({
      id_especialidade: Number(esp.id_especialidade),
      nome: esp.nome,
      descricao: esp.descricao,
      motivo: esp.TriagemEspecialidade?.motivo || null,
      prioridade: esp.TriagemEspecialidade?.prioridade || 1,
    }))
    .sort((a, b) => a.prioridade - b.prioridade);

const formatarTriagemResposta = (triagem, extras = {}) => {
  const mensagens = (triagem.TriagemMensagems || []).map((m) => ({
    id_mensagem: Number(m.id_mensagem),
    remetente: m.remetente,
    conteudo: m.conteudo,
    createdAt: m.createdAt,
  }));

  const especialidadesSugeridas =
    extras.especialidades_sugeridas ||
    formatarEspecialidades(triagem.Especialidades || []);

  const dadosColetados = {
    sintomas: triagem.sintomas || null,
    duracao: triagem.duracao || null,
    intensidade: triagem.intensidade || null,
  };

  const camposFaltantes = [];
  if (!dadosColetados.sintomas) camposFaltantes.push("sintomas");
  if (!dadosColetados.duracao) camposFaltantes.push("duracao");
  if (!dadosColetados.intensidade) camposFaltantes.push("intensidade");

  const concluida = triagem.status === "concluida";

  return {
    id_triagem: Number(triagem.id_triagem),
    id_paciente: Number(triagem.id_paciente),
    status: triagem.status,
    triagem_concluida: concluida,
    alerta_emergencia: Boolean(triagem.alerta_emergencia),
    dados_coletados: dadosColetados,
    campos_faltantes: extras.campos_faltantes ?? camposFaltantes,
    especialidades_sugeridas: especialidadesSugeridas,
    resumo_ia: triagem.resumo_ia || null,
    aviso_medico: concluida
      ? triagem.orientacao_inicial || AVISO_MEDICO_PADRAO
      : null,
    resposta:
      extras.resposta ??
      (mensagens.length > 0 ? mensagens[mensagens.length - 1].conteudo : null),
    mensagens,
    createdAt: triagem.createdAt,
    updatedAt: triagem.updatedAt,
    ...(extras.origem_analise ? { origem_analise: extras.origem_analise } : {}),
  };
};

const carregarTriagemCompleta = async (idTriagem) =>
  Triagem.findByPk(idTriagem, {
    include: [
      {
        model: TriagemMensagem,
      },
      {
        model: Especialidade,
        through: { attributes: ["motivo", "prioridade"] },
      },
    ],
    order: [[TriagemMensagem, "createdAt", "ASC"], [TriagemMensagem, "id_mensagem", "ASC"]],
  });

const executarTurnoTriagem = async ({ triagem, historico, textoMensagem }) => {
  const especialidadesAtivas = await Especialidade.findAll({
    where: { status: true },
    order: [["nome", "ASC"]],
  });

  const analise = await analisarConversaTriagem({
    estadoAtual: {
      sintomas: triagem.sintomas,
      duracao: triagem.duracao,
      intensidade: triagem.intensidade,
    },
    historicoMensagens: historico,
    novaMensagem: textoMensagem,
    especialidadesAtivas,
  });
  const mensagemChatbot = analise.alerta_emergencia
    ? MENSAGEM_ALERTA_EMERGENCIA
    : analise.mensagem_chatbot;

  await sequelize.transaction(async (transaction) => {
    await TriagemMensagem.create(
      {
        id_triagem: triagem.id_triagem,
        remetente: "paciente",
        conteudo: textoMensagem,
      },
      { transaction },
    );

    await TriagemMensagem.create(
      {
        id_triagem: triagem.id_triagem,
        remetente: "assistente",
        conteudo: mensagemChatbot,
      },
      { transaction },
    );

    const atualizacao = {
      sintomas: analise.dados_coletados.sintomas,
      duracao: analise.dados_coletados.duracao,
      intensidade: analise.dados_coletados.intensidade,
      alerta_emergencia: analise.alerta_emergencia,
    };

    if (analise.triagem_concluida || analise.alerta_emergencia) {
      atualizacao.status = "concluida";
    }

    if (analise.triagem_concluida) {
      atualizacao.resumo_ia = analise.resumo_ia;
      atualizacao.orientacao_inicial =
        analise.aviso_medico || AVISO_MEDICO_PADRAO;

      await TriagemEspecialidade.destroy({
        where: { id_triagem: triagem.id_triagem },
        transaction,
      });

      if (analise.especialidades_sugeridas.length > 0) {
        await TriagemEspecialidade.bulkCreate(
          analise.especialidades_sugeridas.map((esp, idx) => ({
            id_triagem: triagem.id_triagem,
            id_especialidade: esp.id_especialidade,
            motivo: esp.motivo,
            prioridade: idx + 1,
          })),
          { transaction },
        );
      }
    }

    await triagem.update(atualizacao, { transaction });
  });

  const triagemAtualizada = await carregarTriagemCompleta(triagem.id_triagem);

  return formatarTriagemResposta(triagemAtualizada, {
    campos_faltantes: analise.campos_faltantes,
    especialidades_sugeridas: analise.especialidades_sugeridas,
    resposta: mensagemChatbot,
    origem_analise: analise.origem_analise,
  });
};

export const iniciarTriagem = async (req, res) => {
  try {
    const idPaciente =
      req.usuario.perfil === "admin" && req.body?.id_paciente
        ? req.body.id_paciente
        : req.usuario.id_paciente;

    if (!idPaciente) {
      return res.status(400).json({
        erro: "Paciente não identificado no token ou corpo da requisição.",
      });
    }

    const paciente = await Paciente.findByPk(idPaciente);
    if (!paciente) {
      return res.status(404).json({ erro: "Paciente não encontrado." });
    }

    const boasVindas = gerarMensagemBoasVindas();

    const triagem = await sequelize.transaction(async (transaction) => {
      const nova = await Triagem.create(
        {
          id_paciente: idPaciente,
          status: "em_andamento",
        },
        { transaction },
      );

      await TriagemMensagem.create(
        {
          id_triagem: nova.id_triagem,
          remetente: "assistente",
          conteudo: boasVindas,
        },
        { transaction },
      );

      return nova;
    });

    const mensagemInicial = String(
      req.body?.mensagem_inicial || req.body?.mensagem || "",
    ).trim();

    if (mensagemInicial) {
      const resultado = await executarTurnoTriagem({
        triagem,
        historico: [{ remetente: "assistente", conteudo: boasVindas }],
        textoMensagem: mensagemInicial,
      });
      return res.status(201).json(resultado);
    }

    const triagemCompleta = await carregarTriagemCompleta(triagem.id_triagem);
    return res.status(201).json(formatarTriagemResposta(triagemCompleta));
  } catch (error) {
    console.error("Erro ao iniciar pré-triagem:", error);
    return res
      .status(500)
      .json({ erro: "Erro interno ao iniciar a pré-triagem." });
  }
};

export const cancelarTriagem = async (req, res) => {
  try {
    const { id_triagem } = req.params;
    if (!/^\d+$/.test(String(id_triagem))) {
      return res
        .status(400)
        .json({ erro: "Informe um id_triagem numérico válido." });
    }

    const triagem = await Triagem.findByPk(id_triagem);
    if (!triagem) {
      return res.status(404).json({ erro: "Pré-triagem não encontrada." });
    }

    if (
      req.usuario.perfil !== "admin" &&
      String(triagem.id_paciente) !== String(req.usuario.id_paciente)
    ) {
      return res.status(403).json({
        erro: "Acesso negado. Você só pode cancelar suas próprias pré-triagens.",
      });
    }

    if (triagem.status === "em_andamento") {
      await triagem.update({ status: "cancelada" });
    } else if (triagem.status !== "cancelada") {
      return res.status(400).json({
        erro: `Esta pré-triagem já está com status '${triagem.status}' e não pode ser cancelada.`,
      });
    }

    const triagemCancelada = await carregarTriagemCompleta(id_triagem);
    return res.status(200).json(formatarTriagemResposta(triagemCancelada));
  } catch (error) {
    console.error("Erro ao cancelar pré-triagem:", error);
    return res
      .status(500)
      .json({ erro: "Erro interno ao cancelar a pré-triagem." });
  }
};

export const enviarMensagemTriagem = async (req, res) => {
  try {
    const { id_triagem } = req.params;
    if (!/^\d+$/.test(String(id_triagem))) {
      return res
        .status(400)
        .json({ erro: "Informe um id_triagem numérico válido." });
    }

    const mensagem = String(req.body?.mensagem || "").trim();
    if (!mensagem) {
      return res
        .status(400)
        .json({ erro: "O campo 'mensagem' é obrigatório." });
    }

    const triagem = await carregarTriagemCompleta(id_triagem);
    if (!triagem) {
      return res.status(404).json({ erro: "Pré-triagem não encontrada." });
    }

    if (
      req.usuario.perfil !== "admin" &&
      String(triagem.id_paciente) !== String(req.usuario.id_paciente)
    ) {
      return res.status(403).json({
        erro: "Acesso negado. Você só pode interagir com suas próprias pré-triagens.",
      });
    }

    if (triagem.alerta_emergencia) {
      return res.status(400).json({
        erro: "Esta pré-triagem foi encerrada devido a um alerta de emergência.",
      });
    }

    if (triagem.status !== "em_andamento") {
      return res.status(400).json({
        erro: `Esta pré-triagem já está com status '${triagem.status}' e não aceita novas mensagens.`,
      });
    }

    const resultado = await executarTurnoTriagem({
      triagem,
      historico: triagem.TriagemMensagems || [],
      textoMensagem: mensagem,
    });

    return res.status(200).json(resultado);
  } catch (error) {
    console.error("Erro ao processar mensagem da pré-triagem:", error);
    return res
      .status(500)
      .json({ erro: "Erro interno ao processar a mensagem da pré-triagem." });
  }
};

export const listarTriagens = async (req, res) => {
  try {
    const where = {};
    if (req.usuario.perfil !== "admin") {
      where.id_paciente = req.usuario.id_paciente;
    } else if (req.query?.id_paciente) {
      where.id_paciente = req.query.id_paciente;
    }

    const triagens = await Triagem.findAll({
      where,
      include: [
        {
          model: Especialidade,
          through: { attributes: ["motivo", "prioridade"] },
        },
      ],
      order: [["createdAt", "DESC"]],
    });

    return res
      .status(200)
      .json(triagens.map((t) => formatarTriagemResposta(t)));
  } catch (error) {
    console.error("Erro ao listar pré-triagens:", error);
    return res
      .status(500)
      .json({ erro: "Erro interno ao consultar o histórico de pré-triagens." });
  }
};

export const consultarTriagemPorId = async (req, res) => {
  try {
    const { id_triagem } = req.params;
    if (!/^\d+$/.test(String(id_triagem))) {
      return res
        .status(400)
        .json({ erro: "Informe um id_triagem numérico válido." });
    }

    const triagem = await carregarTriagemCompleta(id_triagem);
    if (!triagem) {
      return res.status(404).json({ erro: "Pré-triagem não encontrada." });
    }

    if (
      req.usuario.perfil !== "admin" &&
      String(triagem.id_paciente) !== String(req.usuario.id_paciente)
    ) {
      return res.status(403).json({
        erro: "Acesso negado. Você só pode consultar suas próprias pré-triagens.",
      });
    }

    return res.status(200).json(formatarTriagemResposta(triagem));
  } catch (error) {
    console.error("Erro ao consultar pré-triagem:", error);
    return res
      .status(500)
      .json({ erro: "Erro interno ao consultar a pré-triagem." });
  }
};

export const consultarTriagensPorPaciente = async (req, res) => {
  try {
    const { id_paciente } = req.params;
    if (!/^\d+$/.test(String(id_paciente))) {
      return res
        .status(400)
        .json({ erro: "Informe um id_paciente numérico válido." });
    }

    if (
      req.usuario.perfil !== "admin" &&
      String(req.usuario.id_paciente) !== String(id_paciente)
    ) {
      return res.status(403).json({
        erro: "Acesso negado. Você só pode consultar suas próprias pré-triagens.",
      });
    }

    const triagens = await Triagem.findAll({
      where: { id_paciente },
      include: [
        {
          model: Especialidade,
          through: { attributes: ["motivo", "prioridade"] },
        },
      ],
      order: [["createdAt", "DESC"]],
    });

    return res
      .status(200)
      .json(triagens.map((t) => formatarTriagemResposta(t)));
  } catch (error) {
    console.error("Erro ao consultar pré-triagens do paciente:", error);
    return res
      .status(500)
      .json({ erro: "Erro interno ao consultar pré-triagens do paciente." });
  }
};

export const statusIAServico = async (req, res) => {
  const status = await verificarStatusIA();
  return res.status(status.online ? 200 : 503).json(status);
};
