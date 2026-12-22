# Deployment operator's guide

This document is for the operator of a MindSprout server. It travels inside the bundle as `DEPLOY.md`, so the operator needs nothing else to read it. Every command it names is a command of the bundle or of the server.

## What the bundle contains

The bundle is one file, `mindsprout-<tag>.tar`, with its checksum file `mindsprout-<tag>.tar.sha256` beside it. It was written on the development machine from a committed tree; `<tag>` is the first 12 characters of that commit. Its top-level entries are these and no other:

| Entry                                            | What                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| `deploy`, `lib/`                                 | the command that runs each step on the server, and the shell files it reads |
| `images.tar`                                     | the three images of the stack: the app, Postgres and Caddy                  |
| `compose.yaml`, `compose.http.yaml`, `Caddyfile` | the stack files                                                             |
| `MANIFEST`                                       | the tag, the three image references and the SHA-256 of `images.tar`         |
| `DEPLOY.md`                                      | this document                                                               |

`MANIFEST` is five lines of `NAME=value`, in this order:

```text
TAG=<tag>
APP_IMAGE=mindsprout-app:<tag>
DB_IMAGE=mindsprout-postgres:sha256-<64 hexadecimal characters>
PROXY_IMAGE=mindsprout-caddy:sha256-<64 hexadecimal characters>
IMAGES_SHA256=<64 hexadecimal characters>
```

The two pinned references name the official Postgres and Caddy images by their digests, under a local tag, so the server never asks a registry for an image. The bundle holds no secret, no key and no setting of a server: those are never carried in it. The application travels as its built image inside `images.tar`, and that image includes source text of the application in its server source maps, so handle the bundle as you would the application's code.

## What the server needs

- Linux on amd64 (`uname -m` prints `x86_64`).
- A POSIX shell with the usual core utilities, `tar` and `sha256sum` among them.
- `curl`.
- Docker Engine with the compose plugin, usable by the operator's user without `sudo`: run as that user, `docker version` exits 0 and prints a `Server:` section, and `docker compose version` prints a version.

The server needs no Node.js, no package manager, no git and no copy of the repository. The commands of the bundle download nothing: they need no internet access and no image registry, because the images are in the bundle.

## Check the bundle against its checksum file

Before unpacking, check the bundle in the directory that holds both files:

```sh
sha256sum -c mindsprout-<tag>.tar.sha256
```

The checksum file is one line, the SHA-256 of the bundle followed by its file name, so the bundle keeps the name it was written with. The check prints `mindsprout-<tag>.tar: OK` and exits 0 when the bundle is intact. Any other output or a non-zero exit status means the bundle is not the file that was written: do not unpack it, and fetch both files again.

## Known Limitations

- Before the deployment on site, nothing has proven these on a production server: the host itself; serving on ports 80 and 443 without the `LISTEN` setting, with HTTP redirected to HTTPS and a host name or an IP address as the site address; and the intranet model endpoint.
- Nothing backs up the database between deployments: there is no scheduled copy and no off-site copy. A failure of the server's disk loses the data, and every copy kept on that disk with it.
- The checksum file shows damage in transit; it is not a signature. The two files travel together, so whoever can change the bundle on the way can change its checksum file too.
- The images are built for linux/amd64 only.
