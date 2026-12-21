import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../evidence/trace_screen.dart';
import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../evidence/evidence_screen.dart';
import '../graph/graph_screen.dart';
import '../investigations/impact_dialog.dart';
import '../investigations/investigation_screen.dart';
import '../scenarios/scenarios_screen.dart';
import 'availability_screen.dart';
import 'compare_screen.dart';
import 'drift_screen.dart';

/// Review a draft and publish it, or investigate a published version.
class VersionScreen extends ConsumerStatefulWidget {
  const VersionScreen({
    super.key,
    required this.projectId,
    required this.versionId,
  });

  final String projectId;
  final String versionId;

  @override
  ConsumerState<VersionScreen> createState() => _VersionScreenState();
}

class _VersionScreenState extends ConsumerState<VersionScreen> {
  bool _busy = false;
  Map<String, dynamic>? _job;

  String get _base => '/versions/${widget.versionId}';
  String get _graph => '$_base/graph';
  String get _runs => '$_base/investigations';
  String get _imports => '/projects/${widget.projectId}/imports';

  /// One change at a time, then reload whatever it touched.
  Future<bool> _change(Future<void> Function(ApiClient api) action) async {
    if (_busy) return false;
    final api = ref.read(apiProvider);
    setState(() => _busy = true);
    final ok = await attempt(context, () => action(api));
    if (mounted) {
      ref.invalidate(getProvider(_graph));
      setState(() => _busy = false);
    }
    return ok;
  }

  void _show(Widget screen) =>
      Navigator.push(context, MaterialPageRoute<void>(builder: (_) => screen));

  static const _waiting = {'QUEUED', 'RUNNING'};

  /// Watches a job on its event feed, and asks every so often if that drops.
  Future<Map<String, dynamic>> _follow(
    ApiClient api,
    Map<String, dynamic> job,
  ) async {
    final path = '/jobs/${job['id']}';
    setState(() => _job = job);
    try {
      await for (final event in api.events('$path/events')) {
        if (!mounted || !_waiting.contains(event['status'])) break;
        setState(() => _job = {...job, ...event});
      }
    } on Exception {
      // Asking below gives the same answer, or says why it cannot.
    }
    var latest = await api.get(path) as Map<String, dynamic>;
    while (mounted && _waiting.contains(latest['status'])) {
      setState(() => _job = latest);
      await Future<void>.delayed(const Duration(milliseconds: 700));
      latest = await api.get(path) as Map<String, dynamic>;
    }
    return latest;
  }

  /// Queues the run, then watches it until it is done or cancelled.
  Future<void> _investigate() async {
    String? id;
    await _change((api) async {
      var job =
          await api.post('$_base/investigation-jobs') as Map<String, dynamic>;
      if (_waiting.contains(job['status'])) job = await _follow(api, job);
      if (job['status'] == 'FAILED') {
        throw const ApiException('The investigation failed.');
      }
      id = job['resultId'] as String?;
    });
    if (!mounted) return;
    setState(() => _job = null);
    if (id == null) return;
    ref.invalidate(getProvider(_runs));
    _show(InvestigationScreen(id: id!, versionId: widget.versionId));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Architecture version')),
    body: AsyncView(
      value: ref.watch(getProvider(_graph)),
      onRetry: () => ref.invalidate(getProvider(_graph)),
      builder: (data) => _body(data as Map<String, dynamic>),
    ),
  );

