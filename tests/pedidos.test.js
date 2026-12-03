"use strict";

const mockTransaction = { LOCK: { UPDATE: "UPDATE", SHARE: "SHARE" } };

jest.mock("../models", () => ({
  carrito: { findOne: jest.fn() },
  carritoitem: { findAll: jest.fn(), destroy: jest.fn() },
  producto: { findAll: jest.fn() },
  pedido: { create: jest.fn(), findAll: jest.fn() },
  pedidodetalle: { bulkCreate: jest.fn() },
  usuario: { findByPk: jest.fn() },
  sequelize: { transaction: jest.fn(async (cb) => cb(mockTransaction)) },
}));

const { carrito, carritoitem, producto, pedido, pedidodetalle, usuario } = require("../models");
const pedidosRouter = require("../routes/pedidos.routes");
const pedidosController = require("../controllers/pedidos.controller");
const validate = require("../middlewares/validation.middleware");
const { confirmarPedidoValidator } = require("../validators/pedidos.validator");
const { GeneraToken } = require("../services/jwttoken.service");
const { createMockReq, createMockRes, runMiddlewares } = require("./helpers/http.mock");

const getPedidosHandlers = pedidosRouter.stack
  .find((layer) => layer.route && layer.route.path === "/" && layer.route.methods.get)
  .route.stack.map((sub) => sub.handle);

const validarConfirmacion = (reqOverrides) =>
  runMiddlewares([...confirmarPedidoValidator, validate], createMockReq(reqOverrides), createMockRes());

