const { archivo: FileModel } = require("../models");
const fs = require("fs");
const path = require("path");

const UPLOADS_DIRECTORY = path.resolve("uploads");
const fileController = {};

const resolveUploadFilePath = (fileName) => {
  if (!fileName) {
    return null;
  }

  const safeFileName = path.basename(fileName);
  const resolvedFilePath = path.resolve(UPLOADS_DIRECTORY, safeFileName);
  const isInsideUploadsDirectory = resolvedFilePath.startsWith(
    `${UPLOADS_DIRECTORY}${path.sep}`
  );

  return isInsideUploadsDirectory ? resolvedFilePath : null;
};

const removeFile = (filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

fileController.getAll = async function (req, res, next) {
  try {
    const fileRecords = await FileModel.findAll({
      attributes: [["id", "archivoId"], "mime", "indb", "nombre", "size"],
    });
    res.status(200).json(fileRecords);
  } catch (error) {
    next(error);
  }
};

fileController.getDetalle = async function (req, res, next) {
  try {
    const fileRecord = await FileModel.findByPk(req.params.id, {
      attributes: [["id", "archivoId"], "mime", "indb", "nombre", "size"],
    });
    if (fileRecord) {
      return res.status(200).json(fileRecord);
    }
    res.status(404).send();
  } catch (error) {
    next(error);
  }
};

fileController.get = async function (req, res, next) {
  try {
    const fileRecord = await FileModel.findByPk(req.params.id);
    if (!fileRecord) {
      return res.status(404).send();
    }

    let fileContent = fileRecord.datos;
    if (!fileRecord.indb) {
      const storedFilePath = resolveUploadFilePath(fileRecord.nombre);
      if (!storedFilePath || !fs.existsSync(storedFilePath)) {
        return res.status(404).send();
      }
      fileContent = fs.readFileSync(storedFilePath);
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "inline");
    res.status(200).contentType(fileRecord.mime).send(fileContent);
  } catch (error) {
    next(error);
  }
};

fileController.create = async function (req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "File is required." });
    }

    let fileBinaryData = null;
    let isStoredInDatabase = false;

    if (process.env.FILES_IN_BD === "true") {
      const uploadedFilePath = resolveUploadFilePath(req.file.filename);
      fileBinaryData = fs.readFileSync(uploadedFilePath);
      removeFile(uploadedFilePath);
      isStoredInDatabase = true;
    }

    const createdFile = await FileModel.create({
      mime: req.file.mimetype,
      indb: isStoredInDatabase,
      nombre: req.file.filename,
      size: req.file.size,
      datos: fileBinaryData,
    });

    await req.bitacora("archivos.crear", createdFile.id);
    res.status(201).json({
      id: createdFile.id,
      mime: req.file.mimetype,
      indb: isStoredInDatabase,
      nombre: req.file.filename,
    });
  } catch (error) {
    removeFile(req.file?.path);
    next(error);
  }
};

fileController.update = async function (req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "File is required." });
    }

    const fileId = req.params.id;
    const existingFileRecord = await FileModel.findByPk(fileId);
    const uploadedFilePath = resolveUploadFilePath(req.file.filename);

    if (!existingFileRecord) {
      removeFile(uploadedFilePath);
      return res.status(404).send();
    }

    let fileBinaryData = null;
    let isStoredInDatabase = false;

    if (process.env.FILES_IN_BD === "true") {
      fileBinaryData = fs.readFileSync(uploadedFilePath);
      removeFile(uploadedFilePath);
      isStoredInDatabase = true;
    }

    const [updatedRowsCount] = await FileModel.update(
      {
        mime: req.file.mimetype,
        indb: isStoredInDatabase,
        nombre: req.file.filename,
        size: req.file.size,
        datos: fileBinaryData,
      },
      { where: { id: fileId } }
    );

    if (updatedRowsCount === 0) {
      removeFile(uploadedFilePath);
      return res.status(404).send();
    }

    await req.bitacora("archivos.editar", fileId);
    if (!existingFileRecord.indb) {
      const previousFilePath = resolveUploadFilePath(existingFileRecord.nombre);
      removeFile(previousFilePath);
    }

    res.status(204).send();
  } catch (error) {
    removeFile(req.file?.path);
    next(error);
  }
};

fileController.delete = async function (req, res, next) {
  try {
    const fileId = req.params.id;
    const existingFileRecord = await FileModel.findByPk(fileId);

    if (!existingFileRecord) {
      return res.status(404).send();
    }

    const deletedRowsCount = await FileModel.destroy({
      where: { id: fileId },
    });

    if (deletedRowsCount === 1) {
      await req.bitacora("archivos.eliminar", fileId);
      if (!existingFileRecord.indb) {
        const storedFilePath = resolveUploadFilePath(existingFileRecord.nombre);
        removeFile(storedFilePath);
      }
      return res.status(204).send();
    }

    res.status(404).send();
  } catch (error) {
    next(error);
  }
};

module.exports = fileController;