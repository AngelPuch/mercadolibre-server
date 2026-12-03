"use strict";
require("dotenv").config();
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const { validationResult } = require("express-validator");
const { registroValidator } = require("../validators/registro.validator");

const obtenerCuentaDesdeEnv = async (etiqueta, prefijo) => {
  const vars = {
    email: `${prefijo}_EMAIL`,
    nombre: `${prefijo}_NAME`,
    password: `${prefijo}_PASSWORD`,
  };

  const faltantes = Object.values(vars).filter(
    (nombreVar) => !process.env[nombreVar] || !process.env[nombreVar].trim(),
  );
  if (faltantes.length > 0) {
    throw new Error(
      `Faltan variables de entorno obligatorias para ${etiqueta}: ${faltantes.join(", ")}.`,
    );
  }

  const req = {
    body: {
      email: process.env[vars.email],
      nombre: process.env[vars.nombre],
      password: process.env[vars.password],
    },
  };

  for (const validacion of registroValidator) {
    await validacion.run(req);
  }

  const resultado = validationResult(req);
  if (!resultado.isEmpty()) {
    const errores = resultado
      .array()
      .map((err) => err.msg)
      .join(" ");
    throw new Error(
      `Configuración inválida para la cuenta semilla ${etiqueta}: ${errores}`,
    );
  }

  return {
    email: req.body.email,
    nombre: req.body.nombre,
    password: req.body.password,
  };
};

module.exports = {
  async up(queryInterface, Sequelize) {
    const admin = await obtenerCuentaDesdeEnv("Administrador", "SEED_ADMIN");
    const usuario = await obtenerCuentaDesdeEnv("Usuario", "SEED_USER");

    if (admin.email === usuario.email) {
      throw new Error(
        "SEED_ADMIN_EMAIL y SEED_USER_EMAIL deben ser correos distintos.",
      );
    }

    const AdministradorUUID = crypto.randomUUID();
    const UsuarioUUID = crypto.randomUUID();
    await queryInterface.bulkInsert("rol", [
      {
        id: AdministradorUUID,
        nombre: "Administrador",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: UsuarioUUID,
        nombre: "Usuario",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    await queryInterface.bulkInsert("usuario", [
      {
        id: crypto.randomUUID(),
        email: admin.email,
        passwordhash: await bcrypt.hash(admin.password, 10),
        nombre: admin.nombre,
        rolid: AdministradorUUID,
        protegido: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: crypto.randomUUID(),
        email: usuario.email,
        passwordhash: await bcrypt.hash(usuario.password, 10),
        nombre: usuario.nombre,
        rolid: UsuarioUUID,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete("usuario", null, {});
    await queryInterface.bulkDelete("rol", null, {});
  },
};
