import { DataTypes } from "sequelize";
import { sequelize } from "../db.js";

export const TriagemEspecialidade = sequelize.define(
  "TriagemEspecialidade",
  {
    id_triagem: {
      type: DataTypes.BIGINT,
      primaryKey: true,
    },
    id_especialidade: {
      type: DataTypes.BIGINT,
      primaryKey: true,
    },
    motivo: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    prioridade: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
  },
  {
    tableName: "triagem_especialidades",
    timestamps: false,
  },
);
