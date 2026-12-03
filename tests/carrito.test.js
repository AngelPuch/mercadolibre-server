"use strict";

const mockTransaction = { LOCK: { UPDATE: "UPDATE", SHARE: "SHARE" } };

jest.mock("../models", () => ({
  carrito: { findOne: jest.fn(), create: jest.fn() },
  carritoitem: { findOne: jest.fn(), create: jest.fn() },
  producto: { findByPk: jest.fn() },
  usuario: { findByPk: jest.fn() },
  sequelize: { transaction: jest.fn(async (cb) => cb(mockTransaction)) },
}));

const { carrito, carritoitem, producto, usuario } = require("../models");
const validate = require("../middlewares/validation.middleware");
const {
  consultarValidator,
  agregarValidator,
  actualizarValidator,
} = require("../validators/carrito.validator");
const carritoController = require("../controllers/carrito.controller");
const { precioEnCentavos, formatearImporte } = require("../services/importes.service");
const { createMockReq, createMockRes, runMiddlewares } = require("./helpers/http.mock");

const validar = (chain, reqOverrides) =>
  runMiddlewares([...chain, validate], createMockReq(reqOverrides), createMockRes());

describe("carrito.validator (fronteras y bloqueo de campos ajenos)", () => {
  it("GET /api/carrito rechaza query params", async () => {
    const { res } = await validar(consultarValidator, {
      query: { usuarioId: "otro" },
      body: undefined,
    });

    expect(res.statusCode).toBe(400);
  });

  it("GET /api/carrito rechaza campos en el cuerpo", async () => {
    const { res } = await validar(consultarValidator, { body: { usuarioId: "otro" } });

    expect(res.statusCode).toBe(400);
  });

  it("GET /api/carrito acepta consulta sin query ni cuerpo", async () => {
    const { completed } = await validar(consultarValidator, { body: undefined });

    expect(completed).toBe(true);
  });

  it("POST /api/carrito/items rechaza campos no permitidos (usuarioId, precio)", async () => {
    const { res } = await validar(agregarValidator, {
      body: { productoId: 1, cantidad: 2, usuarioId: "otro", precio: 0.01 },
    });

    expect(res.statusCode).toBe(400);
  });

  it.each([0, -1, 1000])(
    "POST /api/carrito/items rechaza cantidad fuera de frontera (%s)",
    async (cantidad) => {
      const { res } = await validar(agregarValidator, { body: { productoId: 1, cantidad } });

      expect(res.statusCode).toBe(400);
    },
  );

  it.each([0, 1000])(
    "PUT /api/carrito/items/:productoId rechaza cantidad fuera de frontera (%s)",
    async (cantidad) => {
      const { res } = await validar(actualizarValidator, {
        params: { productoId: "1" },
        body: { cantidad },
      });

      expect(res.statusCode).toBe(400);
    },
  );

  it.each([
    [1, 1],
    [999, 999],
    ["999", 999],
  ])("POST /api/carrito/items acepta cantidad en frontera %p y convierte a %i", async (entrada, esperado) => {
    const { completed, req } = await validar(agregarValidator, {
      body: { productoId: "5", cantidad: entrada },
    });

    expect(completed).toBe(true);
    expect(req.body).toEqual({ productoId: 5, cantidad: esperado });
  });

  it.each([
    ["cantidad booleana", { productoId: 1, cantidad: true }],
    ["cantidad decimal", { productoId: 1, cantidad: 1.5 }],
    ["cantidad objeto", { productoId: 1, cantidad: {} }],
    ["productoId cero", { productoId: 0, cantidad: 1 }],
    ["productoId mayor a INT32", { productoId: 2147483648, cantidad: 1 }],
  ])("POST /api/carrito/items rechaza entrada inválida (%s)", async (_caso, body) => {
    const { res } = await validar(agregarValidator, { body });

    expect(res.statusCode).toBe(400);
  });
});

