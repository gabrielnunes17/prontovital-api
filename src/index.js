import express from "express";
import cors from "cors";
import { conectarESincronizar } from "./db.js";

import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import clinicaRoutes from "./routes/clinicaRoutes.js";
import pacienteRoutes from "./routes/pacienteRoutes.js";
import profissionalRoutes from "./routes/profissionalRoutes.js";
import especialidadeRoutes from "./routes/especialidadeRoutes.js";
import dispositivoRoutes from "./routes/dispositivoRoutes.js";
import agendamentoRoutes from "./routes/agendamentoRoutes.js";
import triagemRoutes from "./routes/triagemRoutes.js";
import { setupSwagger } from "./swagger.js";

import { iniciarJobLembretes } from "./jobs/lembreteAgendamentoJob.js";

const app = express();
setupSwagger(app);
const PORT = 3000;

app.use(cors());
app.use(express.json());

app.use("/auth", authRoutes);
app.use("/usuarios", userRoutes);
app.use("/clinicas", clinicaRoutes);
app.use("/pacientes", pacienteRoutes);
app.use("/profissionais", profissionalRoutes);
app.use("/especialidades", especialidadeRoutes);
app.use("/dispositivos", dispositivoRoutes);
app.use("/agendamentos", agendamentoRoutes);
app.use("/triagens", triagemRoutes);

try {
  await conectarESincronizar();

  app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
  });
} catch (error) {
  console.error("❌ Erro ao iniciar a API:", error);
  process.exitCode = 1;
}

iniciarJobLembretes();
