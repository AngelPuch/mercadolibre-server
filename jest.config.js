module.exports = {
  testEnvironment: "node",
  setupFiles: ["<rootDir>/tests/helpers/env.setup.js"],
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  clearMocks: true,
  collectCoverageFrom: [
    "controllers/**/*.js",
    "middlewares/**/*.js",
    "services/**/*.js",
    "validators/**/*.js",
  ],
  coverageReporters: ["text", "lcov"],
};
