/** @type {import("jest").Config} */
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/unit/**/*.test.ts"],
  transform: { "^.+\\.tsx?$": "@swc/jest" },
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
};
