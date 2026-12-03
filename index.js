const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const app = express();
app.disable("x-powered-by");

dotenv.config();

const corsOptions = {
  origin: ["http://localhost:8080", "http://localhost:8081"],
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
app.use("/swagger", swaggerUi.serve, swaggerUi.setup(swaggerFile));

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

app.listen(process.env.SERVER_PORT, () => {
  console.log(
    `Aplicación de ejemplo escuchando en el puerto ${process.env.SERVER_PORT}`,
  );
});
