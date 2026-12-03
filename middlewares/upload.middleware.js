const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".jpg", ".jpeg"];
const JPEG_MAGIC_BYTES = Buffer.from([0xff, 0xd8, 0xff]);

const crearErrorValidacion = (mensaje) => {
  const error = new Error(mensaje);
  error.statusCode = 400;
  return error;
};

const tieneFirmaJpeg = (rutaArchivo) => {
  let fd;
  try {
    const encabezado = Buffer.alloc(JPEG_MAGIC_BYTES.length);
    fd = fs.openSync(rutaArchivo, "r");
    const bytesLeidos = fs.readSync(fd, encabezado, {
      offset: 0,
      length: JPEG_MAGIC_BYTES.length,
      position: 0,
    });
    return (
      bytesLeidos === JPEG_MAGIC_BYTES.length &&
      encabezado.equals(JPEG_MAGIC_BYTES)
    );
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
};

const eliminarArchivo = (rutaArchivo) => {
  if (rutaArchivo && fs.existsSync(rutaArchivo)) {
    fs.unlinkSync(rutaArchivo);
  }
};

const imageFilter = (req, file, cb) => {
  const extension = path.extname(file.originalname).toLowerCase();
  const mimeValido = file.mimetype === "image/jpeg";
  const extensionValida = ALLOWED_EXTENSIONS.includes(extension);

  if (mimeValido && extensionValida) {
    cb(null, true);
  } else {
    cb(
      crearErrorValidacion(
        "Solo se permiten imágenes con extensión JPG o JPEG.",
      ),
      false,
    );
  }
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdirSync("uploads", { recursive: true });
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.jpg`),
});

const upload = multer({
  storage,
  fileFilter: imageFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
});

const validateRealImage = (req, res, next) => {
  if (!req.file) return next();

  try {
    if (!tieneFirmaJpeg(req.file.path)) {
      eliminarArchivo(req.file.path);
      return next(
        crearErrorValidacion("El archivo subido no es una imagen JPEG válida."),
      );
    }
    next();
  } catch (error) {
    eliminarArchivo(req.file.path);
    next(crearErrorValidacion("No se pudo verificar la imagen subida."));
  }
};

module.exports = {
  upload,
  validateRealImage,
};