describe("GET /api/pedidos — control de acceso administrativo (B8 + B9)", () => {
  it("rechaza con 401 si no se envía token", async () => {
    const { error } = await runMiddlewares(getPedidosHandlers, createMockReq(), createMockRes());

    expect(error).toMatchObject({ statusCode: 401 });
    expect(pedido.findAll).not.toHaveBeenCalled();
  });

  it("rechaza con 401 si el token tiene firma inválida", async () => {
    const req = createMockReq({ headers: { Authorization: "Bearer token.invalido.firma" } });
    const { error } = await runMiddlewares(getPedidosHandlers, req, createMockRes());

    expect(error).toMatchObject({ statusCode: 401 });
    expect(pedido.findAll).not.toHaveBeenCalled();
  });

  it("rechaza con 403 a un cliente con rol Usuario (control esencial B9)", async () => {
    const token = GeneraToken("cliente@uv.mx", "Cliente", "Usuario", "cliente-1");
    const req = createMockReq({ headers: { Authorization: `Bearer ${token}` } });

    const { error } = await runMiddlewares(getPedidosHandlers, req, createMockRes());

    expect(error).toMatchObject({ statusCode: 403 });
    expect(pedido.findAll).not.toHaveBeenCalled();
  });

  it("permite a Administrador y devuelve los campos mínimos sin passwordhash", async () => {
    const fecha = new Date("2026-11-20T18:00:00.000Z");
    const token = GeneraToken("admin@uv.mx", "Admin", "Administrador", "admin-1");
    pedido.findAll.mockResolvedValueOnce([
      {
        id: 12,
        createdAt: fecha,
        estado: "Confirmado",
        total: "40.02",
        usuario: { nombre: "Ana", email: "ana@uv.mx", passwordhash: "secreto" },
        items: [
          {
            productoid: 1,
            cantidad: 2,
            preciounitario: "20.01",
            subtotal: "40.02",
            producto: { id: 1, titulo: "Laptop" },
          },
        ],
      },
    ]);
    const res = createMockRes();

    await runMiddlewares(
      getPedidosHandlers,
      createMockReq({ headers: { Authorization: `Bearer ${token}` } }),
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body[0]).toEqual({
      pedidoId: 12,
      fecha,
      estado: "Confirmado",
      total: "40.02",
      usuario: { nombre: "Ana", email: "ana@uv.mx" },
      items: [
        {
          productoId: 1,
          titulo: "Laptop",
          cantidad: 2,
          precioUnitario: "20.01",
          subtotal: "40.02",
        },
      ],
    });
  });

  it("tolera usuario y producto en null tras ON DELETE SET NULL", async () => {
    const token = GeneraToken("admin@uv.mx", "Admin", "Administrador", "admin-1");
    pedido.findAll.mockResolvedValueOnce([
      {
        id: 11,
        createdAt: new Date("2026-11-20T18:00:00.000Z"),
        estado: "Confirmado",
        total: "10.00",
        usuario: null,
        items: [
          { productoid: null, cantidad: 1, preciounitario: "10.00", subtotal: "10.00", producto: null },
        ],
      },
    ]);
    const res = createMockRes();

    await runMiddlewares(
      getPedidosHandlers,
      createMockReq({ headers: { Authorization: `Bearer ${token}` } }),
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body[0].usuario).toBeNull();
    expect(res.body[0].items[0].titulo).toBeNull();
  });

  it("devuelve lista vacía [] cuando no hay pedidos registrados", async () => {
    const token = GeneraToken("admin@uv.mx", "Admin", "Administrador", "admin-1");
    pedido.findAll.mockResolvedValueOnce([]);
    const res = createMockRes();

    await runMiddlewares(
      getPedidosHandlers,
      createMockReq({ headers: { Authorization: `Bearer ${token}` } }),
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe("confirmarPedidoValidator (bloqueo de parámetros y precios manipulados)", () => {
  it("rechaza query params con 400", async () => {
    const { res } = await validarConfirmacion({ query: { total: "0.01" }, body: {} });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza campos en el body con 400", async () => {
    const { res } = await validarConfirmacion({ body: { total: "0.01", usuarioId: "otro" } });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza cuerpo sin parsear cuando Content-Length > 0", async () => {
    const { res } = await validarConfirmacion({
      body: undefined,
      headers: { "content-length": "12" },
    });

    expect(res.statusCode).toBe(400);
  });

  it("acepta un objeto vacío {}", async () => {
    const { completed } = await validarConfirmacion({ body: {} });

    expect(completed).toBe(true);
  });

  it("acepta una petición sin cuerpo ni Content-Length", async () => {
    const { completed } = await validarConfirmacion({ body: undefined });

    expect(completed).toBe(true);
  });
});

describe("POST /api/pedidos — transición de estados y precios desde BD (B7)", () => {
  const FECHA = new Date("2026-11-21T10:00:00.000Z");

  beforeEach(() => {
    usuario.findByPk.mockResolvedValue({ id: "user-1" });
    carrito.findOne.mockResolvedValue({ id: 5, usuarioid: "user-1" });
    carritoitem.findAll.mockResolvedValue([
      { productoid: 1, cantidad: 2 },
      { productoid: 2, cantidad: 3 },
    ]);
    producto.findAll.mockResolvedValue([
      { id: 1, titulo: "Teclado", precio: "20.01" },
      { id: 2, titulo: "Cable", precio: "0.10" },
    ]);
    pedido.create.mockResolvedValue({
      id: 101,
      createdAt: FECHA,
      estado: "Confirmado",
      total: "40.32",
    });
    pedidodetalle.bulkCreate.mockResolvedValue([]);
    carritoitem.destroy.mockResolvedValue(2);
  });

  it("rechaza con 409 si el usuario no tiene carrito", async () => {
    carrito.findOne.mockResolvedValueOnce(null);
    const next = jest.fn();

    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(pedido.create).not.toHaveBeenCalled();
  });

  it("rechaza con 409 si el carrito está vacío", async () => {
    carritoitem.findAll.mockResolvedValueOnce([]);
    const next = jest.fn();

    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(pedido.create).not.toHaveBeenCalled();
  });

  it("calcula el total únicamente con precios de BD y responde 201", async () => {
    const res = createMockRes();

    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      res,
      jest.fn(),
    );

    expect(pedido.create).toHaveBeenCalledWith(
      { usuarioid: "user-1", total: "40.32" },
      { transaction: mockTransaction },
    );
    expect(res.statusCode).toBe(201);
    expect(res.body.total).toBe("40.32");
  });

  it("congela el precio unitario de BD en pedidodetalle", async () => {
    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      jest.fn(),
    );

    expect(pedidodetalle.bulkCreate).toHaveBeenCalledWith(
      [
        { pedidoid: 101, productoid: 1, cantidad: 2, preciounitario: "20.01", subtotal: "40.02" },
        { pedidoid: 101, productoid: 2, cantidad: 3, preciounitario: "0.10", subtotal: "0.30" },
      ],
      { transaction: mockTransaction, validate: true },
    );
  });

  it("vacía el carrito y registra pedido.confirmar en la misma transacción", async () => {
    const req = createMockReq({ decodedToken: { sub: "user-1" } });

    await pedidosController.create(req, createMockRes(), jest.fn());

    expect(carritoitem.destroy).toHaveBeenCalledWith({
      where: { carritoid: 5 },
      transaction: mockTransaction,
    });
    expect(req.bitacora).toHaveBeenCalledWith("pedido.confirmar", 101, {
      transaction: mockTransaction,
    });
  });

  it("rechaza con 409 una segunda confirmación inmediata tras vaciar el carrito (transición de estados)", async () => {
    let itemsEnCarrito = [{ productoid: 1, cantidad: 1 }];
    carritoitem.findAll.mockImplementation(async () => [...itemsEnCarrito]);
    carritoitem.destroy.mockImplementation(async () => {
      itemsEnCarrito = [];
      return 1;
    });
    producto.findAll.mockResolvedValue([{ id: 1, titulo: "Monitor", precio: "1500.00" }]);
    const nextSegunda = jest.fn();

    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      jest.fn(),
    );
    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      nextSegunda,
    );

    expect(nextSegunda.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(pedido.create).toHaveBeenCalledTimes(1);
  });

  it("rechaza con 409 si algún producto del carrito ya no existe en BD", async () => {
    producto.findAll.mockResolvedValueOnce([{ id: 1, titulo: "Teclado", precio: "20.01" }]);
    const next = jest.fn();

    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(pedido.create).not.toHaveBeenCalled();
  });

  it("rechaza con 409 si algún producto tiene precio menor o igual a 0", async () => {
    carritoitem.findAll.mockResolvedValueOnce([{ productoid: 1, cantidad: 1 }]);
    producto.findAll.mockResolvedValueOnce([{ id: 1, titulo: "Inválido", precio: "0.00" }]);
    const next = jest.fn();

    await pedidosController.create(
      createMockReq({ decodedToken: { sub: "user-1" } }),
      createMockRes(),
      next,
    );

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 409 });
    expect(pedido.create).not.toHaveBeenCalled();
  });
});
