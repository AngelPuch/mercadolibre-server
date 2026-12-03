const path = require("path");

module.exports = {
  apps: [
    {
      name: "mercadolibre-server",
      script: "index.js",
      cwd: path.resolve(__dirname, "..", ".."),
      instances: 1,
      autorestart: true,
      watch: false,
      env_production: {
        NODE_ENV: "production",
        SERVER_HOST: "127.0.0.1",
      },
    },
  ],
};
