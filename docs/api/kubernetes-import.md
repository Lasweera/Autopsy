# Kubernetes import

`POST /api/v1/projects/:id/imports` with
`{ "format": "KUBERNETES", "fileName": "app.yaml", "content": "..." }`.
One file, which may hold several documents or a `kind: List`. The result is a
draft. Parser version: `kubernetes-1.0.0`.

## What is imported

| Object | Becomes |
| --- | --- |
| `apps/v1` Deployment, StatefulSet | A node. Its type is guessed from the first recognised image, else `CONTAINER`. |
| `replicas`, image, container ports, namespace | Node properties |
| Names of environment variables, Secrets and ConfigMaps used | Node properties. Values are never read. |
| `v1` Service | `services` and `exposedBy` properties on the workloads its selector matches |
| `networking.k8s.io/v1` Ingress | A `GATEWAY` node with declared `ROUTES_TO` links to those workloads |
| PersistentVolumeClaim used by a workload | An `OTHER` node and a declared `DATA_ACCESS` link |
| `volumeClaimTemplates` with one replica | The same, one volume |

## What is not

- **Manifests do not say which workload calls which, so no dependency between
  workloads is made.** Add those links in the editor before investigating, or
  findings and failure impact will be close to empty.
- `ROUTES_TO` is not a dependency in the analysis: losing a workload is not
  reported as affecting the Ingress in front of it.
- Secrets and ConfigMaps are not nodes, so sharing one is not a finding.
- Volume claim templates with several replicas are not modelled.
- DaemonSets, Jobs, CronJobs, autoscalers, network policies and every other
  kind are reported as skipped, as are other API versions. Probes, resources,
  init containers and other fields are reported as not imported.
- Helm charts and Kustomize overlays are not rendered. Import their output.
- Criticality is always `MEDIUM`. Set it before investigating.

## Limits and handling

256 KiB, 1000 documents, 500 workloads, 2000 links, 50 alias expansions a
document, 5 seconds and 128 MB in a separate thread. Nothing is applied or
fetched and annotations are not read. The file is not stored.

A secret written somewhere other than the places above (an image reference or an
object name, say) would be imported as written.

Try it with [`fixtures/fintech/kubernetes.yaml`](../../fixtures/fintech/kubernetes.yaml).
