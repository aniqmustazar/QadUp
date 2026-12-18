// Minimal in-memory stand-in for the Admin Firestore calls the push routes make (doc, where '==', transactions).
type Data = Record<string, unknown>;
interface Ref { id: string; path: string }
interface Query { col: string; filters: [string, unknown][]; where(f: string, op: '==', v: unknown): Query }

export function fakeFirestore() {
  const store = new Map<string, Data>();
  const snap = (ref: Ref) => {
    const data = store.get(ref.path);
    return { id: ref.id, ref, exists: data !== undefined, data: () => data, get: (f: string) => data?.[f] };
  };
  const query = (col: string, filters: [string, unknown][]): Query =>
    ({ col, filters, where: (f, _op, v) => query(col, [...filters, [f, v]]) });
  const db = {
    store,
    collection: (col: string) => ({
      doc: (id: string): Ref => ({ id, path: `${col}/${id}` }),
      where: (f: string, _op: '==', v: unknown) => query(col, [[f, v]]),
    }),
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>, _opts?: unknown): Promise<T> {
      const tx = {
        get: async (target: Ref | Query) => 'path' in target ? snap(target) : {
          docs: [...store.keys()]
            .filter((p) => p.startsWith(`${target.col}/`) && target.filters.every(([f, v]) => store.get(p)![f] === v))
            .map((p) => snap({ id: p.slice(target.col.length + 1), path: p })),
        },
        set: (ref: Ref, data: Data) => { store.set(ref.path, { ...data }); },
        update: (ref: Ref, data: Data) => { store.set(ref.path, { ...store.get(ref.path), ...data }); },
        create: (ref: Ref, data: Data) => {
          if (store.has(ref.path)) throw Object.assign(new Error('already exists'), { code: 6 });
          store.set(ref.path, { ...data });
        },
      };
      return fn(tx);
    },
  };
  return db;
}
