import type { SideResult, Simulation } from './scenario.js';

export interface ReportContext {
  scenarioName: string;
  snapshotHash: string;
  createdAt: string;
}

/** A report that can be read without the application. */
export function renderReport(
  simulation: Simulation,
  context: ReportContext,
): string {
  const { names, comparison } = simulation;
  // Names come from users and imported files: keep them from becoming markup.
  const safe = (text: string) =>
    text.replace(/[\r\n]+/g, ' ').replace(/[\\`*_[\]<>|#]/g, '\\$&');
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