describe("carrito.controller (aislamiento por req.decodedToken.sub — B9)", () => {
  beforeEach(() => {
    usuario.findByPk.mockResolvedValue({ id: "dueno-sub" });
    carrito.findOne.mockResolvedValue({ id: 10, usuarioid: "dueno-sub" });
    producto.findByPk.mockResolvedValue({ id: 7 });
  });

  it("get consulta el carrito exclusivamente por req.decodedToken.sub y devuelve vacío sin crear registros", async () => {
    carrito.findOne.mockResolvedValueOnce(null);
    const req = createMockReq({
      decodedToken: { sub: "dueno-sub" },
      body: { usuarioId: "otra-cuenta" },
    });
    const res = createMockRes();

    await carritoController.get(req, res, jest.fn());

    expect(carrito.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { usuarioid: "dueno-sub" } }),
    );
    expect(carrito.create).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ items: [], subtotal: "0.00" });
  });

  it("get responde 401 si el usuario del JWT ya no existe", async () => {
    usuario.findByPk.mockResolvedValueOnce(null);
    const next = jest.fn();

    await carritoController.get(
      createMockReq({ decodedToken: { sub: "eliminado" } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("add responde 401 si el propietario del JWT ya no existe", async () => {
    usuario.findByPk.mockResolvedValueOnce(null);
    const next = jest.fn();

    await carritoController.add(
      createMockReq({ decodedToken: { sub: "eliminado" }, body: { productoId: 7, cantidad: 1 } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
  });

  it("add crea carrito y artículo nuevo devolviendo 201 y registra bitácora", async () => {
    carrito.findOne.mockResolvedValueOnce(null);
    carrito.create.mockResolvedValueOnce({ id: 10, usuarioid: "dueno-sub" });
    carritoitem.findOne.mockResolvedValueOnce(null);
    const req = createMockReq({
      decodedToken: { sub: "dueno-sub" },
      body: { productoId: 7, cantidad: 2 },
    });
    const res = createMockRes();

    await carritoController.add(req, res, jest.fn());

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ productoId: 7, cantidad: 2 });
    expect(req.bitacora).toHaveBeenCalledWith("carrito.agregar", "10:7", {
      transaction: mockTransaction,
    });
  });

  it("add acumula cantidad existente hasta la frontera 999 devolviendo 200", async () => {
    const item = { cantidad: 998, update: jest.fn().mockResolvedValueOnce({}) };
    carritoitem.findOne.mockResolvedValueOnce(item);
    const res = createMockRes();

    await carritoController.add(
      createMockReq({ decodedToken: { sub: "dueno-sub" }, body: { productoId: 7, cantidad: 1 } }),
      res,
      jest.fn(),
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ productoId: 7, cantidad: 999 });
    expect(item.update).toHaveBeenCalledWith({ cantidad: 999 }, { transaction: mockTransaction });
  });

  it("add rechaza con 409 cuando la acumulación supera 999", async () => {
    const item = { cantidad: 998, update: jest.fn() };
    carritoitem.findOne.mockResolvedValueOnce(item);
    const next = jest.fn();

    await carritoController.add(
      createMockReq({ decodedToken: { sub: "dueno-sub" }, body: { productoId: 7, cantidad: 2 } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(item.update).not.toHaveBeenCalled();
  });

  it("add responde 404 cuando el producto no existe", async () => {
    producto.findByPk.mockResolvedValueOnce(null);
    const next = jest.fn();

    await carritoController.add(
      createMockReq({ decodedToken: { sub: "dueno-sub" }, body: { productoId: 999, cantidad: 1 } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404 });
  });

  it("update responde 404 cuando el artículo no está en el carrito del usuario", async () => {
    carritoitem.findOne.mockResolvedValueOnce(null);
    const next = jest.fn();

    await carritoController.update(
      createMockReq({
        decodedToken: { sub: "dueno-sub" },
        params: { productoId: 999 },
        body: { cantidad: 3 },
      }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404 });
  });

  it("delete responde 404 cuando el usuario no tiene carrito", async () => {
    carrito.findOne.mockResolvedValueOnce(null);
    const next = jest.fn();

    await carritoController.delete(
      createMockReq({ decodedToken: { sub: "dueno-sub" }, params: { productoId: 999 } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404 });
  });
});

describe("importes.service (aritmética exacta con BigInt)", () => {
  it("evita error de punto flotante en 0.10 * 3", () => {
    expect(formatearImporte(precioEnCentavos("0.10") * 3n)).toBe("0.30");
  });

  it("completa a dos decimales precios con un solo decimal", () => {
    expect(formatearImporte(precioEnCentavos("19.9"))).toBe("19.90");
  });

  it("formatea precios enteros con .00", () => {
    expect(formatearImporte(precioEnCentavos("100"))).toBe("100.00");
  });

  it("mantiene precisión en precios altos de DECIMAL(10,2)", () => {
    expect(formatearImporte(precioEnCentavos("99999999.99"))).toBe("99999999.99");
  });
});
