const fs = require("fs");
const path = require("path");

const getProductionDialectOptions = () => {
  if (process.env.NODE_ENV !== "production") {
    return undefined;
  }

  const caPath = process.env.DB_SSL_CA;
  if (!caPath || !caPath.trim()) {
    return undefined;
  }

  const resolvedCaPath = path.resolve(caPath.trim());
  return {
    ssl: {
      ca: fs.readFileSync(resolvedCaPath),
      rejectUnauthorized: true,
    },
  };
};

module.exports = {
  development: {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    dialect: "mysql",
  },
  test: {
    username: process.env.TEST_DB_USER,
    password: process.env.TEST_DB_PASSWORD,
    database: process.env.TEST_DB_DATABASE,
    host: process.env.TEST_DB_HOST,
    port: process.env.TEST_DB_PORT,
    dialect: "mysql",
  },
  production: {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    dialect: "mysql",
    dialectOptions: getProductionDialectOptions(),
    logging: false,
  },
};
