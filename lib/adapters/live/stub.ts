// T0 scaffold helper: a port whose every method throws until its owner replaces the feature file.
// Phase C deletes this file once no feature file imports it.
export function stubPort<T extends object>(owner: string): T {
  return new Proxy({} as T, {
    // Symbols and `then` stay undefined so tooling and `await` do not mistake the stub for a thenable.
    get: (_target, method) => typeof method === 'symbol' || method === 'then'
      ? undefined
      : () => { throw new Error(`not implemented: ${method} owned by ${owner}`); },
  });
}
