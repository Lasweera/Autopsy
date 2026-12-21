import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

/// A report as it will read, with what to leave out, and saving a copy.
class ReportPreviewScreen extends ConsumerStatefulWidget {
  const ReportPreviewScreen({
    super.key,
    required this.projectId,
    required this.kind,
    required this.path,
  });

  final String projectId;
  final String kind;

  /// The API address of the report, such as `/decisions/1/report`.
  final String path;

  @override
  ConsumerState<ReportPreviewScreen> createState() =>
      _ReportPreviewScreenState();
}

class _ReportPreviewScreenState extends ConsumerState<ReportPreviewScreen> {
  String _severity = 'LOW';
  final _include = {
    'includeEvidence': ('Recorded evidence', true),
    'includeAssumptions': ('Recorded assumptions', true),
    'includeComponents': ('Component list', true),
  };
  bool _busy = false;

  bool get _configurable => widget.kind == 'INVESTIGATION';

  Map<String, dynamic> get _settings => {
    if (_severity != 'LOW') 'minSeverity': _severity,
    for (final e in _include.entries)
      if (!e.value.$2) e.key: false,
  };

  String get _address {
    final query = Uri(
      queryParameters: {for (final e in _settings.entries) e.key: '${e.value}'},
    ).query;
    return query.isEmpty ? widget.path : '${widget.path}?$query';
  }

  Future<void> _save() async {
    final api = ref.read(apiProvider);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    await attempt(context, () async {
      await api.post('/projects/${widget.projectId}/saved-reports', {
        'kind': widget.kind,
        // The address is /<kind>s/<id>/report.
        'targetId': widget.path.split('/')[2],
        if (_configurable) 'settings': _settings,
      });
      messenger.showSnackBar(const SnackBar(content: Text('Copy saved.')));
    });
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final report = getProvider(_address);
    return Scaffold(
      appBar: AppBar(title: const Text('Report preview')),
      body: PageBody(
        children: [
          if (_configurable) ...[
            DropdownButtonFormField<String>(
              initialValue: _severity,
              decoration: const InputDecoration(
                labelText: 'Lowest severity to include',
              ),
              items: [
                for (final s in criticalities)
                  DropdownMenuItem(value: s, child: Text(words(s))),
              ],
              onChanged: (v) => setState(() => _severity = v!),
            ),
            for (final e in _include.entries)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(e.value.$1),
                value: e.value.$2,
                onChanged: (v) =>
                    setState(() => _include[e.key] = (e.value.$1, v!)),
              ),
          ],
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.icon(
              icon: const Icon(Icons.save_outlined),
              label: const Text('Save a copy'),
              onPressed: _busy ? null : _save,
            ),
          ),
          const SizedBox(height: 12),
          AsyncView(
            value: ref.watch(report),
            onRetry: () => ref.invalidate(report),
            builder: (data) => SelectableText(
              data['markdown'] as String,
              style: const TextStyle(fontFamily: 'monospace'),
            ),
          ),
        ],
      ),
    );
  }
}

/// One saved copy, exactly as it was.
class SavedReportScreen extends ConsumerWidget {
  const SavedReportScreen({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final report = getProvider('/reports/$id');
    return Scaffold(
      appBar: AppBar(title: const Text('Saved report')),
      body: AsyncView(
        value: ref.watch(report),
        onRetry: () => ref.invalidate(report),
        builder: (data) => PageBody(
          children: [
            Text(
              data['intact'] == true
                  ? 'Unchanged since it was saved. SHA-256 ${data['sha256']}'
                  : 'This copy no longer matches its hash.',
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy),
                  label: const Text('Copy'),
                  onPressed: () => Clipboard.setData(
                    ClipboardData(text: data['markdown'] as String),
                  ),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: const Text('Download PDF'),
                  onPressed: () => attempt(context, () async {
                    final pdf = await ref
                        .read(apiProvider)
                        .get('/reports/$id/pdf');
                    final name = pdf['fileName'] as String;
                    await XFile.fromData(
                      base64Decode(pdf['base64'] as String),
                      mimeType: 'application/pdf',
                      name: name,
                    ).saveTo(name);
                  }),
                ),
              ],
            ),
            const SizedBox(height: 8),
            SelectableText(
              data['markdown'] as String,
              style: const TextStyle(fontFamily: 'monospace'),
            ),
          ],
        ),
      ),
    );
  }
}
