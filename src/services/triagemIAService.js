import { GoogleGenAI, Type } from "@google/genai";

export const AVISO_MEDICO_PADRAO =
  "Importante: esta sugestão é apenas uma orientação inicial de pré-triagem e não substitui uma avaliação médica presencial ou profissional.";

const MODELO_PADRAO = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const TIMEOUT_GEMINI_MS = 20000;

const criarClienteGemini = () => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: TIMEOUT_GEMINI_MS },
  });
};

export const gerarMensagemBoasVindas = () =>
  "Olá! Sou o assistente de pré-triagem do ProntoVital. Pode me contar com suas próprias palavras o que você está sentindo hoje?";

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    dados_coletados: {
      type: Type.OBJECT,
      properties: {
        sintomas: { type: Type.STRING, nullable: true },
        duracao: { type: Type.STRING, nullable: true },
        intensidade: { type: Type.STRING, nullable: true },
      },
      required: ["sintomas", "duracao", "intensidade"],
    },
    campos_faltantes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    triagem_concluida: { type: Type.BOOLEAN },
    alerta_emergencia: { type: Type.BOOLEAN },
    mensagem_chatbot: { type: Type.STRING },
    especialidades_sugeridas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id_especialidade: { type: Type.INTEGER },
          nome: { type: Type.STRING },
          motivo: { type: Type.STRING },
        },
        required: ["id_especialidade", "nome", "motivo"],
      },
    },
    resumo_ia: { type: Type.STRING, nullable: true },
    aviso_medico: { type: Type.STRING, nullable: true },
  },
  required: [
    "dados_coletados",
    "campos_faltantes",
    "triagem_concluida",
    "alerta_emergencia",
    "mensagem_chatbot",
    "especialidades_sugeridas",
    "resumo_ia",
    "aviso_medico",
  ],
};

const normalizarTexto = (valor) =>
  String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const limparCampoTexto = (valor) => {
  if (valor === null || valor === undefined) return null;
  const texto = String(valor).trim();
  if (!texto || texto.toLowerCase() === "null") return null;
  return texto;
};

const validarEspecialidades = (sugestoes, especialidadesAtivas) => {
  const porId = new Map(
    especialidadesAtivas.map((e) => [Number(e.id_especialidade), e]),
  );
  const porNome = new Map(
    especialidadesAtivas.map((e) => [normalizarTexto(e.nome), e]),
  );

  const validadas = [];
  const idsVistos = new Set();

  for (const item of sugestoes || []) {
    const encontrada =
      porId.get(Number(item?.id_especialidade)) ||
      porNome.get(normalizarTexto(item?.nome));

    if (encontrada && !idsVistos.has(Number(encontrada.id_especialidade))) {
      idsVistos.add(Number(encontrada.id_especialidade));
      validadas.push({
        id_especialidade: Number(encontrada.id_especialidade),
        nome: encontrada.nome,
        motivo:
          limparCampoTexto(item?.motivo) ||
          "Especialidade compatível com os sintomas relatados.",
      });
    }
  }

  if (validadas.length === 0) {
    const clinicaGeral =
      porNome.get("clinica geral") || especialidadesAtivas[0];
    if (clinicaGeral) {
      validadas.push({
        id_especialidade: Number(clinicaGeral.id_especialidade),
        nome: clinicaGeral.nome,
        motivo:
          "Avaliação clínica inicial indicada para investigação ampla dos sintomas.",
      });
    }
  }

  return validadas;
};

const garantirAvisoNaMensagem = (mensagem) => {
  const base = String(mensagem || "").trim();
  const norm = normalizarTexto(base);
  if (
    norm.includes("nao substitui") ||
    norm.includes("orientacao inicial")
  ) {
    return base;
  }
  return `${base}\n\n${AVISO_MEDICO_PADRAO}`;
};

