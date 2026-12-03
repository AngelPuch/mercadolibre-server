const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const app = express();
app.disable("x-powered-by");

dotenv.config();

if (process.env.TRUST_PROXY) {
  app.set("trust proxy", process.env.TRUST_PROXY);
}

const defaultOrigins = ["http://localhost:8080", "http://localhost:8081"];
const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
  : defaultOrigins;

const corsOptions = {
  origin: allowedOrigins,
  methods: "GET,PUT,POST,DELETE",
  exposedHeaders: ["Set-Authorization", "Retry-After"],
};
app.use(cors(corsOptions));

// Esta ruta aplica sus parsers de 8 KiB antes de los parsers generales.
app.use("/api/registro", require("./routes/registro.routes"));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

const swaggerUi = require("swagger-ui-express");
const swaggerFile = require("./swagger-output.json");
app.use("/swagger", swaggerUi.serve, (req, res, next) => {
  const dynamicSwagger = {
    ...swaggerFile,
    host: req.get("host"),
    schemes: [req.protocol],
  };
  swaggerUi.setup(dynamicSwagger)(req, res, next);
});

app.use(require("./middlewares/bitacora.middleware"));

app.use("/api/categorias", require("./routes/categorias.routes"));
app.use("/api/productos", require("./routes/productos.routes"));
app.use("/api/usuarios", require("./routes/usuarios.routes"));
app.use("/api/roles", require("./routes/roles.routes"));
app.use("/api/auth", require("./routes/auth.routes"));
app.use("/api/carrito", require("./routes/carrito.routes"));
app.use("/api/pedidos", require("./routes/pedidos.routes"));
app.use("/api/archivos", require("./routes/archivos.routes"));
app.use("/api/bitacora", require("./routes/bitacora.routes"));
app.get("/*splat", (req, res) => res.status(404).send("Recurso no encontrado"));

const errorhandler = require("./middlewares/errorhandler.middleware");
app.use(errorhandler);

const serverPort = Number(process.env.SERVER_PORT) || 3000;
const serverHost =
  process.env.SERVER_HOST ||
  (process.env.NODE_ENV === "production" ? "127.0.0.1" : undefined);

const onListen = () => {
  console.log(
    `Aplicación de ejemplo escuchando en ${serverHost || "0.0.0.0"}:${serverPort}`,
  );
};

if (serverHost) {
  app.listen(serverPort, serverHost, onListen);
} else {
  app.listen(serverPort, onListen);
}
