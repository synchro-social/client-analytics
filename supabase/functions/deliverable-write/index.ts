import { handleB4Write } from "../_shared/b4-write.ts";
import { withStaffPass } from "../_shared/staff-pass.ts";

Deno.serve(withStaffPass((req: Request) => handleB4Write(req, {
  table: "deliverables",
  rpc: "deliverable_write",
  entity: "deliverable",
})));
