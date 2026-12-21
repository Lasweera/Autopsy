import {
  DEPENDENCY_EDGE_TYPES,
  findDependencyCycles,
  type ArchitectureGraph,
  type ArchitectureNode,
  type Criticality,
  type NodeType,
  type VerificationStatus,
} from '@autopsy/domain';
import {
  failureImpact,
  indexDependencies,
  type DependencyIndex,
  type Impact,
} from './graph.js';

/** Raise this whenever a change can alter what the same graph produces. */
export const RULESET_VERSION = '1.4.0';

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
    ...attackPaths(index),
    ...ids.flatMap((id) => sharedDependency(index, id, config)),
    ...findDependencyCycles(graph).map((cycle) =>
      dependencyCycle(index, cycle),
    ),
    ...weakLinks(index),
    ...zoneCrossings(index),
    ...regionCrossings(index),
    ...singleRegion(index),
    ...ids.flatMap((id) => exposedStore(index, id)),
    ...ids.flatMap((id) => externalWithoutFallback(index, id)),
    ...ids.flatMap((id) => noRecoveryPath(index, id)),
    ...unconnected(index),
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

/** Components that hold state or credentials. */
const STORES = new Set<NodeType>([
  'DATABASE',
  'CACHE',
  'MESSAGE_QUEUE',
  'EVENT_BUS',
  'SECRET_STORE',
]);
const EXTERNAL = new Set<NodeType>(['EXTERNAL_API', 'PAYMENT_PROVIDER']);

/** For a finding that rests on a component's own fields, not on a link. */
const DECLARED_FIELDS = {
  value: STATUS_CONFIDENCE.DECLARED,
  reason: 'Set by what the architecture declares about the component.',
};

const zone = (node: ArchitectureNode) =>
  typeof node.properties.trustZone === 'string'
    ? node.properties.trustZone.trim()
    : '';

/** A dependency from one trust zone into another, or out of every zone. */
function zoneCrossings(index: DependencyIndex): Finding[] {
  return [...index.edges.values()]
    .filter((e) => DEPENDENCY_EDGE_TYPES.has(e.type))
    .flatMap((e) => {
      const from = index.nodes.get(e.sourceNodeId)!;
      const to = index.nodes.get(e.targetNodeId)!;
      if (zone(from) === zone(to)) return [];
      const high = [from, to].some((n) => important(n.criticality));
      const where = (n: ArchitectureNode) => zone(n) || 'no zone';
      return [
        finding(index, {
          ruleId: 'AA-TRUST-001',
          key: `AA-TRUST-001:${e.id}`,
          severity: high ? 'MEDIUM' : 'LOW',
          severityRationale: high
            ? 'It touches a high-criticality component.'
            : 'Only lower-criticality components are involved.',
          title: `Crosses a trust boundary: ${from.name} to ${to.name}`,
          summary: `${from.name} (${where(from)}) depends on ${to.name} (${where(to)}).`,
          nodeIds: [from.id, to.id],
          edgeIds: [e.id],
          assumptions: ['The trust zones are as modelled.'],
          confidence: confidenceFrom(index, [e.id]),
          limitations: [
            MODEL_LIMIT,
            'A crossing is not a weakness by itself. Controls on the link are not modelled.',
          ],
          recommendations: [
            'Check that the link is authenticated, authorised and encrypted.',
          ],
        }),
      ];
    });
}

const region = (node: ArchitectureNode) =>
  typeof node.properties.region === 'string'
    ? node.properties.region.trim()
    : '';

/** A synchronous call between components that declare different regions. */
function regionCrossings(index: DependencyIndex): Finding[] {
  return [...index.edges.values()]
    .filter((e) => e.type === 'SYNC_DEPENDENCY' || e.type === 'DATA_ACCESS')
    .flatMap((e) => {
      const from = index.nodes.get(e.sourceNodeId)!;
      const to = index.nodes.get(e.targetNodeId)!;
      const [a, b] = [region(from), region(to)];
      // A component with no region says nothing, so it is not a crossing.
      if (!a || !b || a === b) return [];
      const high = [from, to].some((n) => important(n.criticality));
      return [
        finding(index, {
          ruleId: 'AA-REGION-001',
          key: `AA-REGION-001:${e.id}`,
          severity: high ? 'MEDIUM' : 'LOW',
          severityRationale: high
            ? 'It touches a high-criticality component.'
            : 'Only lower-criticality components are involved.',
          title: `Synchronous call across regions: ${from.name} to ${to.name}`,
          summary: `${from.name} (${a}) calls ${to.name} (${b}) and waits for the answer, so each call pays the distance and either region's trouble reaches the other.`,
          nodeIds: [from.id, to.id],
          edgeIds: [e.id],
          assumptions: ['The regions are as the components declare them.'],
          confidence: confidenceFrom(index, [e.id]),
          limitations: [
            MODEL_LIMIT,
            'Latency between the regions is not known, and a cached or retried call may soften it.',
          ],
          recommendations: [
            'Keep the call inside one region, or make it asynchronous, or decide what the caller does when the other region is slow or down.',
          ],
        }),
      ];
    });
}

