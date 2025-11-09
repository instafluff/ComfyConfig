module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/*.test.ts"],
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.js$": "$1"
  },
  transform: {
    "^.+\\.(ts|tsx)$": [
      "ts-jest",
      {
        useESM: false,
        tsconfig: {
          module: "CommonJS",
          target: "ES2022",
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
          moduleResolution: "Node",
          strict: true
        }
      }
    ]
  }
};
