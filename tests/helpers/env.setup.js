process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "clave-secreta-pruebas-unitarias-jest-256bits";
