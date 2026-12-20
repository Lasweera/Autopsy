import type { ArchitectureGraph } from '@autopsy/domain';
import type { Finding } from './analyze.js';
import type { SideResult, Simulation } from './scenario.js';

export interface ReportContext {
  scenarioName: string;
  snapshotHash: string;
  createdAt: string;
}

/** Text from users and imported files must not become markup. */
const safe = (text: string) =>
  text.replace(/[\r\n]+/g, ' ').replace(/[\\`*_[\]<>|#]/g, '\\$&');

/** A report that can be read without the application. */
export function renderReport(
  simulation: Simulation,
  context: ReportContext,
): string {
  const { names, comparison } = simulation;
  const name = (id: string) => safe(names[id] ?? id);
  const section = (title: string, lines: string[]) => [
    `## ${title}`,
    '',
    ...(lines.length ? lines.map((l) => `- ${l}`) : ['None.']),
    '',
  ];
  const side = (result: SideResult) => [
    ...result.affected.map(
      (a) =>
        `${name(a.nodeId)}: ${a.outcome} via ${a.pathNodeIds.map(name).join(' → ')} (weakest link ${a.weakestStatus})`,
    ),
    ...(result.backlog
      ? [
          `Backlog of about ${result.backlog.messages} messages` +
            (result.backlog.fullAfterSeconds
              ? `, full after about ${result.backlog.fullAfterSeconds}s`
              : ''),
        ]
      : []),
  ];

  return [
    `# Scenario: ${safe(context.scenarioName)}`,
    '',
    `**${simulation.label}**: a modelled result, not a live test.`,
    '',
    `- Baseline snapshot: ${context.snapshotHash}`,
    `- Ruleset: ${simulation.rulesetVersion}`,
    `- Simulated: ${context.createdAt}`,
    `- Failure: ${safe(simulation.failure)}`,
    '',
    ...section('Changes', simulation.changes.map(safe)),
    ...section('Affected in the baseline', side(simulation.baseline)),
    ...section('Affected in the scenario', side(simulation.scenario)),
    ...section(
      'Findings no longer raised',
      comparison.findingsResolved.map((f) => safe(f.title)),
    ),
    ...section(
      'New findings',
      comparison.findingsAdded.map((f) => safe(f.title)),
    ),
    ...section(
      'Changed findings',
      comparison.findingsChanged.map(
        ({ before, after }) =>
          `${safe(after.title)}: ${before.severity} ${before.confidence.value} → ${after.severity} ${after.confidence.value}`,
      ),
    ),
    ...section('Assumptions', simulation.assumptions),
    ...section('Limitations', simulation.limitations),
  ].join('\n');
}

export interface LedgerEntry {
  elementId: string;
  kind: string;
  stance: string;
  summary: string;
  source?: string | null;
  recordedAt: string;
}

export interface InvestigationReport {
  projectName: string;
  versionNumber: number;
  snapshotHash: string;
  rulesetVersion: string;
  resultHash: string;
  ranAt: string;
  generatedAt: string;
  graph: ArchitectureGraph;
  findings: Finding[];
  evidence: LedgerEntry[];
}

export function renderInvestigationReport(input: InvestigationReport): string {
  const { graph, findings } = input;
  const names = new Map(graph.nodes.map((n) => [n.id, n.name]));
  const name = (id: string) => safe(names.get(id) ?? id);
  const links = new Map(
    graph.edges.map((e) => [
      e.id,
      `${name(e.sourceNodeId)} → ${name(e.targetNodeId)}`,
    ]),
  );
  const list = (title: string, lines: string[]) =>
    lines.length ? [`**${title}**`, '', ...lines.map((l) => `- ${l}`), ''] : [];
  const ledger = (ids: string[]) =>
    input.evidence
      .filter((e) => ids.includes(e.elementId))
      .map(
        (e) =>
          `${links.get(e.elementId) ?? name(e.elementId)}: ${e.stance} (${e.kind}, recorded ${e.recordedAt}) ${safe(e.summary)}` +
          (e.source ? `. Source: ${safe(e.source)}` : ''),
      );

  const finding = (f: Finding, position: number) => [
    `### ${position + 1}. ${safe(f.title)}`,
    '',
    `- Severity: ${f.severity}. ${safe(f.severityRationale)}`,
    `- Analysis confidence: ${Math.round(f.confidence.value * 100)}%. ${safe(f.confidence.reason)}`,
    `- Rule: ${f.ruleId} version ${f.ruleVersion}`,
    '',
    safe(f.summary),
    '',
    ...list(
      'Failure impact',
      f.paths.map(
        (p) =>
          `${name(p.nodeId)} (${p.effect}) via ${p.pathNodeIds.map(name).join(' → ')}; weakest link ${p.weakestStatus}`,
      ),
    ),
    ...list(
      'Basis in the model',
      f.evidence.map(
        (e) =>
          `${links.get(e.edgeId) ?? e.edgeId}: ${e.verificationStatus}` +
          (e.sourceReference ? `, from ${safe(e.sourceReference)}` : ''),
      ),
    ),
    ...list('Recorded evidence', ledger([...f.nodeIds, ...f.edgeIds])),
    ...list('Assumptions', f.assumptions.map(safe)),
    ...list('Limitations', f.limitations.map(safe)),
    ...list('Next steps', f.recommendations.map(safe)),
  ];

  return [
    `# Investigation report: ${safe(input.projectName)}`,
    '',
    'Modelled results from the declared architecture, not a live test. No finding means no rule fired, not that the system is safe.',
    '',
    '## Scope',
    '',
    `- Version ${input.versionNumber}: ${graph.nodes.length} components, ${graph.edges.length} relationships`,
    `- Snapshot: ${input.snapshotHash}`,
    `- Ruleset: ${input.rulesetVersion}`,
    `- Result hash: ${input.resultHash}`,
    `- Investigated: ${input.ranAt}`,
    `- Report generated: ${input.generatedAt}. Evidence is shown as it stood then.`,
    '',
    '## Findings',
    '',
    ...(findings.length ? findings.flatMap(finding) : ['No rule fired.', '']),
    '## Components',
    '',
    ...graph.nodes
      .map((n) => `- ${safe(n.name)}: ${n.type}, criticality ${n.criticality}`)
      .sort(),
    '',
  ].join('\n');
}
