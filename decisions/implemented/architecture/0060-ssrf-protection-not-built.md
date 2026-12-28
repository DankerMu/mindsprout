---
id: 0060
title: SSRF protection is not built
kind: architecture
status: implemented
date: 2026-12-12
---

# SSRF protection is not built

## Problem

A user's provider configuration accepts any HTTP(S) base URL ([decision 0044](../../implemented/architecture/0044-user-supplied-provider-settings.md)). Decisions 0044, [0046](../../implemented/bug-fix/0046-cap-user-provider-response-bytes.md) and [0053](../../implemented/feature/0053-remove-platform-ai-daily-quota.md) make SSRF protection for user base URLs a precondition of the first deployment. Decision 0053 leaves in-app spend control, and [decision 0054](../../implemented/architecture/0054-text-import-ai-mode.md) a fixed character limit on pasted text, to a review at the first deployment. M6 deploys to two environments ([decision 0058](0058-deployment-by-offline-bundle.md)), and in the Stage 1 grill (2026-12-11) the owner decided that SSRF protection is not built, now or later.

## Decision

- **SSRF protection for user base URLs is not built.** This record supersedes the deployment precondition of decisions 0044, 0046 and 0053 as far as that precondition names SSRF protection, and no further.
- **The residual risk, in full:** any signed-in user can make the server send requests to any address the server can reach.
  - In production those addresses are other intranet services. The owner accepts the risk because every user is a colleague on that network.
  - On the acceptance server those addresses are the host's other services and its cloud provider's internal addresses. The owner accepts the risk because only the owner and agents can sign in: the stack listens on loopback and is reached through an SSH tunnel. This acceptance rests on the loopback rule ([decision 0059](../process/0059-agent-deployment-authorisation-and-secrets-file.md)).
- **No revive condition.** This record gives no condition under which SSRF protection is built; that is the owner's decision. A deployment reachable from the internet would expose the risk to outsiders.
- **What stays.**
  - The response byte bound of decision 0046 (8 MiB per 2xx generation response, 64 KiB per non-2xx generation or connection-probe response) stays; it is built.
  - The provider-side spending cap of decision 0053 stays a deployment precondition when the platform key belongs to a metered provider. DMXAPI is a metered provider, so the cap is a precondition of the acceptance server. An intranet model endpoint has no such console; the operator's document asks which case applies.
- **The first-deployment review.** Decision 0053 revives in-app spend control "at the first-deployment review if that cap is not enough", and decision 0054 leaves a fixed character limit on pasted text to the same review. `m6-intranet-release` is that review, and its outcomes are recorded here:
  - **In-app spend control stays not built.** Production's platform AI is an intranet endpoint without metered billing, and the acceptance server's metered key is reachable only by the owner and agents and is capped at the provider. Revive when a metered platform key serves other users and its cap proves insufficient.
  - **A fixed character limit on pasted text stays not built.** The context check and the body bound suffice, as decision 0054 found. Revive when a deployment shows import requests that the two do not bound.

## Alternatives considered

- **Build SSRF protection before deploying, as decisions 0044, 0046 and 0053 require:** rejected by the owner (2026-12-11), now and later.
- **Publish the acceptance server's stack on a non-loopback address:** rejected; the acceptance of the risk there rests on the loopback rule.
- **In-app spend control:** not built; the reasons and revive condition are above.
- **A fixed character limit on pasted text:** not built; the reasons and revive condition are above.

## Consequences

- Any signed-in user can reach whatever the server can reach. In production that is the intranet; on the acceptance server it is the host and its cloud provider's internal addresses, reachable only by the owner and agents.
- The base URL of a user's provider configuration stays unrestricted.
- Decisions 0044, 0046, 0053 and 0054 keep their text; each gets a note that links this record when this record is implemented. The documents that state SSRF protection as a deployment precondition are edited by the change that carries this record.
