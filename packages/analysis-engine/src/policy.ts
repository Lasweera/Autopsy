import {
  DEPENDENCY_EDGE_TYPES,
  type ArchitectureGraph,
  type NodeType,
} from '@autopsy/domain';
import type { Finding, Severity } from './analyze.js';

/** What a project requires of its own architecture. Data, never code. */
export type PolicyRule =
  | { kind: 'FORBIDDEN_DEPENDENCY'; fromType: NodeType; toType: NodeType }
  | { kind: 'REQUIRED_PROPERTY'; nodeType: NodeType; property: string }
  | { kind: 'MINIMUM_REPLICAS'; nodeType: NodeType; minimum: number };

export interface Policy {
  id: string;
  name: string;
  severity: Severity;
  rule: PolicyRule;
}

interface Breach {
  subject: string;
  summary: string;
  nodeIds: string[];
  edgeIds: string[];
}

function breaches(graph: ArchitectureGraph, rule: PolicyRule): Breach[] {
  if (rule.kind === 'FORBIDDEN_DEPENDENCY') {
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
    return graph.edges
      .filter((e) => DEPENDENCY_EDGE_TYPES.has(e.type))
      .flatMap((e) => {
        const from = nodes.get(e.sourceNodeId)!;
        const to = nodes.get(e.targetNodeId)!;
        if (from.type !== rule.fromType || to.type !== rule.toType) return [];
        return {
          subject: e.id,
          summary: `${from.name} depends on ${to.name}.`,
          nodeIds: [from.id, to.id],
          edgeIds: [e.id],
        };
      });
  }
  return graph.nodes
    .filter((n) => n.type === rule.nodeType)
    .flatMap((n) => {
      let summary: string;
      if (rule.kind === 'REQUIRED_PROPERTY') {
        const value = n.properties[rule.property];
        if (value !== undefined && value !== null && value !== '') return [];
        summary = `${n.name} states no ${rule.property}.`;
      } else {
        const replicas = n.properties.replicas;
        if (typeof replicas === 'number' && replicas >= rule.minimum) return [];
        summary = `${n.name} does not declare ${rule.minimum} or more replicas.`;
      }
      return { subject: n.id, summary, nodeIds: [n.id], edgeIds: [] };
    });
}

/** Findings for every breach, in an order that does not depend on the input. */
export function evaluatePolicies(
  graph: ArchitectureGraph,
  policies: Policy[],
): Finding[] {
  return policies
    .flatMap((policy) =>
      breaches(graph, policy.rule).map((b): Finding => ({
        ruleId: 'AA-POLICY-001',
        ruleVersion: 1,
        key: `AA-POLICY-001:${policy.id}:${b.subject}`,
        severity: policy.severity,
        severityRationale: 'Set by the project policy.',
        title: `Breaks a policy: ${policy.name}`,
        summary: b.summary,
        nodeIds: b.nodeIds,
        edgeIds: b.edgeIds,
        paths: [],
        evidence: [],
        assumptions: ['The architecture is as modelled.'],
        confidence: {
          value: 0.7,
          reason: 'Set by what the architecture declares.',
        },
        limitations: [
          'Checks the model only, not what is configured or running.',
        ],
        recommendations: [
          'Change the design, or retire the policy if it no longer applies.',
        ],
      })),
    )
    .sort((a, b) => (a.key < b.key ? -1 : 1));
}
