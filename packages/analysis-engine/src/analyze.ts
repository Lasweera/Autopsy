import {
  findDependencyCycles,
  type ArchitectureGraph,
  type Criticality,
  type VerificationStatus,
} from '@autopsy/domain';
import {
  failureImpact,
  indexDependencies,
  type DependencyIndex,
  type Impact,
} from './graph.js';

/** Raise this whenever a change can alter what the same graph produces. */
export const RULESET_VERSION = '1.1.0';

export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface AnalysisConfig {
  /** Direct dependents needed before a component counts as shared. */
  sharedDependencyMinimum: number;
}
export const DEFAULT_CONFIG: AnalysisConfig = { sharedDependencyMinimum: 2 };

export interface Evidence {
  edgeId: string;
  verificationStatus: VerificationStatus;
  sourceType: 'MANUAL' | 'IMPORT';
  sourceReference?: string;
  statedConfidence?: { value: number; reason: string };
}

export interface Finding {
  ruleId: string;
  ruleVersion: number;
  /** The same finding keeps the same key from one run to the next. */
  key: string;
  severity: Severity;
  severityRationale: string;
  title: string;
  summary: string;
  nodeIds: string[];
  edgeIds: string[];
  paths: Impact[];
  evidence: Evidence[];
  assumptions: string[];
  confidence: { value: number; reason: string };
  limitations: string[];
  recommendations: string[];
}

/** Used when a link states no confidence of its own. */
const STATUS_CONFIDENCE: Record<VerificationStatus, number> = {
  VERIFIED: 0.9,
  OBSERVED: 0.9,
  DECLARED: 0.7,
  INFERRED: 0.4,
  UNVERIFIED: 0.2,
};

const MODEL_LIMIT =
  'Based on the modelled relationships only. Unmodelled components, fallbacks and runtime behaviour are not considered.';
const PROPAGATION_LIMIT =
  'Failure does not propagate over routing, network, replication, shared-resource, trust or recovery relationships.';

const important = (c: Criticality) => c === 'HIGH' || c === 'CRITICAL';

