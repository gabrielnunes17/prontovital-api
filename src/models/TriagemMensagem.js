import { DataTypes } from "sequelize";
import { sequelize } from "../db.js";

export const TriagemMensagem = sequelize.define(
  "TriagemMensagem",
  {
    id_mensagem: {
      type: DataTypes.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    id_triagem: {
      type: DataTypes.BIGINT,
      allowNull: false,
    },
    remetente: {
      type: DataTypes.ENUM("paciente", "assistente"),
      allowNull: false,
    },
    conteudo: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
  },
  {
    tableName: "triagem_mensagens",
    timestamps: true,
  },
);
