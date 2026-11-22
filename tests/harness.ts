/**
 * Tiny zero-dependency test harness for the v1.1 migration suite.
 *
 * The project deliberately ships no test framework and no @types/node; tests
 * compile with `tsconfig.test.json` to CommonJS and run under plain node.
 */

export interface TestCase {
  name: string;
  /** Async cases are awaited, so real offline audio can be rendered. */
  fn: () => void | Promise<void>;
}

const cases: TestCase[] = [];

export function test(name: string, fn: () => void): void {
  cases.push({ name, fn });
}

export function equal<T>(actual: T, expected: T, message: string): void {
  if (deepEqual(actual, expected)) return;
  throw new Error(
    `${message}\n    expected: ${preview(expected)}\n    received: ${preview(actual)}`,
  );
}

export function notEqual<T>(actual: T, expected: T, message: string): void {
  if (!deepEqual(actual, expected)) return;
  throw new Error(`${message}\n    both values were ${preview(actual)}`);
}

export function ok(value: unknown, message: string): void {
  if (value) return;
  throw new Error(`${message}\n    received: ${preview(value)}`);
}

export function throws(fn: () => void, message: string): void {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error(`${message}\n    expected the call to throw, but it returned`);
}

function preview(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  try {
    const text = JSON.stringify(value);
    return text && text.length > 400 ? `${text.slice(0, 400)}…` : String(text);
  } catch {
    return String(value);
  }
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'number' && typeof b === 'number') {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((entry, index) => deepEqual(entry, b[index]));
  }

  const aKeys = Object.keys(a as Record<string, unknown>);
  const bKeys = Object.keys(b as Record<string, unknown>);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(b, key) &&
      deepEqual(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
      ),
  );
}

declare const process: {
  exitCode?: number;
  stdout: { write(text: string): void };
};

interface VersionStats {
  passed: number;
  failed: number;
}

/**
 * Run every registered case in order and report a per-version summary.
 * Cases whose name starts with `[V1.0]` (and so on) are grouped, so the
 * verifier can print a real pass/fail line for every roadmap version.
 */
export async function run(): Promise<number> {
  let failed = 0;
  const versions = new Map<string, VersionStats>();

  for (const entry of cases) {
    const version = /^\[V(\d+\.\d+)\]/.exec(entry.name)?.[1];
    const stats = version
      ? versions.get(version) ?? { passed: 0, failed: 0 }
      : null;
    if (version && stats) versions.set(version, stats);

    try {
      await entry.fn();
      process.stdout.write(`  ✓ ${entry.name}\n`);
      if (stats) stats.passed += 1;
    } catch (error) {
      failed += 1;
      if (stats) stats.failed += 1;
      process.stdout.write(`  ✗ ${entry.name}\n`);
      process.stdout.write(`    ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }

  process.stdout.write(
    `\n${cases.length - failed}/${cases.length} checks passed${failed > 0 ? ` — ${failed} failed` : ''}\n`,
  );

  for (const [version, stats] of versions) {
    const total = stats.passed + stats.failed;
    process.stdout.write(
      `VERSION ${version} ${stats.failed === 0 ? 'PASS' : 'FAIL'} ${stats.passed}/${total}\n`,
    );
  }

  process.exitCode = failed > 0 ? 1 : 0;
  return failed;
}
