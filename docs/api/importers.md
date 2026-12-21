# Importers

One file, at most 256 KiB, becomes a draft. Nothing in it is run, fetched or
followed, and nothing imported is `VERIFIED` or `OBSERVED`.

| Format | Parser | Reads | Links it makes | Secrets | Details |
| --- | --- | --- | --- | --- | --- |
| `COMPOSE` | `compose-1.0.0` | Services, ports, replicas, networks, volumes | `depends_on` and references in settings, inferred | Environment values are not kept | [notes](compose-import.md) |
| `KUBERNETES` | `kubernetes-1.0.0` | Workloads, Services, Ingresses, replicas, exposure | Routing, and references between workloads, inferred | Secret values are not read | [notes](kubernetes-import.md) |
| `TERRAFORM` | `terraform-1.0.0` | A listed set of AWS, Google and Azure resources | One resource naming another, inferred | Only a few literal settings are kept | [notes](other-imports.md) |
| `AWS` | `aws-1.0.0` | AWS CLI listings merged into one JSON file | Nothing: components only | Identifiers, types, regions and a few settings; no addresses, endpoints or tag values but Name | [notes](other-imports.md) |
| `OPENAPI` | `openapi-1.0.0` | One API description | To an identity provider, when a scheme names one | Only counts, names and hosts are kept | [notes](other-imports.md) |
| `CANONICAL` | `canonical-1.0.0` | The platform's own model as JSON | As written | **Descriptions and properties are kept** | [notes](other-imports.md) |

No importer covers a whole format. Check the draft and its warnings before
publishing: what is not read is not analysed.