const construirPromptSistema = (especialidadesAtivas) => {
  const listaEspecialidades = especialidadesAtivas
    .map(
      (e) =>
        `- id_especialidade: ${e.id_especialidade} | nome: "${e.nome}" | descricao: "${e.descricao || ""}"`,
    )
    .join("\n");

  return `Você é o assistente virtual de pré-triagem médica da plataforma ProntoVital.
Sua função é conversar de forma empática, clara e objetiva em português do Brasil com um paciente, entendendo o que ele está sentindo com suas próprias palavras.

OBJETIVO DA COLETA (3 informações essenciais):
1. sintomas: quais são os sintomas descritos pelo paciente.
2. duracao: há quanto tempo os sintomas começaram.
3. intensidade: qual é a intensidade do desconforto/dor (ex.: leve, moderada, forte, ou nota de 1 a 10).

REGRAS OBRIGATÓRIAS:
- NUNCA repita perguntas sobre informações que já foram fornecidas anteriormente ou na mensagem atual.
- Se o paciente já informar dois ou três itens na mesma frase (ex.: "estou com dor forte na cabeça desde ontem"), extraia todos eles de imediato em dados_coletados e pergunte APENAS o que ainda estiver faltando.
- Se todos os 3 campos (sintomas, duracao, intensidade) estiverem preenchidos, defina triagem_concluida = true imediatamente, sem fazer perguntas extras.
- Se ainda faltar algum campo, defina triagem_concluida = false, liste em campos_faltantes apenas o que falta e faça uma pergunta natural cobrindo somente os itens faltantes.
- Ao concluir (triagem_concluida = true):
  - Sugira 1 ou mais especialidades em especialidades_sugeridas escolhendo EXCLUSIVAMENTE entre as especialidades ativas da plataforma listadas abaixo (use exatamente o id_especialidade e nome correspondentes).
  - Escreva em mensagem_chatbot a orientação explicando a(s) especialidade(s) recomendada(s) e deixe explícito que essa sugestão é uma orientação inicial e NÃO substitui uma avaliação médica.
  - Preencha resumo_ia com uma síntese clínica objetiva para o histórico do paciente.
  - Preencha aviso_medico reforçando que é uma orientação inicial que não substitui avaliação médica.
- Se identificar sinais de gravidade/emergência (ex.: dor intensa no peito, falta de ar severa, desmaio, perda súbita de força ou fala), defina alerta_emergencia = true e oriente buscar atendimento de emergência (UPA/Pronto-Socorro ou SAMU 192) imediatamente.
- Não faça diagnósticos definitivos nem prescreva medicamentos.

ESPECIALIDADES DISPONÍVEIS NA PLATAFORMA:
${listaEspecialidades}`;
};

