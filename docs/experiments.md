# Running experiments

Experiments are off by default. They measure one dependency on stand-in
services ([ADR-019](adr/019-experiments-on-stand-ins.md)).

```powershell
docker build -t autopsy-standin:1 docker/standin   # once; the only image used
$env:EXPERIMENTS = 'on'; npm run start:dev          # the API accepts requests
npm run runner -w backend                           # a second process runs approved ones
```

In the app: project, **Experiments**, **Plan an experiment**. The plan lists each
step and what the model predicts. An administrator approves it (someone alone
in their workspace may approve their own, and it is recorded). The runner picks
it up within a second or two. A result shows before and after numbers and
whether they match the model.

Run the runner on a machine you do not mind losing containers on. It uses the
`docker` command of whoever starts it, and removes its own containers and
networks afterwards (`docker ps -a --filter label=autopsy-experiment` should be
empty). Measured on a laptop: about 10 s for a 10-request run.
