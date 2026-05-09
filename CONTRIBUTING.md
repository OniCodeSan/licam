# Contributing to Aurora Realtime

## Branch strategy

| Branch       | Purpose                                                   |
| ------------ | --------------------------------------------------------- |
| `main`       | Production-ready. Protected. Tagged releases ship from here. |
| `develop`    | Integration branch. All feature/fix work merges here first.  |
| `feature/*`  | Branch off `develop` for new features.                       |
| `fix/*`      | Branch off `develop` (or `main` for hotfixes) for bugfixes. |

Hotfix flow: `fix/...` off `main` → PR back into `main` AND `develop`.

## Commit messages — Conventional Commits

```
<type>(<scope>): <subject>

<body>

<footer>
```

Allowed types:

| Type        | Use for                                                    |
| ----------- | ---------------------------------------------------------- |
| `feat:`     | A new user-facing feature.                                 |
| `fix:`      | A bugfix.                                                  |
| `refactor:` | Code change that neither fixes a bug nor adds a feature.   |
| `chore:`    | Tooling, deps, lint config, etc.                           |
| `docs:`     | Documentation-only changes.                                |
| `infra:`    | Docker, CI, K8s, environment config.                       |
| `test:`     | Adding or fixing tests only.                               |

Optional scope is the package or app name (`feat(api): ...`, `infra(docker): ...`).

Breaking changes: append `!` after the type and add a `BREAKING CHANGE:` footer.

## Code style

- TypeScript strict mode is non-negotiable.
- ESM only — no `require`, no `__dirname`. Use `import.meta.url` patterns when needed.
- One module = one responsibility. If a file grows past ~300 lines, split it.
- Errors: throw a subclass of `AuroraError` from `@aurora/shared` so the API layer can map to a stable HTTP code.

## Local workflow

```bash
cp .env.example .env
make up        # boots the stack
make migrate   # applies Drizzle migrations
make logs SERVICE=api
make down
```
