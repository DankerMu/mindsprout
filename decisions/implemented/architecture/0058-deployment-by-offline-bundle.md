---
id: 0058
title: Deployment by offline bundle
kind: architecture
status: implemented
date: 2026-12-12
---

# Deployment by offline bundle

## Problem

MindSprout has never been deployed. TECH §2 and README name Vercel with a hosted Postgres; no `Dockerfile` exists. In the Stage 1 grill (2026-12-11) and the decisions of 2026-12-12 the owner fixed the target: production is one amd64 server on the company intranet with no internet access, and no agent that works from the development machine can reach it. Agents of the development machine deploy to the owner's VPS, the acceptance server, instead. M6 delivers what production is deployed from on site: "交付给agent使用的离线部署镜像和文档".

## Decision

- **Two environments.**
  - Production is the intranet server. It has no internet access, and no agent of the development machine reaches it. It is deployed on site, from the bundle, by the operator's document. Its platform AI is the intranet model, supplied on site.
  - The acceptance server is the owner's VPS, reached through an SSH tunnel only. Its SSH alias and its address appear in no committed file, issue or pull request; they live in the ignored target file `deploy/target.conf`. Its platform AI is DMXAPI, which is not used in production.
- **The stack.** One Docker Compose project in the deployment directory (`/opt/mindsprout` unless `DEPLOY_DIR` names another), three services:
  - `app`: the MindSprout image, `next start` on port 3000, not published;
  - `db`: Postgres 16, not published, data in a named volume;
  - `proxy`: Caddy, the only service that publishes ports, serving HTTPS with `tls internal` (its own local CA) and no HSTS header.
  - Where Caddy listens is the setting `LISTEN` of the secrets file: absent, ports 80 and 443 on every interface, with a redirect to HTTPS (production); `loopback:<port>`, HTTPS on `127.0.0.1:<port>` and nothing else (the acceptance server).
- **The image.** One `Dockerfile` for `linux/amd64` on Ubuntu 24.04, the one Linux base the native package is qualified on. The image is `mindsprout-app:<tag>`, the tag being the first 12 characters of its commit; a build refuses a dirty working tree. The image holds an environment check that runs `loadEnv` and prints the names of invalid fields and no value. Postgres and Caddy are the official images, pinned by digest in `deploy/compose.yaml`.
- **The offline bundle is the one way to deploy, on the acceptance server as in production.**
  - `mindsprout-<tag>.tar` holds the bundle command `deploy` with its shell files, the three images (`images.tar`), the stack files as committed, a `MANIFEST` with the tag, the image references and the SHA-256 of `images.tar`, and the operator's document as `DEPLOY.md`. It holds no secrets file, no target file, no key, no `.git` and no source.
  - A server needs amd64 Linux, a POSIX shell, `curl`, and Docker Engine with the compose plugin usable without `sudo`; no Node, pnpm, git, repository or network. The server never resolves a registry reference: every service has `pull_policy: never` and names a local tag.
  - The bundle commands (`preflight`, `secrets init | set | list`, `load`, `up`, `status`, `ca`) run on the server and are the only implementation of every step. On the acceptance server the `pnpm deploy:*` wrappers run them over SSH and add nothing; nothing deploys by another path, so a bundle that deployed the acceptance server is known to work.
  - A tag is bundled once. The bundle the owner accepts on the acceptance server, and no rebuilt one, is handed over with its checksum file for production.
- **Database.** The owner role migrates; the app connects as `mindsprout_app`. Every deployment that migrates is preceded by a `pg_dump` in `backups/` under the deployment directory, the newest 5 kept, except the first, whose database is empty. Migrations run forward only; `up` refuses an image older than the schema, and going back across a migration is a restore the owner does by hand.
- **Amends** TECH §2, which no longer names Vercel, and PRD §8, where under the default below M6's acceptance is the accepted deployment on the acceptance server and the handed-over bundle, not a public launch. It supersedes and amends no decision record.

## Alternatives considered

- **Vercel with a hosted database (TECH §2):** rejected; production has no internet access and its data stays on the intranet.
- **A second deployment path for the acceptance server:** rejected; then the acceptance server would not prove the path production takes.
- **Naming images by registry digest on the server:** rejected; production has no network to pull from, and `docker load` restores a tag in every image store but a digest reference only in some.

## Consequences

- **M7 proposal.** [0074](../../proposed/architecture/0074-isolated-document-conversion.md) would package isolated conversion in the app image while keeping this offline bundle and its three services.
- Production is deployed unseen: no agent of the development machine can watch or fix it. What only production exercises (its host, `LISTEN` absent with the HTTP redirect, its intranet model endpoint) is listed under the operator's document's Known Limitations.
- Every client trusts Caddy's CA once or clicks through a warning; `ca` prints the root certificate.
- A disk failure loses everything since the last dump, and the dumps sit on the same disk; scheduled backups are not built ([decision 0061](../process/0061-login-throttling-ci-deployment-backups-and-metrics-not-built.md)).
- What an agent may do on either server is [decision 0059](../process/0059-agent-deployment-authorisation-and-secrets-file.md); SSRF on both is [decision 0060](0060-ssrf-protection-not-built.md).
- TECH §2 and README are edited by the change that carries this record; PRD §8's 验收 cell is edited when this record is implemented.

## Defaults for the owner's ruling

The owner rules on this default when accepting the record. Where the ruling differs, this record states the ruling before its pull request merges.

- **M6 closes on the accepted acceptance deployment and the hand-over of its bundle, not on a production deployment.** Production is deployed on site after M6, from that bundle, by the operator's document.
