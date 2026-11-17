// In-memory stand-in for the one Supabase client call hiring-automation's capture makes:
// it records every rpc call in globalThis.__RPC_CALLS and answers like the database function.
export function createClient() {
  return {
    async rpc(name, args) {
      (globalThis.__RPC_CALLS = globalThis.__RPC_CALLS || []).push({ name, args });
      return { data: [{ application_id: '00000000-0000-4000-8000-000000000001', created: true, application_status: 'new' }], error: null };
    },
  };
}
