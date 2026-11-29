const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".jpg", ".jpeg"];
const JPEG_MAGIC_BYTES = Buffer.from([0xff, 0xd8, 0xff]);

const createValidationError = (message) => {
  const validationError = new Error(message);
  validationError.statusCode = 400;
  return validationError;
};

const hasJpegSignature = (filePath) => {
  let fileDescriptor;
  try {
    const fileHeaderBuffer = Buffer.alloc(JPEG_MAGIC_BYTES.length);
    fileDescriptor = fs.openSync(filePath, "r");

    const bytesRead = fs.readSync(fileDescriptor, fileHeaderBuffer, {
      offset: 0,
      length: JPEG_MAGIC_BYTES.length,
      position: 0,
    });

    return (
      bytesRead === JPEG_MAGIC_BYTES.length &&
      fileHeaderBuffer.equals(JPEG_MAGIC_BYTES)
    );
  } finally {
    if (fileDescriptor !== undefined) {
      fs.closeSync(fileDescriptor);
    }
  }
};

const removeFile = (filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

const imageFilter = (req, file, callback) => {
  const fileExtension = path.extname(file.originalname).toLowerCase();
  const isValidMimeType = file.mimetype === "image/jpeg";
  const isValidExtension = ALLOWED_EXTENSIONS.includes(fileExtension);

  if (isValidMimeType && isValidExtension) {
    callback(null, true);
  } else {
    callback(
      createValidationError("Only JPG or JPEG images are allowed."),
      false
    );
  }
};

const storage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, "uploads/"),
  filename: (req, file, callback) =>
    callback(null, `${crypto.randomUUID()}.jpg`),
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
  if (!req.file) {
    return next();
  }

  try {
    if (!hasJpegSignature(req.file.path)) {
      removeFile(req.file.path);
      return next(
        createValidationError("The uploaded file is not a valid JPEG image.")
      );
    }

    next();
  } catch (error) {
    removeFile(req.file.path);
    next(createValidationError("Failed to verify the uploaded image file."));
  }
};

module.exports = {
  upload,
  validateRealImage,
};