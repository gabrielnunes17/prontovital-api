import { DataTypes } from "sequelize";
import { sequelize } from "../db.js";

export const Triagem = sequelize.define(
  "Triagem",
  {
    id_triagem: {
      type: DataTypes.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    id_paciente: {
      type: DataTypes.BIGINT,
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("em_andamento", "concluida", "cancelada"),
      allowNull: false,
      defaultValue: "em_andamento",
    },
    sintomas: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    duracao: {
      type: DataTypes.STRING(150),
      allowNull: true,
    },
    intensidade: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    resumo_ia: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    orientacao_inicial: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    alerta_emergencia: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    tableName: "triagens",
    timestamps: true,
  },
);
