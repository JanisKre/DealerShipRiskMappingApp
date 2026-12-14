import { setEgressEnforced } from "./egress";

// Unit tests send requests to made-up hosts through a stubbed fetch. The
// host check of the HTTP service is off for them; its own tests
// (http.service.test.ts, egress.test.ts) switch it on.
setEgressEnforced(false);
