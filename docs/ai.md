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
- The model has 25 seconds; a slow machine or large model will time out.

**Not verified:** tested against a stand-in server only, not a real model.
