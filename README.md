# Architecture Autopsy

Describe how a system is built, and Architecture Autopsy tells you where it is
likely to break, why, and what the failure would take down with it.

You give it an architecture, either a file you already have (Docker Compose,
Kubernetes, Terraform, OpenAPI, AWS CLI output) or a diagram you draw in the
app. It then checks it, using fixed rules rather than guesswork, for structural risks such as
single points of failure, shared dependencies, risky trust boundaries and
missing redundancy. Every finding shows the evidence behind it, so you can
check it yourself.

![Findings for the sample project](docs/images/finding.png)

| Home                                                        | Graph                                             |
| ----------------------------------------------------------- | ------------------------------------------------- |
| ![Projects and recent investigations](docs/images/home.png) | ![The sample architecture](docs/images/graph.png) |

**Free to run.** Everything runs on your own computer. No paid service, no
cloud account, no API key. Licence: [MIT](LICENSE).

## What you can do with it

- **Import or draw** an architecture, review the draft, then publish it. Published
  versions never change, so results can always be traced back.
- **Run an investigation** to get findings ranked by severity, with the
  components and relationships behind each one.
- **See the blast radius.** Pick a component and see everything that fails with it.
- **Try what-if scenarios** (for example, add a standby database) and compare
  before and after. Results are labelled as simulated.
- **Keep the reasoning:** record evidence, assumptions and decisions, and review
  a decision later against what has changed.
- **Compare versions** and check drift, and get an availability estimate.
- **Add your own policy rules** for your team.
- **Back a dependency with traces** from your running system, sent by a token.
- **Export reports** as Markdown or PDF.
- **Optional:** a local AI model can explain findings in plain language, and an
  experiments feature can measure a dependency on stand-in services. Both are off
  by default.

## What you need

