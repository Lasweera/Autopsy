import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

const _maxBytes = 256 * 1024;

/// Records which modelled dependencies a trace export shows in use.
class TraceScreen extends ConsumerStatefulWidget {
  const TraceScreen({super.key, required this.versionId});

  final String versionId;

  @override
  ConsumerState<TraceScreen> createState() => _TraceScreenState();
}

class _TraceScreenState extends ConsumerState<TraceScreen> {
  final _content = TextEditingController();
  Map<String, dynamic>? _result;
  bool _busy = false;

  @override
  void dispose() {
    _content.dispose();
    super.dispose();
  }

  void _say(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  Future<void> _choose() async {
    final file = await openFile(
      acceptedTypeGroups: const [
        XTypeGroup(label: 'OTLP JSON', extensions: ['json']),
      ],
    );
    if (file == null) return;
    if (await file.length() > _maxBytes) {
      if (mounted) _say('The file is over 256 KiB.');
      return;
    }
    final text = utf8.decode(await file.readAsBytes(), allowMalformed: true);
    if (mounted) setState(() => _content.text = text);
  }

  Future<void> _record() async {
    if (_content.text.trim().isEmpty) {
      _say('Choose a file or paste its text first.');
      return;
    }
    final api = ref.read(apiProvider);
    setState(() => _busy = true);
    await attempt(context, () async {
      final result = await api.post(
        '/versions/${widget.versionId}/trace-evidence',
        {'content': _content.text},
      );
      _result = result as Map<String, dynamic>;
    });
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    return Scaffold(
      appBar: AppBar(title: const Text('Trace evidence')),
      body: PageBody(
        children: [
          const Text(
            'An OpenTelemetry export in OTLP JSON. Calls between services named '
            'like your components become evidence. Only names, counts and times '
            'are kept. A dependency missing from a trace proves nothing.',
          ),
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              icon: const Icon(Icons.upload_file),
              label: const Text('Choose a file'),
              onPressed: _busy ? null : _choose,
            ),
          ),
          TextField(
            controller: _content,
            minLines: 4,
            maxLines: 12,
            decoration: const InputDecoration(labelText: 'Or paste the JSON'),
          ),
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton(
              onPressed: _busy ? null : _record,
              child: const Text('Record evidence'),
            ),
          ),
          if (result != null) ...[
            const Heading('Result'),
            Text(
              'New evidence records: ${result['recorded']}. '
              'Already recorded: ${result['alreadyRecorded']}.',
            ),
            if ((result['unmodelled'] as List).isNotEmpty) ...[
              const Heading('Seen but not modelled'),
              for (final call in result['unmodelled'] as List)
                Text(
                  '• ${call['from']} → ${call['to']} (calls: ${call['calls']})',
                ),
            ],
          ],
        ],
      ),
    );
  }
}