/** Deterministic: the same graph and configuration give the same findings. */
export function analyze(
  graph: ArchitectureGraph,
  config: AnalysisConfig = DEFAULT_CONFIG,
): Finding[] {
  const index = indexDependencies(graph);
  const ids = [...index.nodes.keys()].sort();
  const findings = [
    ...ids.flatMap((id) => singlePointOfFailure(index, id)),
    ...ids.flatMap((id) => sharedDependency(index, id, config)),
    ...findDependencyCycles(graph).map((cycle) =>
      dependencyCycle(index, cycle),
    ),
    ...weakLinks(index),
  ];
  return findings.sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

function singlePointOfFailure(index: DependencyIndex, id: string): Finding[] {
  const node = index.nodes.get(id)!;
  const paths = failureImpact(index, id);
  const lost = paths.filter((p) => p.effect === 'UNAVAILABLE');
  const lostNodes = lost.map((p) => index.nodes.get(p.nodeId)!);
  const matters =
    lost.length >= 2 ||
    important(node.criticality) ||
    lostNodes.some((n) => important(n.criticality));
  if (!lost.length || !matters) return [];

  // Severity follows the most critical component involved, failed or affected.
  const involved = (c: Criticality) =>
    node.criticality === c || lostNodes.some((n) => n.criticality === c);
  const [severity, severityRationale]: [Severity, string] = involved('CRITICAL')
    ? ['CRITICAL', 'A critical component is involved.']
    : involved('HIGH')
      ? ['HIGH', 'A high-criticality component is involved.']
      : ['MEDIUM', 'Several components may become unavailable.'];

  const assumptions = [
    'Each dependency is required: no fallback exists unless modelled.',
    ...fallbackNotes(index, lost),
  ];
  const replicas = Number(node.properties.replicas);
  const replicated = replicas > 1;
  if (replicated) {
    assumptions.push(
      `${node.name} declares ${replicas} replicas. Whether they fail independently is not known.`,
    );
  }

  const edgeIds = unique(lost.flatMap((p) => p.pathEdgeIds));
  const confidence = confidenceFrom(index, edgeIds);
  if (replicated) {
    confidence.value = round(confidence.value / 2);
    confidence.reason += ' Halved because replicas are declared.';
  }
  return [
    finding(index, {
      ruleId: 'AA-SPOF-001',
      key: `AA-SPOF-001:${id}`,
      severity,
      severityRationale,
      title: `Potential single point of failure: ${node.name}`,
      summary: `If ${node.name} fails, ${lost.length} component(s) may become unavailable: ${names(
        index,
        lost.map((p) => p.nodeId),
      )}.`,
      nodeIds: [id, ...lost.map((p) => p.nodeId)],
      edgeIds,
      paths,
      assumptions,
      confidence,
      limitations: [MODEL_LIMIT, PROPAGATION_LIMIT],
      recommendations: [
        'Confirm each listed dependency is required at runtime.',
        `Consider redundancy or a fallback for ${node.name}.`,
      ],
    }),
  ];
}

function sharedDependency(
  index: DependencyIndex,
  id: string,
  { sharedDependencyMinimum }: AnalysisConfig,
): Finding[] {
  const direct = index.dependents.get(id) ?? [];
  const dependents = unique(direct.map((d) => d.nodeId));
  if (dependents.length < sharedDependencyMinimum) return [];
  const node = index.nodes.get(id)!;
  const high = dependents.some((d) =>
    important(index.nodes.get(d)!.criticality),
  );
  const edgeIds = unique(direct.map((d) => d.edge.id));
  return [
    finding(index, {
      ruleId: 'AA-SHARED-001',
      key: `AA-SHARED-001:${id}`,
      severity: high ? 'MEDIUM' : 'LOW',
      severityRationale: high
        ? 'A high-criticality component shares it.'
        : 'Only lower-criticality components share it.',
      title: `Shared dependency: ${node.name}`,
      summary: `${dependents.length} components depend directly on ${node.name}: ${names(index, dependents)}.`,
      nodeIds: [id, ...dependents],
      edgeIds,
      assumptions: [],
      confidence: confidenceFrom(index, edgeIds),
      limitations: [MODEL_LIMIT],
      recommendations: [
        'Check whether these components are meant to share a failure domain.',
      ],
    }),
  ];
}

function dependencyCycle(index: DependencyIndex, cycle: string[]): Finding {
  const members = new Set(cycle);
  const edgeIds = unique(
    cycle.flatMap((id) =>
      (index.dependents.get(id) ?? [])
        .filter((d) => members.has(d.nodeId))
        .map((d) => d.edge.id),
    ),
  );
  return finding(index, {
    ruleId: 'AA-CYCLE-001',
    key: `AA-CYCLE-001:${cycle.join(',')}`,
    severity: 'MEDIUM',
    severityRationale: 'Cycles can block startup and recovery.',
    title: `Dependency cycle between ${cycle.length} components`,
    summary: `These depend on each other: ${names(index, cycle)}.`,
    nodeIds: cycle,
    edgeIds,
    assumptions: [],
    confidence: confidenceFrom(index, edgeIds),
    limitations: [MODEL_LIMIT],
    recommendations: ['Check whether any link in the cycle is optional.'],
  });
}

/** Links that important conclusions rest on but that nothing supports well. */
function weakLinks(index: DependencyIndex): Finding[] {
  const links = new Map(
    [...index.dependents.values()].flat().map((d) => [d.edge.id, d.edge]),
  );
  return [...links.values()]
    .filter(
      (e) =>
        (e.verificationStatus === 'INFERRED' ||
          e.verificationStatus === 'UNVERIFIED') &&
        [e.sourceNodeId, e.targetNodeId].some((id) =>
          important(index.nodes.get(id)!.criticality),
        ),
    )
    .map((e) =>
      finding(index, {
        ruleId: 'AA-EVIDENCE-001',
        key: `AA-EVIDENCE-001:${e.id}`,
        severity: 'MEDIUM',
        severityRationale: 'It touches a high-criticality component.',
        title: `Unconfirmed dependency: ${names(index, [e.sourceNodeId])} on ${names(index, [e.targetNodeId])}`,
        summary: `This relationship is ${e.verificationStatus}. Findings that rely on it may be wrong.`,
        nodeIds: [e.sourceNodeId, e.targetNodeId],
        edgeIds: [e.id],
        assumptions: ['The relationship exists as modelled.'],
        confidence: confidenceFrom(index, [e.id]),
        limitations: [MODEL_LIMIT],
        recommendations: ['Verify the relationship and record the evidence.'],
      }),
    );
}

type Draft = Omit<Finding, 'ruleVersion' | 'evidence' | 'paths'> & {
  paths?: Impact[];
};

function finding(index: DependencyIndex, draft: Draft): Finding {
  return {
    ...draft,
    ruleVersion: 1,
    paths: draft.paths ?? [],
    evidence: draft.edgeIds.map((edgeId) => {
      const edge = index.edges.get(edgeId)!;
      return {
        edgeId,
        verificationStatus: edge.verificationStatus,
        sourceType: edge.provenance.sourceType,
        sourceReference: edge.provenance.sourceReference,
        statedConfidence: edge.confidence,
      };
    }),
  };
}

function confidenceFrom(index: DependencyIndex, edgeIds: string[]) {
  const scored = edgeIds.map((id) => {
    const edge = index.edges.get(id)!;
    return {
      edge,
      value:
        edge.confidence?.value ?? STATUS_CONFIDENCE[edge.verificationStatus],
    };
  });
  const low = scored.reduce((a, b) => (b.value < a.value ? b : a));
  const basis = low.edge.confidence
    ? `its stated confidence (${low.edge.confidence.reason})`
    : `its ${low.edge.verificationStatus} status`;
  return {
    value: round(low.value),
    reason: `Set by the least supported relationship (${names(index, [low.edge.sourceNodeId])} → ${names(index, [low.edge.targetNodeId])}), from ${basis}.`,
  };
}

/** A declared recovery path is noted, never assumed to work. */
function fallbackNotes(index: DependencyIndex, impacted: Impact[]) {
  const recovering = new Set(
    [...index.edges.values()]
      .filter((e) => e.type === 'RECOVERS_THROUGH')
      .map((e) => e.sourceNodeId),
  );
  return impacted
    .filter((p) => recovering.has(p.nodeId))
    .map(
      (p) =>
        `${names(index, [p.nodeId])} declares a recovery path. Its effect is not modelled.`,
    );
}

const round = (value: number) => Math.round(value * 100) / 100;
const unique = (values: string[]) => [...new Set(values)].sort();
const names = (index: DependencyIndex, ids: string[]) =>
  ids.map((id) => index.nodes.get(id)!.name).join(', ');
