// The part of Bun's test runner that the tests use. Its full types are in the package @types/bun, which brings the types of all
// of Bun and Node with it. Then the simulation could use them without an error, so the project has none of them.
declare module 'bun:test' {
  /** Its arguments are also writable for cases that are `as const`. */
  type Body<T extends readonly unknown[] = []> = (...values: { -readonly [K in keyof T]: T[K] }) => void | Promise<void>;

  interface Define {
    (name: string, body: Body, timeout?: number): void;
    /** Runs the body for every case. A case that is an array gives the arguments, any other is the only argument. */
    each<T extends readonly [unknown, ...unknown[]]>(cases: readonly T[]): (name: string, body: Body<T>, timeout?: number) => void;
    each<T>(cases: readonly T[]): (name: string, body: Body<[T]>, timeout?: number) => void;
  }

  interface Matchers {
    readonly not: Matchers;
    toBe(expected: unknown): void;
    toBeCloseTo(expected: number, digits?: number): void;
    toBeGreaterThan(least: number): void;
    toBeGreaterThanOrEqual(least: number): void;
    toBeLessThan(most: number): void;
    toBeLessThanOrEqual(most: number): void;
    toBeNaN(): void;
    toBeNull(): void;
    toContain(part: unknown): void;
    toEqual(expected: unknown): void;
    toHaveBeenCalled(): void;
    toHaveBeenCalledOnce(): void;
    toHaveLength(length: number): void;
    toMatch(pattern: string | RegExp): void;
    toMatchObject(part: object): void;
    toThrow(error?: string | RegExp | (new (...values: never[]) => Error)): void;
  }

  export const describe: Define;
  export const it: Define;
  export const expect: {
    (actual: unknown, message?: string): Matchers;
    arrayContaining(parts: readonly unknown[]): unknown;
    closeTo(expected: number, digits?: number): unknown;
    unreachable(message?: string): never;
  };
  /** A function that remembers its calls. */
  export function mock<T extends (...values: never[]) => unknown = () => void>(body?: T): T;
}
