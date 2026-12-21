import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import '../versions/version_screen.dart';

const _maxBytes = 256 * 1024;

/// What can be imported: the API's format code, a label, the file extensions
/// and a sample.
const _formats = {
  'COMPOSE': ('Docker Compose', ['yaml', 'yml'], 'sample-compose.yaml'),
  'KUBERNETES': ('Kubernetes', ['yaml', 'yml'], 'sample-kubernetes.yaml'),
  'TERRAFORM': ('Terraform', ['tf'], 'sample-terraform.tf'),
  'OPENAPI': ('OpenAPI', ['yaml', 'yml', 'json'], 'sample-openapi.yaml'),
  'AWS': ('AWS inventory', ['json'], 'sample-aws.json'),
  'CANONICAL': ('Model JSON', ['json'], 'sample-model.json'),
};

class ImportScreen extends ConsumerStatefulWidget {
  const ImportScreen({super.key, required this.projectId});

  final String projectId;

  @override
  ConsumerState<ImportScreen> createState() => _ImportScreenState();
}

class _ImportScreenState extends ConsumerState<ImportScreen> {
  final _content = TextEditingController();
  String _format = 'COMPOSE';
  String _fileName = 'pasted.txt';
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
      acceptedTypeGroups: [
        XTypeGroup(
          label: _formats[_format]!.$1,
          extensions: _formats[_format]!.$2,
        ),
      ],
    );
    if (file == null) return;
    if (await file.length() > _maxBytes) {
      if (mounted) _say('The file is over 256 KiB.');
      return;
    }
    final text = utf8.decode(await file.readAsBytes(), allowMalformed: true);
    if (!mounted) return;
    // The API accepts a plain name only.
    final name = file.name.replaceAll(RegExp(r'[^\w. -]'), '_');
    setState(() {
      _fileName = RegExp(r'^\w').hasMatch(name) ? name : 'pasted.txt';
      _content.text = text;
    });
  }

  Future<void> _sample() async {
    final sample = _formats[_format]!.$3;
    final text = await rootBundle.loadString('assets/$sample');
    if (!mounted) return;
    setState(() {
      _fileName = sample;
      _content.text = text;
    });
  }

  Future<void> _import() async {
    if (_content.text.trim().isEmpty) {
      _say('Choose a file or paste its text first.');
      return;
    }
    final api = ref.read(apiProvider);
    final navigator = Navigator.of(context);
    String? versionId;
    setState(() => _busy = true);
    await attempt(context, () async {
      final result = await api.post('/projects/${widget.projectId}/imports', {
        'format': _format,
        'fileName': _fileName,
        'content': _content.text,
      });
      versionId = result['versionId'] as String;
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (versionId != null) {
      await navigator.pushReplacement(
        MaterialPageRoute<void>(
          builder: (_) =>
              VersionScreen(projectId: widget.projectId, versionId: versionId!),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Import a file')),
    body: PageBody(
      children: [
        const Text(
          'The file is read as data: nothing in it is run. Only the names of '
          'environment variables are kept, and the file itself is not stored. '
          'A model JSON file is kept as written, so check it for secrets.',
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final MapEntry(:key, :value) in _formats.entries)
              ChoiceChip(
                label: Text(value.$1),
                selected: _format == key,
                onSelected: (_) => setState(() => _format = key),
              ),
          ],
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 12,
          runSpacing: 8,
          children: [
            OutlinedButton(
              onPressed: _choose,
              child: const Text('Choose file'),
            ),
            OutlinedButton(
              onPressed: _sample,
              child: const Text('Use the sample'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _content,
          minLines: 12,
          maxLines: 20,
          style: const TextStyle(fontFamily: 'monospace', fontSize: 13),
          decoration: InputDecoration(
            labelText: 'Or paste the text ($_fileName)',
            alignLabelWithHint: true,
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton(
            onPressed: _busy ? null : _import,
            child: Text(_busy ? 'Importing' : 'Import as draft'),
          ),
        ),
      ],
    ),
  );
}
