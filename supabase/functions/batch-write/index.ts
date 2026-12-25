import { handleB4Write } from "../_shared/b4-write.ts";
import { withStaffPass } from "../_shared/staff-pass.ts";

Deno.serve(withStaffPass((req: Request) => handleB4Write(req, {
  table: "batches",
  rpc: "batch_write",
  entity: "batch",
})));
