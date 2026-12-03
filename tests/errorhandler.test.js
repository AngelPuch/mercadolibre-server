"use strict";

const fs = require("fs");
const multer = require("multer");

jest.mock("../models", () => ({
  categoria: { findAll: jest.fn() },
}));

const { categoria } = require("../models");
const categoriasController = require("../controllers/categorias.controller");
const errorHandler = require("../middlewares/errorhandler.middleware");
const { createMockReq, createMockRes } = require("./helpers/http.mock");

describe("errorhandler.middleware (tabla de decisión y resiliencia — B9)", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  let appendFileSpy;

  beforeEach(() => {
    appendFileSpy = jest
      .spyOn(fs, "appendFile")
      .mockImplementation((_ruta, _linea, cb) => cb && cb(null));
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    appendFileSpy.mockRestore();
  });

  it("responde 400 sin stack ante JSON malformado (SyntaxError)", () => {
    const err = Object.assign(new SyntaxError("Unexpected token"), { status: 400, body: "{bad}" });
    const res = createMockRes();

    errorHandler(err, createMockReq(), res, jest.fn());

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      status: 400,
      mensaje: "El cuerpo de la solicitud no contiene un JSON válido.",
    });
  });

  it("responde 413 ante MulterError LIMIT_FILE_SIZE", () => {
    const res = createMockRes();

    errorHandler(new multer.MulterError("LIMIT_FILE_SIZE"), createMockReq(), res, jest.fn());

    expect(res.statusCode).toBe(413);
    expect(res.body.mensaje).toMatch(/2 MB/i);
  });

  it("responde 429 genérico y registra req.ip en el log de errores", () => {
    const err = Object.assign(new Error("Rate limit"), { statusCode: 429 });
    const res = createMockRes();

    errorHandler(err, createMockReq({ ip: "203.0.113.42" }), res, jest.fn());

    expect(res.statusCode).toBe(429);
    expect(appendFileSpy.mock.calls[0][1]).toContain("203.0.113.42");
  });

  it("oculta detalles SQL y stack en error 500 de carrito incluso en development", () => {
    process.env.NODE_ENV = "development";
    const err = new Error("ER_DUP_ENTRY: INSERT INTO carrito ...");
    const res = createMockRes();

    errorHandler(err, createMockReq({ carritoPrivado: true }), res, jest.fn());

    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("ER_DUP_ENTRY");
    expect(appendFileSpy.mock.calls[0][1]).not.toContain("ER_DUP_ENTRY");
  });

  it("oculta detalles SQL y stack en error 500 de pedidos incluso en development", () => {
    process.env.NODE_ENV = "development";
    const err = new Error("ER_DUP_ENTRY: INSERT INTO pedido ...");
    const res = createMockRes();

    errorHandler(err, createMockReq({ pedidoPrivado: true }), res, jest.fn());

    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("ER_DUP_ENTRY");
    expect(appendFileSpy.mock.calls[0][1]).not.toContain("ER_DUP_ENTRY");
  });

  it("oculta detalles internos en error 500 de registro público", () => {
    const err = new Error("SequelizeDatabaseError: passwordhash failure");
    const res = createMockRes();

    errorHandler(err, createMockReq({ registroPublico: true, ip: "198.51.100.7" }), res, jest.fn());

    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("passwordhash");
    expect(appendFileSpy.mock.calls[0][1]).not.toContain("passwordhash");
  });

  it("oculta mensaje interno y stack en error 500 general en production", () => {
    process.env.NODE_ENV = "production";
    const err = new Error("SELECT secret FROM internal_table");
    const res = createMockRes();

    errorHandler(err, createMockReq(), res, jest.fn());

    expect(res.statusCode).toBe(500);
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("SELECT secret");
  });

  it("maneja un error 500 y la API sigue respondiendo 200 en la petición siguiente (resiliencia B9)", async () => {
    process.env.NODE_ENV = "production";
    categoria.findAll
      .mockRejectedValueOnce(new Error("Fallo inesperado en BD"))
      .mockResolvedValueOnce([{ categoriaId: 1, nombre: "Tecnología", protegida: false }]);

    const reqFallida = createMockReq();
    const resFallida = createMockRes();
    await categoriasController.getAll(reqFallida, resFallida, (err) =>
      errorHandler(err, reqFallida, resFallida, jest.fn()),
    );

    const resValida = createMockRes();
    await categoriasController.getAll(createMockReq(), resValida, jest.fn());

    expect(resFallida.statusCode).toBe(500);
    expect(resValida.statusCode).toBe(200);
    expect(resValida.body).toEqual([{ categoriaId: 1, nombre: "Tecnología", protegida: false }]);
  });
});
