/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  moduleNameMapper: {
    '^@config/(.*)$': '<rootDir>/src/config/$1',
    '^@proxy/(.*)$': '<rootDir>/src/proxy/$1',
    '^@cache/(.*)$': '<rootDir>/src/cache/$1',
    '^@scraper/(.*)$': '<rootDir>/src/scraper/$1',
    '^@llm/(.*)$': '<rootDir>/src/llm/$1',
    '^@storage/(.*)$': '<rootDir>/src/storage/$1',
    '^@utils/(.*)$': '<rootDir>/src/utils/$1',
  },
  collectCoverageFrom: ['src/**/*.ts'],
  coverageDirectory: 'coverage',
};
