# Local AI explanations

Off by default. With `AI_URL` and `AI_MODEL` set to a local
[Ollama](https://ollama.com), a finding gets **Explain in plain words**.

```
AI_URL=http://127.0.0.1:11434
AI_MODEL=<a model you have pulled>
```

- Loopback addresses only, so architecture data stays on the machine.
- Sent: the finding's text and the names, types and criticality of its
  components. Not sent: descriptions, properties, sources or other findings.
- The model has no tools. Its answer changes no finding, evidence or model.
- The answer must be JSON of a fixed shape and cite only IDs that were sent;
  otherwise it is dropped. This ties it to records, not to the truth.
- Each answer is stored with the model, prompt version and prompt hash.
- An answer can be wrong or be steered by text in a component name. It is shown
  apart from the finding and labelled.
- The model has 90 seconds, and is kept loaded for 30 minutes.

## Running it

```
docker compose --profile ai up -d
docker compose --profile ai exec ollama ollama pull llama3.2:3b
```

With an NVIDIA card, add `-f docker-compose.yml -f docker-compose.gpu.yml`
before `--profile`.

## Tried with a real model

2026-12-21, `llama3.2:3b` on a laptop with a GTX 1050 (4 GB), five findings of
five different rules:

- All answers had the required shape and cited sent IDs.
- With the card: 10 to 17 seconds each once loaded; loading took 18 seconds.
- On the processor alone every request passed 25 seconds.
- Some answers said things the finding did not, such as that only less critical
  components should share a database. Read them as a gloss, not as analysis.

The model is under Meta's Llama 3.2 licence.
