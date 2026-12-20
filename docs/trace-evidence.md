# Runtime evidence from traces

`POST /api/v1/versions/:id/trace-evidence` with `{ "content": "<OTLP/JSON>" }`,
or **Add trace evidence** on a version. At most 256 KiB and 5000 spans. This is a
file upload: there is no collector endpoint.

- A span whose parent belongs to another `service.name` is a call between them.
- A client or producer span with no such child is a call to `peer.service`,
  `server.address` or `db.system`.
- Service names are matched to component names, ignoring case. A name that two
  components share matches neither.
- A matched dependency gets an `OBSERVATION` record that supports it, with call
  and error counts and the period. The same file adds nothing twice.
- Only names, counts and times are read. Span names and other attributes are not
  kept.

The model is not changed and nothing becomes verified by itself. A dependency
absent from a trace proves nothing: sampling, quiet periods and uninstrumented
services all hide calls. The file is what the uploader says it is; its origin is
not checked.
