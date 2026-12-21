# Security policy

## Reporting a problem

Please report a vulnerability privately, not in a public issue:

1. Open the **Security** tab of this repository.
2. Choose **Report a vulnerability** (GitHub private vulnerability reporting).

Say what you found, how to reproduce it, and what it lets someone do. Do not
include real customer data.

This is a small project maintained by one person. Expect an acknowledgement
within a week, and a fix or a written reply within a month. There is no bounty.

## What counts

Anything that lets one tenant reach another's data, skips a role check,
escapes the experiment sandbox, leaks a secret, or makes the server run
something it should not. [docs/threat-model.md](docs/threat-model.md) lists
what is already considered, and [docs/limitations.md](docs/limitations.md)
lists what is known to be missing.

## Supported versions

Only the latest commit on `main`.
