# ADR-001: Modular monolith with framework-free domain packages

Status: Accepted
Date: 2026-12-20

**Context.** One developer, local-first, with analysis logic that must be testable and reusable by a worker later.

**Decision.** One NestJS API with a module per area. Domain rules live in `packages/*`, which import no framework, database or UI code.

**Options considered.** Microservices (operational cost with no measured need); domain logic inside NestJS services (hard to test and share).

**Consequences.** One deployable now. A worker can import the same packages.

**Security implications.** One trust boundary to protect, with the access check in one service.

**Revisit when** a part needs to scale or be isolated separately, such as the experiment runner.