| Requirement                                                       | Version     | Why                            |
| ----------------------------------------------------------------- | ----------- | ------------------------------ |
| [Node.js](https://nodejs.org)                                     | 24 or newer | the server and analysis engine |
| [Flutter](https://docs.flutter.dev/get-started/install)           | 3.44        | the web app                    |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | any recent  | runs the PostgreSQL database   |
| [Chrome](https://www.google.com/chrome/) or Edge                  | any recent  | to open the web app            |
| [Git](https://git-scm.com)                                        | any         | to download the project        |

Roughly 3 GB of free disk space and 4 GB of memory. Works on Windows, macOS
and Linux. The commands below are for PowerShell; on macOS or Linux use the same
commands, except the copy step (`cp .env.example .env`).

Check your tools first:

```powershell
node --version
```

```powershell
flutter --version
```

```powershell
docker --version
```

## Install and run

You need two terminals. Do steps 1 to 3 once.

**1. Get the project**

```powershell
git clone https://github.com/Lasweera/Autopsy.git
```

```powershell
cd Autopsy
```

The newest work is on the `develop` branch:

```powershell
git checkout develop
```

**2. Create your settings file.** Copy the example, then choose a database
password.

```powershell
Copy-Item .env.example .env
```

Open `.env` in any text editor and replace **both** `replace_me` values (one in
`POSTGRES_PASSWORD`, one inside `DATABASE_URL`) with the **same** password. Use
letters and numbers only. Keep `.env` private; it is never uploaded to git.

**3. Install, start the database and prepare it**

```powershell
npm ci
```

```powershell
npm run db:up
```

```powershell
npm run db:generate
```

```powershell
npm run db:deploy
```

**4. Start the server** (terminal 1; leave it running)

```powershell
npm run start:dev
```

Check it at <http://127.0.0.1:3100/api/v1/health/ready>, which should say the
database is reachable.

**5. Start the web app** (terminal 2; leave it running)

```powershell
cd apps/frontend
```

```powershell
flutter run -d chrome --web-port 5200
```

The first start takes a few minutes. Chrome opens the app on
<http://localhost:5200>. Keep the port at 5200: the server only accepts
requests from that address.

**Next time:** run `npm run db:up`, then steps 4 and 5. To stop, press `Ctrl+C`
in both terminals and run `npm run db:down`. Your data stays in the database
volume.

## Your first result in five minutes

1. Open <http://localhost:5200> and **create an account** (any email and a
   password of your choice; it stays on your computer).
2. **Create a project.**
3. Choose **Import Compose file**, then **Use the sample**. Read the warnings:
   they say what the importer could and could not understand.
4. Set the `ledger-db` component to **Critical** and **publish** the version.
5. Press **Run investigation**. Findings appear, most severe first.
6. Open the single point of failure and choose **Show on graph** to see which
   components fail with it.
7. Open **What-if scenarios**, add a standby to `ledger-db`, and compare.

More example inputs are in [`fixtures/fintech`](fixtures/fintech): the same
fictional company as Compose, Kubernetes, Terraform, OpenAPI, AWS inventory and a
model file. All data is made up.

Reloading the page signs you out; sign in again.

## Getting results out

| What           | Where                                                                             |
| -------------- | --------------------------------------------------------------------------------- |
| Findings       | The investigation screen: each has its evidence, severity and affected components |
| Failure impact | **Impact** on a component, or **Show on graph** from a finding                    |
| Report         | The investigation's report: copy it as Markdown, or save it in the project        |
| PDF            | A saved report, **Download PDF**                                                  |
| Raw data       | Every screen has an API behind it; see [openapi.json](docs/api/openapi.json)      |

## How to read a result

- A finding comes from a named rule. [analysis-rules.md](docs/analysis-rules.md)
  lists each rule and what triggers it.
- **No finding does not mean safe.** The result is only as good as the model you
  gave it.
- **Attack paths are hypotheses.** Controls along the way are not modelled.
- Anything simulated or estimated is labelled as such.
- The tool never invents a finding. If an AI explanation is switched on, it only
  rewords an existing finding and is shown separately.

## Optional features

| Feature                                       | How to switch it on                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Plain-language explanations                   | Run a local model ([ai.md](docs/ai.md)): `docker compose --profile ai up -d`, then set `AI_URL` and `AI_MODEL`  |
| Password reset and email confirmation by mail | Set `SMTP_URL`. Without it, codes are written to the server log instead ([runbook](docs/runbook.md))            |
| Trace collector                               | Project, **Trace collector**: make a token, send OTLP/JSON traces ([trace-evidence.md](docs/trace-evidence.md)) |
| PDF in non-Western scripts                    | Set `PDF_FONT` to a TrueType file ([runbook](docs/runbook.md))                                                  |
| Experiments                                   | Set `EXPERIMENTS=on`; needs Docker ([experiments.md](docs/experiments.md))                                      |

Settings go in `.env`; restart the server after changing them.

## If something goes wrong

| Problem                                    | Try                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `docker compose` asks you to set something | `.env` is missing, or `POSTGRES_PASSWORD` is empty                           |
| The server cannot reach the database       | Run `npm run db:up`; check the password is the same in both places in `.env` |
| The web app loads but sign-in fails        | The server is not running, or the web app is not on port 5200                |
| Port already in use                        | Change `PORT` or `POSTGRES_PORT` in `.env`; keep the web app on 5200         |
| `flutter` or `node` not found              | Install it, then open a new terminal                                         |

## For developers

The project is a monorepo: `packages/` holds the domain model, analysis engine
and importers; `apps/backend` is the NestJS server (PostgreSQL through Prisma);
`apps/frontend` is the Flutter web app. The full endpoint list is generated from
the code in [openapi.json](docs/api/openapi.json).

Checks: `npm run format:check`, `lint`, `typecheck`, `test` and `test:e2e` (the
last needs the database and uses a separate `_test` database). In
`apps/frontend`, run `flutter analyze` and `flutter test`. Timing results are in
[performance.md](docs/performance.md).

## More documentation

- [Architecture](docs/architecture.md), [conventions](docs/development/conventions.md) and the [decision records](docs/adr)
- [Analysis rules](docs/analysis-rules.md) and [importers](docs/api/importers.md)
- [Demo path](docs/demo.md), [known limitations](docs/limitations.md), [cost](docs/cost.md)
- [Runbook](docs/runbook.md): operating, backup and restore
- [Threat model](docs/threat-model.md): read it before putting this on a network
- [Screen reader audit script](docs/screen-reader-audit.md)
- [Security policy](SECURITY.md): how to report a vulnerability

## Safety note

It is built to run on your own machine. It is not ready to host on the open
internet; the [threat model](docs/threat-model.md) lists what is missing.
