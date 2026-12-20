import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

/// Asks the local model about one finding. Shown only when one is configured.
class ExplainFinding extends ConsumerStatefulWidget {
  const ExplainFinding({
    super.key,
    required this.investigationId,
    required this.findingKey,
  });

  final String investigationId;
  final String findingKey;

  @override
  ConsumerState<ExplainFinding> createState() => _ExplainFindingState();
}

class _ExplainFindingState extends ConsumerState<ExplainFinding> {
  Map<String, dynamic>? _answer;
  bool _busy = false;

  Future<void> _ask() async {
    final api = ref.read(apiProvider);
    setState(() => _busy = true);
    await attempt(context, () async {
      final answer = await api.post(
        '/investigations/${widget.investigationId}/explanations',
        {'key': widget.findingKey},
        // A local model can take a minute, mostly to load.
        const Duration(seconds: 100),
      );
      _answer = answer as Map<String, dynamic>;
    });
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final status = ref.watch(getProvider('/ai/status')).value;
    if (status is! Map || status['enabled'] != true) {
      return const SizedBox.shrink();
    }
    final answer = _answer;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 8),
        OutlinedButton.icon(
          icon: const Icon(Icons.auto_awesome_outlined),
          label: Text(_busy ? 'Asking the model…' : 'Explain in plain words'),
          onPressed: _busy ? null : _ask,
        ),
        if (answer != null) ...[
          const SizedBox(height: 8),
          Text(answer['answer'] as String),
          Text(
            'Written by ${answer['model']} and may be wrong. The finding above '
            'is what the rule found.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ],
    );
  }
}
