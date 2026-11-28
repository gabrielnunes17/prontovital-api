import { Router } from "express";
import {
  cancelarTriagem,
  consultarTriagemPorId,
  enviarMensagemTriagem,
  iniciarTriagem,
  listarTriagens,
  statusIAServico,
} from "../controllers/triagemController.js";
import { autorizar, verificarToken } from "../middlewares/authMiddleware.js";

const router = Router();

/**
 * @swagger
 * /triagens/status-ia:
 *   get:
 *     summary: Verifica se a integração com a IA está configurada e respondendo
 *     description: Endpoint de diagnóstico para validar disponibilidade da IA antes da apresentação. Acesso público.
 *     tags: [Triagens]
 *     security: []
 *     responses:
 *       200:
 *         description: IA configurada e operacional
 *       503:
 *         description: IA indisponível ou não configurada
 */
router.get("/status-ia", statusIAServico);

/**
 * @swagger
 * /triagens:
 *   post:
 *     summary: Inicia uma nova sessão de pré-triagem conversacional com IA
 *     description: "Perfis autorizados: paciente, admin. Opcionalmente aceita mensagem_inicial para já processar o primeiro relato."
 *     tags: [Triagens]
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               mensagem_inicial:
 *                 type: string
 *                 example: "Estou com dor de cabeça forte desde ontem à noite."
 *     responses:
 *       201:
 *         description: Sessão de pré-triagem iniciada com sucesso
 *       401:
 *         description: Token não fornecido ou inválido
 */
router.post(
  "/",
  verificarToken,
  autorizar(["paciente", "admin"]),
  iniciarTriagem,
);

/**
 * @swagger
 * /triagens:
 *   get:
 *     summary: Lista o histórico de pré-triagens do paciente autenticado
 *     description: "Perfis autorizados: paciente, admin."
 *     tags: [Triagens]
 *     responses:
 *       200:
 *         description: Lista de pré-triagens retornada com sucesso
 */
router.get(
  "/",
  verificarToken,
  autorizar(["paciente", "admin"]),
  listarTriagens,
);

/**
 * @swagger
 * /triagens/{id_triagem}:
 *   get:
 *     summary: Consulta os detalhes, mensagens e especialidades sugeridas de uma pré-triagem
 *     description: "Perfis autorizados: paciente, admin."
 *     tags: [Triagens]
 *     parameters:
 *       - in: path
 *         name: id_triagem
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Detalhes da pré-triagem retornados
 *       404:
 *         description: Pré-triagem não encontrada
 */
router.get(
  "/:id_triagem",
  verificarToken,
  autorizar(["paciente", "admin"]),
  consultarTriagemPorId,
);

/**
 * @swagger
 * /triagens/{id_triagem}/cancelar:
 *   post:
 *     summary: Cancela uma pré-triagem em andamento
 *     description: "Perfis autorizados: paciente, admin. O histórico da conversa é mantido."
 *     tags: [Triagens]
 *     parameters:
 *       - in: path
 *         name: id_triagem
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Pré-triagem cancelada
 *       404:
 *         description: Pré-triagem não encontrada
 */
router.post(
  "/:id_triagem/cancelar",
  verificarToken,
  autorizar(["paciente", "admin"]),
  cancelarTriagem,
);

/**
 * @swagger
 * /triagens/{id_triagem}/mensagens:
 *   post:
 *     summary: Envia uma mensagem do paciente no chatbot de pré-triagem
 *     description: "Perfis autorizados: paciente, admin. A IA interpreta a resposta sem repetir perguntas já respondidas e, ao concluir, salva as especialidades sugeridas no banco."
 *     tags: [Triagens]
 *     parameters:
 *       - in: path
 *         name: id_triagem
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - mensagem
 *             properties:
 *               mensagem:
 *                 type: string
 *                 example: "Começou há 3 dias e a intensidade está em 7 de 10."
 *     responses:
 *       200:
 *         description: Resposta do chatbot e estado atualizado da pré-triagem
 *       400:
 *         description: Mensagem inválida ou pré-triagem já finalizada
 */
router.post(
  "/:id_triagem/mensagens",
  verificarToken,
  autorizar(["paciente", "admin"]),
  enviarMensagemTriagem,
);

export default router;
