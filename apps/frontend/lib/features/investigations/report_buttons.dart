import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

/// The investigation report, as a file or on the clipboard.
class ReportButtons extends ConsumerWidget {
  const ReportButtons({super.key, required this.investigationId});

  final String investigationId;

  Future<void> _fetch(
    BuildContext context,
    WidgetRef ref,
    Future<String?> Function(String fileName, String markdown) use,
  ) async {
    final api = ref.read(apiProvider);
    final messenger = ScaffoldMessenger.of(context);
    await attempt(context, () async {
      final report = await api.get('/investigations/$investigationId/report');
      final said = await use(
        report['fileName'] as String,
        report['markdown'] as String,
      );
      if (said != null) {
        messenger.showSnackBar(SnackBar(content: Text(said)));
      }
    });
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Wrap(
    spacing: 8,
    children: [
      OutlinedButton.icon(
        icon: const Icon(Icons.download),
        label: const Text('Download report'),
        onPressed: () => _fetch(context, ref, (name, markdown) async {
          final file = XFile.fromData(
            utf8.encode(markdown),
            mimeType: 'text/markdown',
            name: name,
          );
          await file.saveTo(name);
          return null;
        }),
      ),
      OutlinedButton.icon(
        icon: const Icon(Icons.copy),
        label: const Text('Copy report'),
        onPressed: () => _fetch(context, ref, (_, markdown) async {
          await Clipboard.setData(ClipboardData(text: markdown));
          return 'Report copied.';
        }),
      ),
    ],
  );
}
