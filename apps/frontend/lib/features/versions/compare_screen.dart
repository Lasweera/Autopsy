import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import 'compare.dart';

/// This version against another of the same project.
class CompareScreen extends ConsumerStatefulWidget {
  const CompareScreen({
    super.key,
    required this.projectId,
    required this.versionId,
  });

  final String projectId;
  final String versionId;

  @override
  ConsumerState<CompareScreen> createState() => _CompareScreenState();
}

class _CompareScreenState extends ConsumerState<CompareScreen> {
  String? _other;

  String _label(Map<String, dynamic> version) =>
      version['status'] == 'DRAFT' ? 'Draft' : 'Version ${version['number']}';

  @override
  Widget build(BuildContext context) {
    final versions = getProvider('/projects/${widget.projectId}/versions');
    return Scaffold(
      appBar: AppBar(title: const Text('Compare versions')),
      body: AsyncView(
        value: ref.watch(versions),
        onRetry: () => ref.invalidate(versions),
        builder: (data) {
          final others = [
            for (final v in data as List)
              if (v['id'] != widget.versionId) v as Map<String, dynamic>,
          ];
          return PageBody(
            children: [
              if (others.isEmpty)
                const Text('There is no other version to compare with.')
              else
                DropdownButtonFormField<String>(
                  initialValue: _other,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Compare with'),
                  items: [
                    for (final v in others)
                      DropdownMenuItem(
                        value: v['id'] as String,
                        child: Text(_label(v)),
                      ),
                  ],
                  onChanged: (id) => setState(() => _other = id),
                ),
              if (_other case final other?) _result(other),
            ],
          );
        },
      ),
    );
  }

  Widget _result(String other) {
    final from = ref.watch(getProvider('/versions/$other/graph'));
    final to = ref.watch(getProvider('/versions/${widget.versionId}/graph'));
    if (from.hasError || to.hasError) {
      return Text('${from.error ?? to.error}');
    }
    if (!from.hasValue || !to.hasValue) {
      return const Center(child: CircularProgressIndicator());
    }
    final diff = compareGraphs(
      from.value as Map<String, dynamic>,
      to.value as Map<String, dynamic>,
    );
    if (diff.isEmpty) return const Text('No differences in the architecture.');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Padding(
          padding: EdgeInsets.only(top: 12),
          child: Text('Going from the chosen version to this one:'),
        ),
        for (final (title, lines) in [
          ('Added', diff.added),
          ('Removed', diff.removed),
          ('Changed', diff.changed),
        ])
          if (lines.isNotEmpty) ...[
            Heading('$title (${lines.length})'),
            for (final line in lines) Text(line),
          ],
      ],
    );
  }
}
