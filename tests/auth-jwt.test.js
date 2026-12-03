"use strict";

const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

jest.mock("../models", () => ({
  usuario: { findOne: jest.fn() },
  rol: {},
  Sequelize: { col: jest.fn((col) => col) },
}));

const { usuario } = require("../models");
const ClaimTypes = require("../config/claimtypes");
const Authorize = require("../middlewares/auth.middleware");
const authController = require("../controllers/auth.controller");
const { GeneraToken, TiempoRestanteToken } = require("../services/jwttoken.service");
const { createMockReq, createMockRes } = require("./helpers/http.mock");

const basePayload = (rol = "Usuario") => ({
  sub: "user-uuid-1",
  [ClaimTypes.Name]: "cliente@uv.mx",
  [ClaimTypes.GivenName]: "Cliente Prueba",
  [ClaimTypes.Role]: rol,
  iss: "ServidorFeiJWT",
  aud: "ClientesFeiJWT",
});

const signToken = (payload, options = { expiresIn: "15m" }, secret = process.env.JWT_SECRET) =>
  jwt.sign(payload, secret, { algorithm: "HS256", ...options });

const authReq = (headerValue) =>
  createMockReq(headerValue ? { headers: { Authorization: headerValue } } : {});

describe("Authorize (tabla de decisión y fronteras JWT)", () => {
  it("rechaza con 401 si no existe el header Authorization", async () => {
    const next = jest.fn();

    await Authorize("Usuario")(authReq(null), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 401 si Authorization no usa prefijo Bearer", async () => {
    const next = jest.fn();

    await Authorize("Usuario")(authReq("Basic dXNlcjpwYXNz"), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 401 cuando Bearer viene sin token", async () => {
    const next = jest.fn();

    await Authorize("Usuario")(authReq("Bearer "), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 401 cuando el token tiene firma inválida", async () => {
    const token = signToken(basePayload(), { expiresIn: "15m" }, "secreto-incorrecto");
    const next = jest.fn();

    await Authorize("Usuario")(authReq(`Bearer ${token}`), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 401 cuando el token está expirado", async () => {
    const token = signToken(basePayload(), { expiresIn: -10 });
    const next = jest.fn();

    await Authorize("Usuario")(authReq(`Bearer ${token}`), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 401 cuando falta el claim obligatorio sub", async () => {
    const payload = basePayload();
    delete payload.sub;
    const next = jest.fn();

    await Authorize("Usuario")(authReq(`Bearer ${signToken(payload)}`), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 401 cuando falta el claim obligatorio Role", async () => {
    const payload = basePayload();
    delete payload[ClaimTypes.Role];
    const next = jest.fn();

    await Authorize("Usuario")(authReq(`Bearer ${signToken(payload)}`), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("rechaza con 403 cuando un Usuario intenta acceder a una ruta de Administrador", async () => {
    const token = GeneraToken("cliente@uv.mx", "Cliente", "Usuario", "user-uuid-1");
    const next = jest.fn();

    await Authorize("Administrador")(authReq(`Bearer ${token}`), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });

  it("permite acceso sin refrescar JWT cuando restan 5 min 01 s (frontera >= 5 min)", async () => {
    const token = signToken(basePayload(), { expiresIn: 301 });
    const req = authReq(`Bearer ${token}`);
    const res = createMockRes();
    const next = jest.fn();

    await Authorize("Usuario,Administrador")(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.decodedToken.sub).toBe("user-uuid-1");
    expect(res.getHeader("Set-Authorization")).toBeUndefined();
  });

  it("emite Set-Authorization con JWT renovado cuando restan 4 min 59 s (frontera < 5 min)", async () => {
    const token = signToken(basePayload(), { expiresIn: 299 });
    const res = createMockRes();
    const next = jest.fn();

    await Authorize("Usuario,Administrador")(authReq(`Bearer ${token}`), res, next);

    expect(next).toHaveBeenCalledWith();
    const renovado = jwt.verify(res.getHeader("Set-Authorization"), process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "ServidorFeiJWT",
      audience: "ClientesFeiJWT",
    });
    expect(renovado.sub).toBe("user-uuid-1");
  });
});

describe("jwttoken.service", () => {
  it("GeneraToken firma con HS256 e incluye sub, iss y aud", () => {
    const token = GeneraToken("admin@uv.mx", "Admin", "Administrador", "admin-1");
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });

    expect(decoded).toMatchObject({
      sub: "admin-1",
      iss: "ServidorFeiJWT",
      aud: "ClientesFeiJWT",
    });
  });

  it("TiempoRestanteToken devuelve 00:MM:SS para un token vigente", () => {
    const token = GeneraToken("admin@uv.mx", "Admin", "Administrador", "admin-1");

    expect(TiempoRestanteToken(authReq(`Bearer ${token}`))).toMatch(/^00:\d{2}:\d{2}$/);
  });

  it("TiempoRestanteToken devuelve null si falta Authorization", () => {
    expect(TiempoRestanteToken(authReq(null))).toBeNull();
  });

  it("TiempoRestanteToken devuelve null si el token está expirado", () => {
    const expirado = signToken(basePayload(), { expiresIn: -5 });

    expect(TiempoRestanteToken(authReq(`Bearer ${expirado}`))).toBeNull();
  });
});

describe("auth.controller.login", () => {
  let validUser;

  beforeAll(async () => {
    validUser = {
      id: "user-uuid-99",
      email: "cliente@uv.mx",
      nombre: "Cliente Real",
      passwordhash: await bcrypt.hash("ClaveSegura#1", 4),
      rol: "Usuario",
    };
  });

  it("responde 400 si falta email o password", async () => {
    const res = createMockRes();

    await authController.login(createMockReq({ body: { email: "cliente@uv.mx" } }), res, jest.fn());

    expect(res.statusCode).toBe(400);
    expect(usuario.findOne).not.toHaveBeenCalled();
  });

  it("responde 401 cuando el usuario no existe", async () => {
    usuario.findOne.mockResolvedValueOnce(null);
    const res = createMockRes();

    await authController.login(
      createMockReq({ body: { email: "nadie@uv.mx", password: "ClaveSegura#1" } }),
      res,
      jest.fn(),
    );

    expect(res.statusCode).toBe(401);
  });

  it("responde 401 cuando la contraseña es incorrecta", async () => {
    usuario.findOne.mockResolvedValueOnce(validUser);
    const res = createMockRes();

    await authController.login(
      createMockReq({ body: { email: validUser.email, password: "OtraClave#2" } }),
      res,
      jest.fn(),
    );

    expect(res.statusCode).toBe(401);
  });

  it("devuelve el mismo mensaje 401 para usuario inexistente y clave incorrecta (anti-enumeración)", async () => {
    usuario.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(validUser);
    const resInexistente = createMockRes();
    const resClaveMala = createMockRes();

    await authController.login(
      createMockReq({ body: { email: "nadie@uv.mx", password: "ClaveSegura#1" } }),
      resInexistente,
      jest.fn(),
    );
    await authController.login(
      createMockReq({ body: { email: validUser.email, password: "OtraClave#2" } }),
      resClaveMala,
      jest.fn(),
    );

    expect(resInexistente.body).toEqual(resClaveMala.body);
  });

  it("responde 200 con JWT válido, sin passwordhash y registra bitácora", async () => {
    usuario.findOne.mockResolvedValueOnce(validUser);
    const req = createMockReq({ body: { email: validUser.email, password: "ClaveSegura#1" } });
    const res = createMockRes();

    await authController.login(req, res, jest.fn());

    expect(res.statusCode).toBe(200);
    expect(res.body).not.toHaveProperty("passwordhash");
    expect(jwt.verify(res.body.jwt, process.env.JWT_SECRET).sub).toBe(validUser.id);
    expect(req.bitacora).toHaveBeenCalledWith("usuario.login", validUser.email);
  });
});