/** Every important component with a declared region sits in the same one. */
function singleRegion(index: DependencyIndex): Finding[] {
  const important_ = [...index.nodes.values()].filter(
    (n) => important(n.criticality) && region(n),
  );
  const regions = new Set(important_.map(region));
  if (regions.size !== 1 || important_.length < 2) return [];
  const [only] = [...regions];
  const ids = important_.map((n) => n.id).sort();
  const critical = important_.some((n) => n.criticality === 'CRITICAL');
  return [
    finding(index, {
      ruleId: 'AA-REGION-002',
      key: 'AA-REGION-002',
      severity: critical ? 'HIGH' : 'MEDIUM',
      severityRationale: critical
        ? 'A critical component shares its region with the rest.'
        : 'Several high-criticality components share one region.',
      title: `Every important component is in one region: ${only}`,
      summary: `${names(index, ids)} all declare region ${only}, so one regional outage would take them together.`,
      nodeIds: ids,
      edgeIds: [],
      assumptions: [
        'Components with no declared region are not counted.',
        'Availability zones inside the region are not modelled.',
      ],
      confidence: DECLARED_FIELDS,
      limitations: [MODEL_LIMIT],
      recommendations: [
        'Decide whether a second region is worth it for the most important components, and test the failover. Try a scenario that fails the whole region.',
      ],
    }),
  ];
}

function exposedStore(index: DependencyIndex, id: string): Finding[] {
  const node = index.nodes.get(id)!;
  const exposure = node.properties.publishedPorts ?? node.properties.exposedBy;
  if (!STORES.has(node.type) || !exposure) return [];
  return [
    finding(index, {
      ruleId: 'AA-EXPOSED-001',
      key: `AA-EXPOSED-001:${id}`,
      severity: 'HIGH',
      severityRationale: 'It holds data or credentials.',
      title: `Data store reachable from outside: ${node.name}`,
      summary: `${node.name} declares an exposed interface: ${String(exposure)}.`,
      nodeIds: [id],
      edgeIds: [],
      assumptions: [
        'No firewall or network policy outside the model blocks it.',
      ],
      confidence: DECLARED_FIELDS,
      limitations: [
        MODEL_LIMIT,
        'A published port may be bound to one machine only.',
      ],
      recommendations: [
        'Remove the published port unless it is needed, or restrict who can reach it.',
      ],
    }),
  ];
}

/**
 * A hypothesis, not a proven attack: from a component exposed outside, along
 * dependencies, to a store. The shortest path to each store is reported once.
 */
function attackPaths(index: DependencyIndex): Finding[] {
  const exposed = [...index.nodes.values()]
    .filter((n) => n.properties.publishedPorts ?? n.properties.exposedBy)
    .map((n) => n.id)
    .sort();
  const edges = [...index.edges.values()]
    .filter((e) => DEPENDENCY_EDGE_TYPES.has(e.type))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  // Breadth first from every exposed component at once, so paths are shortest.
  const reached = new Map<string, { nodes: string[]; edges: string[] }>(
    exposed.map((id) => [id, { nodes: [id], edges: [] }]),
  );
  const queue = [...exposed];
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i];
    const path = reached.get(from)!;
    for (const e of edges) {
      const to =
        e.sourceNodeId === from
          ? e.targetNodeId
          : e.direction === 'BIDIRECTIONAL' && e.targetNodeId === from
            ? e.sourceNodeId
            : undefined;
      if (!to || reached.has(to)) continue;
      reached.set(to, {
        nodes: [...path.nodes, to],
        edges: [...path.edges, e.id],
      });
      queue.push(to);
    }
  }
  return [...reached]
    .filter(
      ([id, path]) =>
        path.edges.length && STORES.has(index.nodes.get(id)!.type),
    )
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, path]) => {
      const target = index.nodes.get(id)!;
      const high = important(target.criticality);
      return finding(index, {
        ruleId: 'AA-PATH-001',
        key: `AA-PATH-001:${id}`,
        severity: high ? 'HIGH' : 'MEDIUM',
        severityRationale: high
          ? 'The store at the end is marked important.'
          : 'The store at the end is of lower criticality.',
        title: `Possible path from outside to ${target.name}`,
        summary: `${path.nodes.map((n) => index.nodes.get(n)!.name).join(' → ')}. The first is exposed; each depends on the next.`,
        nodeIds: path.nodes,
        edgeIds: path.edges,
        assumptions: [
          'Someone who controls a component can use what it depends on.',
        ],
        confidence: confidenceFrom(index, path.edges),
        limitations: [
          MODEL_LIMIT,
          'A hypothesis. Authentication, authorisation and input checks on the way are not modelled.',
        ],
        recommendations: [
          'Check what each step may do with the next, and reduce it to what is needed.',
        ],
      });
    });
}

