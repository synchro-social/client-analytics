// Offline loader for test/posts-live.js: the Supabase client is the one the test puts on globalThis.__db.
import { register } from 'node:module';
const stub = 'data:text/javascript,' + encodeURIComponent('export const createClient = () => globalThis.__db;');
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { return s.startsWith('npm:@supabase/supabase-js') ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : next(s, c); }`), import.meta.url);