  Widget _body(Map<String, dynamic> graph) {
    final version = graph['version'] as Map<String, dynamic>;
    final draft = version['status'] == 'DRAFT';
    final nodes = (graph['nodes'] as List).cast<Map<String, dynamic>>();
    final edges = (graph['edges'] as List).cast<Map<String, dynamic>>();
    final names = {for (final n in nodes) n['id']: n['name'] as String};
    nodes.sort((a, b) => (a['name'] as String).compareTo(b['name'] as String));

    return PageBody(
      children: [
        Text(
          draft
              ? 'Draft: check types, criticality and links, then publish.'
              : 'Version ${version['number']}, published and read-only.',
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 12),
        if (_job case final job?)
          Card(
            child: ListTile(
              leading: const CircularProgressIndicator(),
              title: Text(
                'Investigation: ${words(job['status']).toLowerCase()}',
              ),
              trailing: TextButton(
                onPressed: () => attempt(
                  context,
                  () => ref.read(apiProvider).post('/jobs/${job['id']}/cancel'),
                ),
                child: const Text('Cancel'),
              ),
            ),
          ),
        Wrap(
          spacing: 12,
          runSpacing: 8,
          children: [
            OutlinedButton.icon(
              icon: const Icon(Icons.account_tree_outlined),
              label: Text(draft ? 'Edit on canvas' : 'View graph'),
              onPressed: _busy
                  ? null
                  : () => _show(GraphScreen(versionId: widget.versionId)),
            ),
            if (draft) ...[
              FilledButton(
                onPressed: _busy
                    ? null
                    : () => _change((api) => api.post('$_base/publish')),
                child: const Text('Publish'),
              ),
              TextButton(
                onPressed: _busy
                    ? null
                    : () async {
                        final navigator = Navigator.of(context);
                        if (!await confirm(context, 'Discard this draft?')) {
                          return;
                        }
                        final api = ref.read(apiProvider);
                        if (!mounted) return;
                        if (await attempt(context, () => api.delete(_base))) {
                          navigator.pop();
                        }
                      },
                child: const Text('Discard draft'),
              ),
            ] else ...[
              FilledButton.icon(
                icon: const Icon(Icons.search),
                label: const Text('Run investigation'),
                onPressed: _busy ? null : _investigate,
              ),
              OutlinedButton.icon(
                icon: const Icon(Icons.compare_arrows),
                label: const Text('What-if scenarios'),
                onPressed: () => _show(
                  ScenariosScreen(
                    projectId: widget.projectId,
                    versionId: widget.versionId,
                  ),
                ),
              ),
              OutlinedButton(
                onPressed: _busy
                    ? null
                    : () async {
                        final navigator = Navigator.of(context);
                        String? id;
                        await _change((api) async {
                          final created = await api.post(
                            '/projects/${widget.projectId}/versions',
                            {'fromVersionId': widget.versionId},
                          );
                          id = created['id'] as String;
                        });
                        if (id == null) return;
                        await navigator.pushReplacement(
                          MaterialPageRoute<void>(
                            builder: (_) => VersionScreen(
                              projectId: widget.projectId,
                              versionId: id!,
                            ),
                          ),
                        );
                      },
                child: const Text('Edit as new draft'),
              ),
            ],
            OutlinedButton.icon(
              icon: const Icon(Icons.timeline),
              label: const Text('Add trace evidence'),
              onPressed: _busy
                  ? null
                  : () => _show(TraceScreen(versionId: widget.versionId)),
            ),
            OutlinedButton.icon(
              icon: const Icon(Icons.percent),
              label: const Text('Availability estimate'),
              onPressed: _busy
                  ? null
                  : () =>
                        _show(AvailabilityScreen(versionId: widget.versionId)),
            ),
            OutlinedButton.icon(
              icon: const Icon(Icons.compare_arrows),
              label: const Text('Drift from published'),
              onPressed: _busy
                  ? null
                  : () => _show(DriftScreen(versionId: widget.versionId)),
            ),
            OutlinedButton.icon(
              icon: const Icon(Icons.difference_outlined),
              label: const Text('Compare versions'),
              onPressed: _busy
                  ? null
                  : () => _show(
                      CompareScreen(
                        projectId: widget.projectId,
                        versionId: widget.versionId,
                      ),
                    ),
            ),
          ],
        ),
        if (!draft) _pastRuns(),
        if (draft) _importNotes(),
        Heading('Components (${nodes.length})'),
        for (final node in nodes) _node(node, draft),
        Heading('Relationships (${edges.length})'),
        if (edges.isEmpty) const Text('No relationships.'),
        for (final edge in edges) _edge(edge, names, draft),
      ],
    );
  }

