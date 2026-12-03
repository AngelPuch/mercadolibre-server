"use strict";

const bcrypt = require("bcrypt");

const mockTransaction = { id: "tx-registro" };

class MockUniqueConstraintError extends Error {
  constructor() {
    super("Duplicate entry");
    this.name = "SequelizeUniqueConstraintError";
  }
}

jest.mock("../models", () => ({
  usuario: { findOne: jest.fn(), create: jest.fn() },
  rol: { findOne: jest.fn() },
  sequelize: {
    transaction: jest.fn(async (optsOrCb, maybeCb) =>
      (typeof optsOrCb === "function" ? optsOrCb : maybeCb)(mockTransaction),
    ),
  },
  Sequelize: { UniqueConstraintError: MockUniqueConstraintError },
}));

const { usuario, rol } = require("../models");
const validate = require("../middlewares/validation.middleware");
const { registroValidator } = require("../validators/registro.validator");
const registroController = require("../controllers/registro.controller");
const { createMockReq, createMockRes, runMiddlewares } = require("./helpers/http.mock");

const BASE_VALID = {
  nombre: "Ana López",
  email: "ana@uv.mx",
  password: "Password#1",
};

const validarRegistro = (body) =>
  runMiddlewares([...registroValidator, validate], createMockReq({ body }), createMockRes());

describe("registroValidator (fronteras de contraseña y prevención de overposting)", () => {
  it("rechaza con 400 si el body intenta enviar rol", async () => {
    const { res } = await validarRegistro({ ...BASE_VALID, rol: "Administrador" });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza con 400 si el body intenta enviar protegido", async () => {
    const { res } = await validarRegistro({ ...BASE_VALID, protegido: true });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza contraseña de 7 caracteres (frontera mínimo - 1)", async () => {
    const { res } = await validarRegistro({ ...BASE_VALID, password: "Ab1!abc" });

    expect(res.statusCode).toBe(400);
  });

  it("acepta contraseña de 8 caracteres cumpliendo complejidad (frontera mínimo)", async () => {
    const { completed } = await validarRegistro({ ...BASE_VALID, password: "Ab1!abcd" });

    expect(completed).toBe(true);
  });

  it("acepta contraseña de 72 bytes UTF-8 exactos (frontera máxima bcrypt)", async () => {
    const { completed } = await validarRegistro({
      ...BASE_VALID,
      password: `Ab1!${"a".repeat(68)}`,
    });

    expect(completed).toBe(true);
  });

  it("rechaza contraseña ASCII de 73 bytes (frontera máxima + 1)", async () => {
    const { res } = await validarRegistro({
      ...BASE_VALID,
      password: `Ab1!${"a".repeat(69)}`,
    });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza contraseña multibyte de 73 bytes UTF-8", async () => {
    const { res } = await validarRegistro({
      ...BASE_VALID,
      password: `Ab1!${"a".repeat(67)}ñ`,
    });

    expect(res.statusCode).toBe(400);
  });

  it.each([
    ["sin mayúscula", "ab1!abcd"],
    ["sin minúscula", "AB1!ABCD"],
    ["sin número", "Abc!abcd"],
    ["sin símbolo", "Abc1abcd"],
    ["tipo no string", 12345678],
  ])("rechaza contraseña inválida (%s)", async (_caso, password) => {
    const { res } = await validarRegistro({ ...BASE_VALID, password });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza correo con formato inválido", async () => {
    const { res } = await validarRegistro({ ...BASE_VALID, email: "correo-invalido" });

    expect(res.statusCode).toBe(400);
  });

  it("normaliza espacios en nombre y convierte email a minúsculas", async () => {
    const { completed, req } = await validarRegistro({
      ...BASE_VALID,
      nombre: "  Ana López  ",
      email: "  Ana.Lopez@UV.MX  ",
    });

    expect(completed).toBe(true);
    expect(req.body.nombre).toBe("Ana López");
    expect(req.body.email).toBe("ana.lopez@uv.mx");
  });
});

describe("registro.controller.create (control esencial B9)", () => {
  const ROL_USUARIO = { id: "rol-usuario-uuid", nombre: "Usuario" };

  beforeEach(() => {
    usuario.findOne.mockResolvedValue(null);
    rol.findOne.mockResolvedValue(ROL_USUARIO);
    usuario.create.mockImplementation(async (datos) => ({ ...datos }));
  });

  it("asigna siempre el rol Usuario y protegido=false aunque el body envíe rol Administrador", async () => {
    const req = createMockReq({
      body: { ...BASE_VALID, rol: "Administrador", protegido: true },
    });
    const res = createMockRes();

    await registroController.create(req, res, jest.fn());

    expect(rol.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { nombre: "Usuario" } }),
    );
    expect(usuario.create).toHaveBeenCalledWith(
      expect.objectContaining({ rolid: ROL_USUARIO.id, protegido: false }),
      expect.objectContaining({ transaction: mockTransaction }),
    );
    expect(res.statusCode).toBe(201);
    expect(res.body.rol).toBe("Usuario");
  });

  it("almacena el hash bcrypt y nunca la contraseña en texto claro", async () => {
    const req = createMockReq({ body: BASE_VALID });

    await registroController.create(req, createMockRes(), jest.fn());

    const guardado = usuario.create.mock.calls[0][0];
    expect(guardado.passwordhash).not.toBe(BASE_VALID.password);
    expect(await bcrypt.compare(BASE_VALID.password, guardado.passwordhash)).toBe(true);
  });

  it("no expone passwordhash ni password en la respuesta 201", async () => {
    const res = createMockRes();

    await registroController.create(createMockReq({ body: BASE_VALID }), res, jest.fn());

    expect(res.body).not.toHaveProperty("passwordhash");
    expect(res.body).not.toHaveProperty("password");
  });

  it("registra usuario.registro en bitácora dentro de la misma transacción", async () => {
    const req = createMockReq({ body: BASE_VALID });

    await registroController.create(req, createMockRes(), jest.fn());

    const creado = usuario.create.mock.calls[0][0];
    expect(req.bitacora).toHaveBeenCalledWith("usuario.registro", creado.id, {
      transaction: mockTransaction,
    });
  });

  it("pasa error 409 a next si el correo ya existe en BD", async () => {
    usuario.findOne.mockResolvedValueOnce({ id: "existente-1" });
    const next = jest.fn();

    await registroController.create(createMockReq({ body: BASE_VALID }), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(usuario.create).not.toHaveBeenCalled();
  });

  it("pasa error 409 a next ante UniqueConstraintError concurrente", async () => {
    usuario.create.mockRejectedValueOnce(new MockUniqueConstraintError());
    const next = jest.fn();

    await registroController.create(createMockReq({ body: BASE_VALID }), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
  });

  it("pasa error 503 a next si el rol Usuario no existe en BD", async () => {
    rol.findOne.mockResolvedValueOnce(null);
    const next = jest.fn();

    await registroController.create(createMockReq({ body: BASE_VALID }), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 503 });
    expect(usuario.create).not.toHaveBeenCalled();
  });
});