const extrairFallbackLocal = ({
  estadoAtual,
  novaMensagem,
  especialidadesAtivas,
}) => {
  const texto = String(novaMensagem || "").trim();
  const norm = normalizarTexto(texto);

  let sintomas = limparCampoTexto(estadoAtual?.sintomas);
  let duracao = limparCampoTexto(estadoAtual?.duracao);
  let intensidade = limparCampoTexto(estadoAtual?.intensidade);

  // Extrai duração se mencionada (antes de extrair nota numérica para evitar "3 dias" virar nota 3)
  const matchDuracao = texto.match(
    /(?:há|ha|desde|faz)\s+\d+\s*(?:hora|horas|dia|dias|semana|semanas|m[eê]s|meses|ano|anos)|\b\d+\s*(?:hora|horas|dia|dias|semana|semanas|m[eê]s|meses|ano|anos)\b|(?:há|ha|desde|faz)\s+(?:ontem|anteontem|hoje|semana passada|m[eê]s passado|pouco tempo|alguns dias)|(?:hoje|ontem|anteontem|esta semana|essa semana|este m[eê]s|esse m[eê]s)/i,
  );
  if (!duracao && matchDuracao) {
    duracao = matchDuracao[0].trim();
  }

  const textoSemDuracao = matchDuracao
    ? texto.replace(matchDuracao[0], " ")
    : texto;
  const normSemDuracao = normalizarTexto(textoSemDuracao);

  // Extrai intensidade se mencionada
  const matchNota = textoSemDuracao.match(/\b(10|[1-9])\s*(?:de\s*10|\/\s*10)?\b/);
  const matchAdjetivo = normSemDuracao.match(
    /\b(leve|fraca|fraco|moderada|moderado|media|medio|forte|intensa|intenso|insuportavel|muita|muito)\b/,
  );
  if (!intensidade && (matchNota || matchAdjetivo)) {
    intensidade = matchNota ? `${matchNota[1]}/10` : matchAdjetivo[0];
  }

  if (!sintomas && texto.length > 0) {
    sintomas = texto;
  } else if (
    sintomas &&
    !matchDuracao &&
    !matchNota &&
    !matchAdjetivo &&
    duracao &&
    intensidade &&
    texto.length > 3
  ) {
    sintomas = `${sintomas}; ${texto}`;
  }

  const camposFaltantes = [];
  if (!sintomas) camposFaltantes.push("sintomas");
  if (!duracao) camposFaltantes.push("duracao");
  if (!intensidade) camposFaltantes.push("intensidade");

  const concluida = camposFaltantes.length === 0;
  const textoCombinado = normalizarTexto(`${sintomas || ""} ${texto}`);

  const alertaEmergencia =
    textoCombinado.includes("dor no peito") ||
    textoCombinado.includes("falta de ar") ||
    textoCombinado.includes("desmaio");

  if (!concluida) {
    const perguntas = [];
    if (camposFaltantes.includes("sintomas")) {
      perguntas.push("quais sintomas você está sentindo");
    }
    if (camposFaltantes.includes("duracao")) {
      perguntas.push("há quanto tempo começaram");
    }
    if (camposFaltantes.includes("intensidade")) {
      perguntas.push("qual é a intensidade (por exemplo, de 1 a 10 ou leve/moderada/forte)");
    }

    return {
      dados_coletados: { sintomas, duracao, intensidade },
      campos_faltantes: camposFaltantes,
      triagem_concluida: false,
      alerta_emergencia: alertaEmergencia,
      mensagem_chatbot: `Entendi. Para completar sua pré-triagem, pode me informar ${perguntas.join(" e ")}?`,
      especialidades_sugeridas: [],
      resumo_ia: null,
      aviso_medico: null,
      origem_analise: "fallback",
    };
  }

  const regrasEspecialidade = [
    { palavras: ["coracao", "peito", "palpitacao", "pressao"], nome: "Cardiologia" },
    { palavras: ["cabeca", "enxaqueca", "tontura", "dormencia", "convulsao"], nome: "Neurologia" },
    { palavras: ["osso", "joelho", "coluna", "costas", "ombro", "tornozelo", "musculo"], nome: "Ortopedia e Traumatologia" },
    { palavras: ["pele", "mancha", "coceira", "alergia", "acne", "cabelo"], nome: "Dermatologia" },
    { palavras: ["olho", "visao", "vista", "lacrimej"], nome: "Oftalmologia" },
    { palavras: ["ouvido", "garganta", "nariz", "sinusite", "rouquidao"], nome: "Otorrinolaringologia" },
    { palavras: ["estomago", "barriga", "nausea", "vomito", "diarreia", "azia", "intestino"], nome: "Gastroenterologia" },
    { palavras: ["ansiedade", "depressao", "panico", "insonia", "tristeza"], nome: "Psiquiatria" },
    { palavras: ["dente", "gengiva", "boca", "carie"], nome: "Odontologia" },
    { palavras: ["urina", "rim", "bexiga"], nome: "Urologia" },
    { palavras: ["crianca", "bebe", "filho"], nome: "Pediatria" },
  ];

  const candidatos = [];
  for (const regra of regrasEspecialidade) {
    if (regra.palavras.some((p) => textoCombinado.includes(p))) {
      const esp = especialidadesAtivas.find(
        (e) => normalizarTexto(e.nome) === normalizarTexto(regra.nome),
      );
      if (esp) {
        candidatos.push({
          id_especialidade: Number(esp.id_especialidade),
          nome: esp.nome,
          motivo: `Relacionado aos sintomas informados (${sintomas}).`,
        });
      }
    }
  }

  const especialidadesSugeridas = validarEspecialidades(
    candidatos,
    especialidadesAtivas,
  );
  const nomes = especialidadesSugeridas.map((e) => e.nome).join(", ");

  const mensagemFinal = garantirAvisoNaMensagem(
    `${
      alertaEmergencia
        ? "Atenção: pelos sintomas relatados, procure atendimento médico de emergência (UPA/Pronto-Socorro ou SAMU 192) imediatamente. "
        : ""
    }Com base no que você relatou (${sintomas}, início ${duracao}, intensidade ${intensidade}), recomendo buscar atendimento com: ${nomes}.`,
  );

  return {
    dados_coletados: { sintomas, duracao, intensidade },
    campos_faltantes: [],
    triagem_concluida: true,
    alerta_emergencia: alertaEmergencia,
    mensagem_chatbot: mensagemFinal,
    especialidades_sugeridas: especialidadesSugeridas,
    resumo_ia: `Paciente relata ${sintomas}, com início ${duracao} e intensidade ${intensidade}. Especialidade(s) sugerida(s): ${nomes}.`,
    aviso_medico: AVISO_MEDICO_PADRAO,
    origem_analise: "fallback",
  };
};

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const chamarGeminiComRetry = async (ai, params, tentativas = 3) => {
  let ultimoErro;
  for (let i = 0; i < tentativas; i++) {
    try {
      return await ai.models.generateContent(params);
    } catch (error) {
      ultimoErro = error;
      const status = Number(error?.status || error?.code || 0);
      const transitorio = status === 429 || status === 500 || status === 503 || status === 504;
      if (!transitorio || i === tentativas - 1) {
        throw error;
      }
      await dormir(700 * (i + 1));
    }
  }
  throw ultimoErro;
};

