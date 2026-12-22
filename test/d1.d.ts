// The few D1 types the server code the tests import names (the tests type-check with Node's types, not Workers'):
// translate.test.ts runs server/translate.ts on node:sqlite behind a stand-in with these calls.
interface D1Result<T = unknown> {
  results: T[];
  meta: { changes: number };
}
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}