function externalWithoutFallback(
  index: DependencyIndex,
  id: string,
): Finding[] {
  const node = index.nodes.get(id)!;
  if (!EXTERNAL.has(node.type)) return [];
  const edges = [...index.edges.values()].filter(
    (e) =>
      e.targetNodeId === id &&
      e.type === 'SYNC_DEPENDENCY' &&
      important(index.nodes.get(e.sourceNodeId)!.criticality) &&
      ![...index.edges.values()].some(
        (r) =>
          r.type === 'RECOVERS_THROUGH' && r.sourceNodeId === e.sourceNodeId,
      ),
  );
  if (!edges.length) return [];
  const callers = unique(edges.map((e) => e.sourceNodeId));
  const edgeIds = unique(edges.map((e) => e.id));
  return [
    finding(index, {
      ruleId: 'AA-EXTERNAL-001',
      key: `AA-EXTERNAL-001:${id}`,
      severity: 'MEDIUM',
      severityRationale: 'An important component waits on a third party.',
      title: `No fallback for ${node.name}`,
      summary: `${names(index, callers)} call(s) ${node.name} synchronously and declare no recovery path.`,
      nodeIds: [id, ...callers],
      edgeIds,
      assumptions: ['No fallback exists unless modelled.'],
      confidence: confidenceFrom(index, edgeIds),
      limitations: [MODEL_LIMIT],
      recommendations: [
        'Decide what happens when it is slow or unavailable: queue, cache, second provider or a clear failure.',
      ],
    }),
  ];
}

function noRecoveryPath(index: DependencyIndex, id: string): Finding[] {
  const node = index.nodes.get(id)!;
  if (!STORES.has(node.type) || !important(node.criticality)) return [];
  const covered =
    Number(node.properties.replicas) > 1 ||
    node.properties.standby === true ||
    [...index.edges.values()].some(
      (e) =>
        (e.type === 'REPLICATES_TO' &&
          (e.sourceNodeId === id || e.targetNodeId === id)) ||
        (e.type === 'RECOVERS_THROUGH' && e.sourceNodeId === id),
    );
  if (covered) return [];
  return [
    finding(index, {
      ruleId: 'AA-RECOVERY-001',
      key: `AA-RECOVERY-001:${id}`,
      severity: node.criticality === 'CRITICAL' ? 'HIGH' : 'MEDIUM',
      severityRationale: 'It holds state and is marked important.',
      title: `No declared recovery path: ${node.name}`,
      summary: `${node.name} declares no replica, standby, replication or recovery link.`,
      nodeIds: [id],
      edgeIds: [],
      assumptions: ['Backups and failover outside the model are not counted.'],
      confidence: DECLARED_FIELDS,
      limitations: [MODEL_LIMIT],
      recommendations: [
        'Model how it recovers, and record evidence that recovery was tested.',
      ],
    }),
  ];
}

/** One finding for all of them: an import can leave many unlinked. */
function unconnected(index: DependencyIndex): Finding[] {
  const linked = new Set(
    [...index.edges.values()].flatMap((e) => [e.sourceNodeId, e.targetNodeId]),
  );
  const alone = [...index.nodes.keys()].filter((id) => !linked.has(id)).sort();
  if (!alone.length || index.nodes.size < 2) return [];
  return [
    finding(index, {
      ruleId: 'AA-ISOLATED-001',
      key: 'AA-ISOLATED-001',
      severity: 'LOW',
      severityRationale: 'The model may be incomplete.',
      title: `${alone.length} component(s) with no relationships`,
      summary: `Nothing is modelled to or from: ${names(index, alone)}.`,
      nodeIds: alone,
      edgeIds: [],
      assumptions: [],
      confidence: {
        value: 1,
        reason: 'A fact about the model, not about the running system.',
      },
      limitations: [MODEL_LIMIT],
      recommendations: [
        'Add the missing relationships, or remove what does not belong.',
      ],
    }),
  ];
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
