/** @type {import("jest").Config} */
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/acceptance/**/*.test.ts"],
  transform: { "^.+\\.tsx?$": "@swc/jest" },
  globalSetup: "<rootDir>/tests/acceptance/setup.ts",
  // Password checks are slow on purpose, and some tests make several.
  testTimeout: 20000,
};