  Widget _node(Map<String, dynamic> node, bool draft) {
    final id = node['id'] as String;
    Widget choice(String label, String field, List<String> options) => SizedBox(
      width: 190,
      child: DropdownButtonFormField<String>(
        key: ValueKey('$field-$id-${node[field]}'),
        initialValue: node[field] as String,
        isExpanded: true,
        decoration: InputDecoration(labelText: label),
        items: [
          for (final o in options)
            DropdownMenuItem(value: o, child: Text(words(o))),
        ],
        onChanged: _busy
            ? null
            : (value) => _change(
                (api) => api.patch('$_base/nodes/$id', {field: value}),
              ),
      ),
    );

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Wrap(
          spacing: 16,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 200,
              child: Text(
                node['name'] as String,
                style: Theme.of(context).textTheme.titleSmall,
              ),
            ),
            _evidenceButton(id, node['name'] as String),
            if (draft) ...[
              choice('Type', 'type', nodeTypes),
              choice('Criticality', 'criticality', criticalities),
            ] else ...[
              Text(words(node['type'])),
              Text('Criticality: ${words(node['criticality'])}'),
              TextButton(
                onPressed: () => showImpact(context, _base, node),
                child: const Text('What if it fails?'),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _edge(
    Map<String, dynamic> edge,
    Map<Object?, String> names,
    bool draft,
  ) {
    final path = '$_base/edges/${edge['id']}';
    final title =
        '${names[edge['sourceNodeId']]} → ${names[edge['targetNodeId']]}';
    final status = edge['verificationStatus'];
    final reason = (edge['confidence'] as Map?)?['reason'];
    return Card(
      child: ListTile(
        title: Text(title),
        subtitle: Text(
          [
            '${words(edge['type'])} · ${statusLabel(status)}',
            ?reason,
          ].join('\n'),
        ),
        trailing: !draft
            ? _evidenceButton(edge['id'] as String, title)
            : Wrap(
                children: [
                  _evidenceButton(
                    edge['id'] as String,
                    title,
                    verifiable: status != 'VERIFIED',
                  ),
                  if (status == 'INFERRED' || status == 'UNVERIFIED')
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => _change(
                              (api) => api.patch(path, {
                                'verificationStatus': 'DECLARED',
                                'confidence': null,
                              }),
                            ),
                      child: const Text('Confirm'),
                    ),
                  IconButton(
                    tooltip: 'Remove relationship',
                    icon: const Icon(Icons.delete_outline),
                    onPressed: _busy
                        ? null
                        : () async {
                            if (await confirm(context, 'Remove $title?')) {
                              await _change((api) => api.delete(path));
                            }
                          },
                  ),
                ],
              ),
      ),
    );
  }

  Widget _evidenceButton(
    String elementId,
    String title, {
    bool verifiable = false,
  }) => IconButton(
    tooltip: 'Evidence for $title',
    icon: const Icon(Icons.fact_check_outlined),
    onPressed: () => _show(
      EvidenceScreen(
        projectId: widget.projectId,
        versionId: widget.versionId,
        elementId: elementId,
        title: title,
        verifiable: verifiable,
      ),
    ),
  );

  Widget _importNotes() {
    final imports = ref.watch(getProvider(_imports)).value as List? ?? [];
    final source = imports
        .cast<Map<String, dynamic>>()
        .where((i) => i['versionId'] == widget.versionId)
        .firstOrNull;
    if (source == null) return const SizedBox.shrink();
    final notes = (source['diagnostics'] as List).cast<Map<String, dynamic>>();
    return ExpansionTile(
      title: Text('Import notes (${notes.length})'),
      subtitle: Text('From ${source['fileName']}'),
      children: [
        for (final note in notes)
          ListTile(
            dense: true,
            title: Text(note['message'] as String),
            subtitle: Text('${words(note['kind'])} · ${note['locator']}'),
          ),
      ],
    );
  }

  Widget _pastRuns() {
    final runs = ref.watch(getProvider(_runs)).value as List? ?? [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (runs.isNotEmpty) const Heading('Past investigations'),
        for (final run in runs.take(5))
          TextButton(
            onPressed: () => _show(
              InvestigationScreen(
                id: run['id'] as String,
                versionId: widget.versionId,
              ),
            ),
            child: Text(
              DateTime.parse(
                run['createdAt'] as String,
              ).toLocal().toString().split('.').first,
            ),
          ),
      ],
    );
  }
}