export async function analisarConversaTriagem({
  estadoAtual,
  historicoMensagens,
  novaMensagem,
  especialidadesAtivas,
}) {
  const ai = criarClienteGemini();

  if (!ai) {
    console.warn(
      "⚠️ GEMINI_API_KEY ausente. Utilizando análise fallback local.",
    );
    return extrairFallbackLocal({
      estadoAtual,
      novaMensagem,
      especialidadesAtivas,
    });
  }

  const contextoHistorico = (historicoMensagens || [])
    .map(
      (m) =>
        `${m.remetente === "paciente" ? "Paciente" : "Assistente"}: ${m.conteudo}`,
    )
    .join("\n");

  const promptUsuario = `ESTADO JÁ COLETADO ATÉ AGORA (não pergunte novamente o que já está preenchido):
- sintomas: ${estadoAtual?.sintomas || "ainda não informado"}
- duracao: ${estadoAtual?.duracao || "ainda não informado"}
- intensidade: ${estadoAtual?.intensidade || "ainda não informado"}

HISTÓRICO DA CONVERSA:
${contextoHistorico || "(início da conversa)"}

NOVA MENSAGEM DO PACIENTE:
"${novaMensagem}"`;

  try {
    const response = await chamarGeminiComRetry(ai, {
      model: MODELO_PADRAO,
      contents: promptUsuario,
      config: {
        systemInstruction: construirPromptSistema(especialidadesAtivas),
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
    });

    const parsed = JSON.parse(response.text);

    const sintomas =
      limparCampoTexto(parsed?.dados_coletados?.sintomas) ||
      limparCampoTexto(estadoAtual?.sintomas);
    const duracao =
      limparCampoTexto(parsed?.dados_coletados?.duracao) ||
      limparCampoTexto(estadoAtual?.duracao);
    const intensidade =
      limparCampoTexto(parsed?.dados_coletados?.intensidade) ||
      limparCampoTexto(estadoAtual?.intensidade);

    const camposFaltantes = [];
    if (!sintomas) camposFaltantes.push("sintomas");
    if (!duracao) camposFaltantes.push("duracao");
    if (!intensidade) camposFaltantes.push("intensidade");

    const triagemConcluida = camposFaltantes.length === 0;
    const alertaEmergencia = Boolean(parsed?.alerta_emergencia);

    let especialidadesSugeridas = [];
    let resumoIA = limparCampoTexto(parsed?.resumo_ia);
    let avisoMedico = limparCampoTexto(parsed?.aviso_medico);
    let mensagemChatbot = limparCampoTexto(parsed?.mensagem_chatbot);

    if (triagemConcluida) {
      especialidadesSugeridas = validarEspecialidades(
        parsed?.especialidades_sugeridas,
        especialidadesAtivas,
      );

      if (!avisoMedico) {
        avisoMedico = AVISO_MEDICO_PADRAO;
      }

      if (!resumoIA) {
        const nomes = especialidadesSugeridas.map((e) => e.nome).join(", ");
        resumoIA = `Paciente relata ${sintomas}, há ${duracao}, com intensidade ${intensidade}. Especialidade(s) sugerida(s): ${nomes}.`;
      }

      if (!mensagemChatbot || !parsed?.triagem_concluida) {
        const nomes = especialidadesSugeridas.map((e) => e.nome).join(", ");
        mensagemChatbot = `Obrigado pelas informações! Com base nos sintomas relatados (${sintomas}, duração: ${duracao}, intensidade: ${intensidade}), sugiro procurar avaliação em: ${nomes}.`;
      }

      mensagemChatbot = garantirAvisoNaMensagem(mensagemChatbot);
    } else if (!mensagemChatbot) {
      const perguntas = [];
      if (camposFaltantes.includes("sintomas")) {
        perguntas.push("quais sintomas você está sentindo");
      }
      if (camposFaltantes.includes("duracao")) {
        perguntas.push("há quanto tempo eles começaram");
      }
      if (camposFaltantes.includes("intensidade")) {
        perguntas.push("qual é a intensidade do desconforto");
      }
      mensagemChatbot = `Entendi. Poderia me informar ${perguntas.join(" e ")}?`;
    }

    return {
      dados_coletados: { sintomas, duracao, intensidade },
      campos_faltantes: camposFaltantes,
      triagem_concluida: triagemConcluida,
      alerta_emergencia: alertaEmergencia,
      mensagem_chatbot: mensagemChatbot,
      especialidades_sugeridas: especialidadesSugeridas,
      resumo_ia: triagemConcluida ? resumoIA : null,
      aviso_medico: triagemConcluida ? avisoMedico : null,
      origem_analise: "gemini",
    };
  } catch (error) {
    console.error("Erro ao consultar Gemini API, acionando fallback:", error);
    return extrairFallbackLocal({
      estadoAtual,
      novaMensagem,
      especialidadesAtivas,
    });
  }
}

export async function verificarStatusIA() {
  const ai = criarClienteGemini();
  if (!ai) {
    return {
      configurada: false,
      online: false,
      modelo: MODELO_PADRAO,
      detalhe: "GEMINI_API_KEY não configurada no ambiente.",
    };
  }

  try {
    await ai.models.generateContent({
      model: MODELO_PADRAO,
      contents: "Responda apenas com OK.",
      config: { maxOutputTokens: 5 },
    });
    return {
      configurada: true,
      online: true,
      modelo: MODELO_PADRAO,
    };
  } catch (error) {
    return {
      configurada: true,
      online: false,
      modelo: MODELO_PADRAO,
      detalhe: error?.message || "Falha ao comunicar com a API do Gemini.",
    };
  }
}
