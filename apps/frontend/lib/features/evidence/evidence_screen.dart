import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../assumptions/assumptions.dart';

const _kinds = ['DOCUMENT', 'CONFIGURATION', 'OBSERVATION', 'REVIEW', 'OTHER'];

/// The ledger for one component or relationship.
class EvidenceScreen extends ConsumerStatefulWidget {
  const EvidenceScreen({
    super.key,
    required this.projectId,
    required this.versionId,
    required this.elementId,
    required this.title,
    this.verifiable = false,
  });

  final String projectId;
  final String versionId;
  final String elementId;
  final String title;

  /// A relationship in a draft, which supporting evidence can verify.
  final bool verifiable;

  @override
  ConsumerState<EvidenceScreen> createState() => _EvidenceScreenState();
}

class _EvidenceScreenState extends ConsumerState<EvidenceScreen> {
  final _summary = TextEditingController();
  final _source = TextEditingController();
  String _kind = 'REVIEW';
  String _stance = 'SUPPORTS';
  bool _busy = false;

  String get _path => '/versions/${widget.versionId}/evidence';

  @override
  void dispose() {
    _summary.dispose();
    _source.dispose();
    super.dispose();
  }

  Future<bool> _change(Future<void> Function(ApiClient api) action) async {
    setState(() => _busy = true);
    final ok = await attempt(context, () => action(ref.read(apiProvider)));
    if (mounted) {
      ref.invalidate(getProvider(_path));
      setState(() => _busy = false);
    }
    return ok;
  }

  Future<void> _record() async {
    final summary = _summary.text.trim();
    final source = _source.text.trim();
    if (summary.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Say what the evidence shows.')),
      );
      return;
    }
    final ok = await _change(
      (api) => api.post(_path, {
        'elementId': widget.elementId,
        'kind': _kind,
        'stance': _stance,
        'summary': summary,
        if (source.isNotEmpty) 'source': source,
      }),
    );
    if (ok) {
      _summary.clear();
      _source.clear();
    }
  }

  Future<void> _verify() async {
    final messenger = ScaffoldMessenger.of(context);
    final graph = getProvider('/versions/${widget.versionId}/graph');
    final ok = await _change(
      (api) => api.patch(
        '/versions/${widget.versionId}/edges/${widget.elementId}',
        {'verificationStatus': 'VERIFIED', 'confidence': null},
      ),
    );
    if (!ok || !mounted) return;
    ref.invalidate(graph);
    messenger.showSnackBar(const SnackBar(content: Text('Marked verified.')));
  }

  Widget _pick(
    String label,
    List<String> options,
    String value,
    void Function(String) onChanged,
  ) => SizedBox(
    width: 220,
    child: DropdownButtonFormField<String>(
      initialValue: value,
      isExpanded: true,
      decoration: InputDecoration(labelText: label),
      items: [
        for (final o in options)
          DropdownMenuItem(value: o, child: Text(words(o))),
      ],
      onChanged: (v) => onChanged(v!),
    ),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Evidence and assumptions')),
    body: AsyncView(
      value: ref.watch(getProvider(_path)),
      onRetry: () => ref.invalidate(getProvider(_path)),
      builder: (data) {
        final records = [
          for (final r in data as List)
            if (r['elementId'] == widget.elementId) r as Map<String, dynamic>,
        ];
        final supported = records.any(
          (r) => r['stance'] == 'SUPPORTS' && r['retiredAt'] == null,
        );
        return PageBody(
          children: [
            Text(widget.title, style: Theme.of(context).textTheme.titleLarge),
            if (records.isEmpty) const Text('Nothing recorded yet.'),
            for (final record in records) _entry(record),
            if (widget.verifiable && supported)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: FilledButton.icon(
                    icon: const Icon(Icons.verified_outlined),
                    label: const Text('Mark as verified'),
                    onPressed: _busy ? null : _verify,
                  ),
                ),
              ),
            const Heading('Add evidence'),
            Wrap(
              spacing: 12,
              children: [
                _pick('Kind', _kinds, _kind, (v) => _kind = v),
                _pick(
                  'It',
                  const ['SUPPORTS', 'CONTRADICTS'],
                  _stance,
                  (v) => _stance = v,
                ),
              ],
            ),
            TextField(
              controller: _summary,
              maxLength: 1000,
              decoration: const InputDecoration(labelText: 'What it shows'),
            ),
            TextField(
              controller: _source,
              maxLength: 500,
              decoration: const InputDecoration(
                labelText: 'Where to find it (optional)',
              ),
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton(
                onPressed: _busy ? null : _record,
                child: const Text('Record'),
              ),
            ),
            ElementAssumptions(
              projectId: widget.projectId,
              versionId: widget.versionId,
              elementId: widget.elementId,
            ),
          ],
        );
      },
    ),
  );

  Widget _entry(Map<String, dynamic> record) {
    final retired = record['retiredAt'] != null;
    return Card(
      child: ListTile(
        title: Text(record['summary'] as String),
        subtitle: Text(
          [
            '${words(record['stance'])} · ${words(record['kind'])}'
                '${retired ? ' · Retired' : ''}',
            ?record['source'] as String?,
          ].join('\n'),
        ),
        trailing: retired
            ? null
            : TextButton(
                onPressed: _busy
                    ? null
                    : () => _change(
                        (api) => api.post('/evidence/${record['id']}/retire'),
                      ),
                child: const Text('Retire'),
              ),
      ),
    );
  }
}
