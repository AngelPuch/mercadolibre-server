"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const validate = require("../middlewares/validation.middleware");
const { productoValidator } = require("../validators/productos.validator");
const { createRateLimiter } = require("../middlewares/rateLimit.middleware");
const { validateRealImage } = require("../middlewares/upload.middleware");
const { createMockReq, createMockRes, runMiddlewares } = require("./helpers/http.mock");

const PRODUCTO_BASE = {
  titulo: "Laptop 14 pulgadas",
  descripcion: "Descripción válida del producto",
  precio: 12500.5,
};

const validarProducto = (body, params = {}) =>
  runMiddlewares([...productoValidator, validate], createMockReq({ body, params }), createMockRes());

describe("productos.validator (valores a la frontera)", () => {
  it.each([0, -1, 100000000, 10.123, "no-numero"])(
    "rechaza con 400 un precio inválido (%p)",
    async (precio) => {
      const { res } = await validarProducto({ ...PRODUCTO_BASE, precio });

      expect(res.statusCode).toBe(400);
    },
  );

  it.each([0.01, 99999999.99])("acepta precio en frontera válida (%p)", async (precio) => {
    const { completed } = await validarProducto({ ...PRODUCTO_BASE, precio });

    expect(completed).toBe(true);
  });

  it("rechaza con 400 un título vacío o de solo espacios", async () => {
    const { res } = await validarProducto({ ...PRODUCTO_BASE, titulo: "   " });

    expect(res.statusCode).toBe(400);
  });

  it("rechaza con 400 un título de 256 caracteres (frontera máximo + 1)", async () => {
    const { res } = await validarProducto({ ...PRODUCTO_BASE, titulo: "A".repeat(256) });

    expect(res.statusCode).toBe(400);
  });

  it("acepta un título de 255 caracteres exactos (frontera máximo)", async () => {
    const { completed } = await validarProducto({ ...PRODUCTO_BASE, titulo: "A".repeat(255) });

    expect(completed).toBe(true);
  });

  it("rechaza con 400 si productoId del body no coincide con el id de la ruta", async () => {
    const { res } = await validarProducto({ ...PRODUCTO_BASE, productoId: 9 }, { id: "5" });

    expect(res.statusCode).toBe(400);
  });

  it.each([
    { archivoid: 3 },
    { archivoId: 3 },
    { archivoid: null },
    { archivoId: null },
  ])("acepta archivoid/archivoId válido u opcional (%p)", async (campo) => {
    const { completed } = await validarProducto({ ...PRODUCTO_BASE, ...campo });

    expect(completed).toBe(true);
  });

  it.each([
    { archivoid: 0 },
    { archivoId: 0 },
    { archivoId: -2 },
    { archivoId: "abc" },
  ])("rechaza con 400 un archivoid/archivoId inválido (%p)", async (campo) => {
    const { res } = await validarProducto({ ...PRODUCTO_BASE, ...campo });

    expect(res.statusCode).toBe(400);
  });
});

describe("rateLimit.middleware (transición de estados y fronteras)", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    { windowMs: 0, maxRequests: 10, maxEntries: 10 },
    { windowMs: 1000, maxRequests: -1, maxEntries: 10 },
    { windowMs: 1000, maxRequests: 1.5, maxEntries: 10 },
    { windowMs: 1000, maxRequests: 10, maxEntries: Number.NaN },
  ])("lanza error ante configuración inválida %p", (opciones) => {
    expect(() => createRateLimiter(opciones)).toThrow(/entero positivo seguro/i);
  });

  it("permite solicitudes hasta alcanzar maxRequests", () => {
    const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2 });
    const next1 = jest.fn();
    const next2 = jest.fn();

    limiter(createMockReq({ ip: "192.168.1.10" }), createMockRes(), next1);
    limiter(createMockReq({ ip: "192.168.1.10" }), createMockRes(), next2);

    expect(next1).toHaveBeenCalledWith();
    expect(next2).toHaveBeenCalledWith();
  });

  it("bloquea con 429 y header Retry-After al superar maxRequests", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
    const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2 });
    const res = createMockRes();
    const next = jest.fn();

    limiter(createMockReq({ ip: "192.168.1.10" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "192.168.1.10" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "192.168.1.10" }), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 429 });
    expect(Number(res.getHeader("Retry-After"))).toBeGreaterThanOrEqual(1);
  });

  it("reinicia el contador cuando expira la ventana windowMs", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
    const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 1 });
    const next = jest.fn();

    limiter(createMockReq({ ip: "192.168.1.10" }), createMockRes(), jest.fn());
    jest.advanceTimersByTime(1001);
    limiter(createMockReq({ ip: "192.168.1.10" }), createMockRes(), next);

    expect(next).toHaveBeenCalledWith();
  });

  it("rechaza con 429 una nueva IP cuando la memoria alcanza maxEntries", () => {
    const limiter = createRateLimiter({ windowMs: 5000, maxRequests: 1, maxEntries: 2 });
    const res = createMockRes();
    const next = jest.fn();

    limiter(createMockReq({ ip: "10.0.0.1" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "10.0.0.2" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "10.0.0.3" }), res, next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 429 });
    expect(Number(res.getHeader("Retry-After"))).toBeGreaterThanOrEqual(1);
  });

  it("conserva el contador de IPs activas sin expulsarlas al alcanzar maxEntries", () => {
    const limiter = createRateLimiter({ windowMs: 5000, maxRequests: 1, maxEntries: 2 });
    const next = jest.fn();

    limiter(createMockReq({ ip: "10.0.0.1" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "10.0.0.2" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "10.0.0.3" }), createMockRes(), jest.fn());
    limiter(createMockReq({ ip: "10.0.0.1" }), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 429 });
  });
});

describe("upload.middleware — validateRealImage (B4)", () => {
  const crearArchivoTemp = (bytes) => {
    const ruta = path.join(os.tmpdir(), `jest-img-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`);
    fs.writeFileSync(ruta, bytes);
    return ruta;
  };

  it("acepta un archivo cuya cabecera coincide con magic bytes JPEG (FF D8 FF)", () => {
    const ruta = crearArchivoTemp(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
    const next = jest.fn();

    try {
      validateRealImage(createMockReq({ file: { path: ruta } }), createMockRes(), next);

      expect(next).toHaveBeenCalledWith();
      expect(fs.existsSync(ruta)).toBe(true);
    } finally {
      if (fs.existsSync(ruta)) fs.unlinkSync(ruta);
    }
  });

  it("rechaza con 400 un archivo falso disfrazado de .jpg y lo elimina del disco", () => {
    const ruta = crearArchivoTemp(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    const next = jest.fn();

    validateRealImage(createMockReq({ file: { path: ruta } }), createMockRes(), next);

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(fs.existsSync(ruta)).toBe(false);
  });
});
